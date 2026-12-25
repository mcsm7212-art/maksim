'use server';
import { licenseNeeded, serviceById } from '@/lib/catalog';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { cslbNo } from '@/lib/claims';
import { safePath } from '@/lib/safe-path';
import { supabaseServer } from '@/lib/supabase/server';

const s = (f: FormData, k: string) => String(f.get(k) ?? '');
async function admin() {
  const me = await getMe();
  if (me?.role !== 'admin') redirect('/');
  return await supabaseServer();
}
type Sb = Awaited<ReturnType<typeof admin>>;
/** Moderation journal: what was decided, about whom, and why. */
async function log(sb: Sb, action: string, target: string, note?: string) {
  await sb.from('admin_log').insert({ action, target: target.slice(0, 200), note: note?.trim().slice(0, 500) || null });
}
const proName = async (sb: Sb, id: string) => ((await sb.from('pros').select('display_name').eq('id', id).maybeSingle()).data?.display_name as string | undefined) ?? id;

// The license number was not confirmed with CSLB: remove it and switch off what needs a license
// (jobs with a permit or priced $1,000+ and own jobs of $1,000+). Small jobs stay.
// lic is the number the admin looked at: if the pro sent another one meanwhile, nothing is removed.
async function dropLicense(sb: Awaited<ReturnType<typeof admin>>, id: string, lic: string): Promise<boolean> {
  if (!(await ifLicense(() => sb.from('pros').update({ license_no: null, license_status: 'none', license_checked_at: new Date().toISOString() }).eq('id', id), lic))) return false;
  const { data: svcs } = await sb.from('pro_services').select('service_id, price').eq('pro_id', id).eq('active', true);
  const off = (svcs ?? []).filter((x) => { const sv = serviceById(x.service_id); return sv && licenseNeeded(sv, x.price != null ? Number(x.price) : null); }).map((x) => x.service_id);
  if (off.length) await sb.from('pro_services').update({ active: false }).eq('pro_id', id).in('service_id', off);
  await sb.from('pro_custom_services').delete().eq('pro_id', id).gte('price', 1000);
  await sb.from('pro_services').update({ needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
  return true;
}
// License confirmed: the jobs that waited for it are switched on.
async function openLicenseJobs(sb: Awaited<ReturnType<typeof admin>>, id: string) {
  await sb.from('pro_services').update({ active: true, needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
  await sb.from('pro_custom_services').update({ needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
}
const NOT_FOUND = 'We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit. Check the number and send it again in your account.';

// The admin decides about the license number shown on the page (the hidden "lic" field). The pro or the company
// may send another number while the admin checks the first one on the CSLB site: then the update finds no row,
// nothing is confirmed, and the admin is asked to look at the new number.
// make() builds the update; it runs only on a row whose number is still lic ('' = no number: null or blank).
// Two plain filters instead of one "or": an "or" filter is refused on updates by some versions of the database API.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ifLicense(make: () => any, lic: string): Promise<boolean> {
  if (lic) return Boolean((await make().eq('license_no', lic).select('id')).data?.length);
  if ((await make().is('license_no', null).select('id')).data?.length) return true;
  return Boolean((await make().eq('license_no', '').select('id')).data?.length);
}
const CHANGED = '/admin?lic=changed';
// A review that could not be hidden, or a decision that was not saved: nothing at all was changed, so the admin tries again.
const HIDE_FAILED = '/admin?review=busy';
const NOT_SAVED = '/admin?review=failed';

// "Licenses to check": the admin opened the number on the CSLB site and decides.
export async function licenseFound(f: FormData) {
  const sb = await admin(); const id = s(f, 'id'); const lic = s(f, 'lic');
  if (!lic) redirect(CHANGED);
  // Only a number of 5 to 8 digits is a CSLB license (the database counts no other): such a number is not confirmed.
  if (!cslbNo(lic)) redirect('/admin?lic=format-pro');
  const { data: hit } = await sb.from('pros').update({ license_status: 'verified', license_checked_at: new Date().toISOString() }).eq('id', id).eq('license_no', lic).eq('license_status', 'pending').select('id');
  if (!hit?.length) {
    // a second click on the same decision changes nothing and needs no notice
    const { data: now } = await sb.from('pros').select('license_no, license_status').eq('id', id).maybeSingle();
    if (now?.license_no === lic && now?.license_status === 'verified') { revalidatePath('/admin'); return; }
    redirect(CHANGED);
  }
  await openLicenseJobs(sb, id);
  await sb.rpc('admin_notify', { uid: id, msg: 'Your CSLB license is confirmed. Jobs that need a license are open to you now.' });
  await log(sb, 'License confirmed', await proName(sb, id));
  revalidatePath('/admin');
}
export async function licenseNotFound(f: FormData) {
  const sb = await admin(); const id = s(f, 'id'); const lic = s(f, 'lic');
  if (!lic || !(await dropLicense(sb, id, lic))) redirect(CHANGED);
  await sb.rpc('admin_notify', { uid: id, msg: NOT_FOUND });
  await log(sb, 'License not confirmed, number removed', await proName(sb, id));
  revalidatePath('/admin');
}

// "Profiles on other sites": the admin opened the links and decides.
export async function extOk(f: FormData) {
  const sb = await admin(); const id = s(f, 'id');
  await sb.from('pros').update({ ext_checked_at: new Date().toISOString() }).eq('id', id);
  await log(sb, 'Review-site links confirmed', await proName(sb, id));
  revalidatePath('/admin');
}
export async function extRemove(f: FormData) {
  const sb = await admin(); const id = s(f, 'id');
  await sb.from('pros').update({ ext_links: {}, ext_checked_at: null }).eq('id', id);
  await sb.rpc('admin_notify', { uid: id, msg: 'We could not confirm that the review-site links are your profiles, so they were removed. Add the right links in Settings.' });
  await log(sb, 'Review-site links removed', await proName(sb, id));
  revalidatePath('/admin');
}

async function reviewPro(f: FormData, ok: boolean) {
  const sb = await admin(); const id = s(f, 'id'); const lic = s(f, 'lic');
  const licOk = Boolean(f.get('license_ok'));
  const { data: cur } = await sb.from('pros').select('license_no, company_id').eq('id', id).single();
  // the number the admin saw is the one decided on; another number sent meanwhile waits for its own check
  if (ok && (cur?.license_no ?? '') !== lic) redirect(CHANGED);
  if (ok && licOk && lic && !cslbNo(lic)) redirect('/admin?lic=format-pro');
  const badLicense = ok && !licOk && Boolean(lic) && !cur?.company_id;
  if (ok) {
    // The kind of insurance the admin saw goes with "Insurance seen": the page names it (California), so insurance is not
    // confirmed without one. The database clears the kind when there is no insurance (0086).
    const kind = s(f, 'insurance_kind'); const insured = Boolean(f.get('insured_ok'));
    if (insured && !['liability', 'workers_comp', 'both'].includes(kind)) redirect('/admin?lic=insurance-kind');
    const row = { status: 'verified', license_status: licOk && lic ? 'verified' : 'none', id_verified: Boolean(f.get('id_ok')), insured, insurance_kind: insured ? kind : null, license_checked_at: new Date().toISOString() };
    if (!(await ifLicense(() => sb.from('pros').update(row).eq('id', id), lic))) redirect(CHANGED);
  } else await sb.from('pros').update({ status: 'suspended' }).eq('id', id);
  if (badLicense) await dropLicense(sb, id, lic);
  if (ok && licOk && lic) await openLicenseJobs(sb, id);
  await sb.rpc('admin_notify', { uid: id, msg: !ok ? `Your profile was not approved: ${s(f, 'reason') || 'please contact support'}.`
    : badLicense ? `We checked your profile. ${NOT_FOUND}`
    : 'We checked your profile: the “not checked yet” label is gone from your page.' });
  await log(sb, ok ? (badLicense ? 'Pro approved, license not confirmed' : 'Pro approved') : 'Pro not approved', await proName(sb, id), ok ? undefined : s(f, 'reason'));
  revalidatePath('/admin');
}
async function reviewCompany(f: FormData, ok: boolean) {
  const sb = await admin(); const lic = s(f, 'lic');
  // Only a number of 5 to 8 digits is a CSLB license (the database counts no other), so a company without one is not
  // approved (the database refuses a checked company without it too).
  if (ok && !cslbNo(lic)) redirect('/admin?lic=format');
  if (ok) {
    // approved with the license number the admin checked; a company that changed it meanwhile stays waiting
    if (!(await ifLicense(() => sb.from('companies').update({ status: 'verified' }).eq('id', s(f, 'id')).eq('status', 'pending'), lic))) {
      const { data: now } = await sb.from('companies').select('license_no, status').eq('id', s(f, 'id')).maybeSingle();
      if (now?.status === 'verified' && (now.license_no ?? '') === lic) { revalidatePath('/admin'); return; }
      redirect(CHANGED);
    }
  } else await sb.from('companies').update({ status: 'suspended' }).eq('id', s(f, 'id'));
  // A verified company's license covers its technicians: the license jobs they added while it was checked are switched on.
  if (ok && lic) {
    const { data: techs } = await sb.from('pros').select('id').eq('company_id', s(f, 'id'));
    for (const t of techs ?? []) await openLicenseJobs(sb, t.id);
  }
  await sb.rpc('admin_notify', { uid: s(f, 'owner'), msg: ok ? 'Your company is verified and now public on NovaFides.' : `Your company was not approved: ${s(f, 'reason') || 'please contact support'}.` });
  await log(sb, ok ? 'Company approved' : 'Company not approved', ((await sb.from('companies').select('name').eq('id', s(f, 'id')).maybeSingle()).data?.name as string | undefined) ?? s(f, 'id'), ok ? undefined : s(f, 'reason'));
  revalidatePath('/admin');
}
async function decideReport(f: FormData, uphold: boolean) {
  const sb = await admin();
  // Hiding the review and closing its report are one step in the database: a report is never closed with its review
  // still shown, nor a hidden review left in a queue; the log says only what was done (Codex Part 6 reviews 13, 14).
  if (uphold) {
    if ((await sb.rpc('admin_review_hide', { rid: s(f, 'review'), report: Number(s(f, 'id')) || null })).error) redirect(HIDE_FAILED);
  } else {
    const r = await sb.from('review_reports').update({ status: 'rejected' }).eq('id', s(f, 'id')).eq('status', 'open').select('id');
    if (r.error) redirect(NOT_SAVED);
    // decided already (another admin, another tab): the page shows where it stands, and nothing is logged
    if (!r.data?.length) { revalidatePath('/admin'); return; }
  }
  await log(sb, uphold ? 'Review hidden after a report' : 'Review kept after a report', `review ${s(f, 'review')}`);
  revalidatePath('/admin');
}

// One action per button: a form does not tell the server which button was pressed.
export async function approvePro(f: FormData) { await reviewPro(f, true); }
export async function rejectPro(f: FormData) { await reviewPro(f, false); }
export async function approveCompany(f: FormData) { await reviewCompany(f, true); }
export async function rejectCompany(f: FormData) { await reviewCompany(f, false); }
export async function hideReview(f: FormData) { await decideReport(f, true); }
export async function keepReview(f: FormData) { await decideReport(f, false); }

// Suspicious-pattern queue: count in full, keep the reduced weight, or hide (only when a rule is broken).
// A decision that was not saved says so and is not logged (Codex Part 6 review 14).
export async function countFlagged(f: FormData) { const sb = await admin(); if ((await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: 'count' })).error) redirect(NOT_SAVED); await log(sb, 'Flagged review counted in full', `review ${s(f, 'review')}`); revalidatePath('/admin'); }
export async function keepFlagged(f: FormData) { const sb = await admin(); if ((await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: 'keep' })).error) redirect(NOT_SAVED); await log(sb, 'Flagged review kept with reduced weight', `review ${s(f, 'review')}`); revalidatePath('/admin'); }
export async function hideFlagged(f: FormData) {
  const sb = await admin();
  // hidden and taken out of the queue in one step (Codex Part 6 reviews 13, 14)
  if ((await sb.rpc('admin_review_hide', { rid: s(f, 'review') })).error) redirect(HIDE_FAILED);
  await log(sb, 'Flagged review hidden', `review ${s(f, 'review')}`);
  revalidatePath('/admin');
}

/** Close a report from a chat with a short note on what was decided. */
export async function closeChatReport(f: FormData) {
  const sb = await admin();
  await sb.from('user_reports').update({ status: 'closed', resolution: String(f.get('resolution') ?? '').trim().slice(0, 500) || null }).eq('id', Number(f.get('id')));
  await log(sb, 'Chat report closed', `report ${Number(f.get('id'))}`, String(f.get('resolution') ?? ''));
  revalidatePath('/admin');
}

type S = { error?: string; ok?: string } | undefined;
const thingError = (m: string) => m.includes('pick a reason') ? 'Pick a reason.' : m.includes('say why') ? 'Write in a few words why.' : m.includes('removed already') ? 'It is removed already.'
  : m.includes('another answer') ? 'This pro has written another answer to the same question since then. One question takes one answer from a pro.' : m.includes('recommended again') ? 'This neighbor has recommended the same pro under the same question since then. One is enough.' : m.includes('not found') ? 'It is not on the site any more.' : 'The decision was not saved, and nothing was changed. Please try again.';
/** The pages that show records people write. */
const refreshOpen = () => { for (const x of ['/admin', '/feed', '/questions', '/lounge', '/neighbors']) revalidatePath(x, x === '/admin' ? undefined : 'layout'); };

/** Remove a record with a reason (database: remove_thing, 0094): hidden from everybody, its open reports are closed, the
 *  writer gets a note with the reason, and the journal its line. Nothing is erased. */
export async function removeThing(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); const what = s(f, 'what'), id = s(f, 'id');
  const { error } = await sb.rpc('remove_thing', { w: what, i: id, why: s(f, 'why') || null, words: s(f, 'words').trim().slice(0, 500) });
  if (error) return { error: thingError(error.message) };
  refreshOpen();
  if (s(f, 'back')) redirect(`${safePath(s(f, 'back'), '/admin')}?done=removed`);
  return { ok: 'ok' };
}
/** It breaks no rule: the reports on it are closed, the people who sent them get a note, the record stays. */
export async function keepThing(f: FormData) {
  const sb = await admin();
  if ((await sb.rpc('keep_thing', { w: s(f, 'what'), i: s(f, 'id'), note: s(f, 'words').trim().slice(0, 500) })).error) redirect('/admin?review=failed');
  revalidatePath('/admin');
  if (s(f, 'back')) redirect(`${safePath(s(f, 'back'), '/admin')}?done=kept`);
}
/** The second look at a removed record: back on the site, or it stays removed; the writer reads the answer. */
async function decideRemoved(f: FormData, back: boolean): Promise<S> {
  const sb = await admin();
  const { error } = await sb.rpc('decide_removed', { r: s(f, 'id'), back, words: s(f, 'words').trim().slice(0, 500) });
  if (error) return { error: thingError(error.message) };
  refreshOpen();
  return { ok: 'ok' };
}
export async function putBack(_p: S, f: FormData): Promise<S> { return decideRemoved(f, true); }
export async function staysRemoved(_p: S, f: FormData): Promise<S> { return decideRemoved(f, false); }
