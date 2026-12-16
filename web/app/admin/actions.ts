'use server';
import { licenseNeeded, serviceById } from '@/lib/catalog';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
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
async function dropLicense(sb: Awaited<ReturnType<typeof admin>>, id: string) {
  await sb.from('pros').update({ license_no: null, license_status: 'none', license_checked_at: new Date().toISOString() }).eq('id', id);
  const { data: svcs } = await sb.from('pro_services').select('service_id, price').eq('pro_id', id).eq('active', true);
  const off = (svcs ?? []).filter((x) => { const sv = serviceById(x.service_id); return sv && licenseNeeded(sv, x.price != null ? Number(x.price) : null); }).map((x) => x.service_id);
  if (off.length) await sb.from('pro_services').update({ active: false }).eq('pro_id', id).in('service_id', off);
  await sb.from('pro_custom_services').delete().eq('pro_id', id).gte('price', 1000);
  await sb.from('pro_services').update({ needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
}
// License confirmed: the jobs that waited for it are switched on.
async function openLicenseJobs(sb: Awaited<ReturnType<typeof admin>>, id: string) {
  await sb.from('pro_services').update({ active: true, needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
  await sb.from('pro_custom_services').update({ needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
}
const NOT_FOUND = 'We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit. Check the number and send it again in your account.';

// "Licenses to check": the admin opened the number on the CSLB site and decides.
export async function licenseFound(f: FormData) {
  const sb = await admin(); const id = s(f, 'id');
  await sb.from('pros').update({ license_status: 'verified', license_checked_at: new Date().toISOString() }).eq('id', id);
  await openLicenseJobs(sb, id);
  await sb.rpc('admin_notify', { uid: id, msg: 'Your CSLB license is confirmed. Jobs that need a license are open to you now.' });
  await log(sb, 'License confirmed', await proName(sb, id));
  revalidatePath('/admin');
}
export async function licenseNotFound(f: FormData) {
  const sb = await admin(); const id = s(f, 'id');
  await dropLicense(sb, id);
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
  const sb = await admin(); const id = s(f, 'id');
  const licOk = Boolean(f.get('license_ok'));
  const { data: cur } = await sb.from('pros').select('license_no, company_id').eq('id', id).single();
  const badLicense = ok && !licOk && Boolean(cur?.license_no) && !cur?.company_id;
  await sb.from('pros').update(ok
    ? { status: 'verified', license_status: licOk && cur?.license_no ? 'verified' : 'none', id_verified: Boolean(f.get('id_ok')), insured: Boolean(f.get('insured_ok')), license_checked_at: new Date().toISOString() }
    : { status: 'suspended' }).eq('id', id);
  if (badLicense) await dropLicense(sb, id);
  if (ok && licOk && cur?.license_no) await openLicenseJobs(sb, id);
  await sb.rpc('admin_notify', { uid: id, msg: !ok ? `Your profile was not approved: ${s(f, 'reason') || 'please contact support'}.`
    : badLicense ? `We checked your profile. ${NOT_FOUND}`
    : 'We checked your profile: the “not checked yet” label is gone from your page.' });
  await log(sb, ok ? (badLicense ? 'Pro approved, license not confirmed' : 'Pro approved') : 'Pro not approved', await proName(sb, id), ok ? undefined : s(f, 'reason'));
  revalidatePath('/admin');
}
async function reviewCompany(f: FormData, ok: boolean) {
  const sb = await admin();
  await sb.from('companies').update({ status: ok ? 'verified' : 'suspended' }).eq('id', s(f, 'id'));
  // A verified company's license covers its technicians: the license jobs they added while it was checked are switched on.
  if (ok && (await sb.from('companies').select('license_no').eq('id', s(f, 'id')).maybeSingle()).data?.license_no) {
    const { data: techs } = await sb.from('pros').select('id').eq('company_id', s(f, 'id'));
    for (const t of techs ?? []) await openLicenseJobs(sb, t.id);
  }
  await sb.rpc('admin_notify', { uid: s(f, 'owner'), msg: ok ? 'Your company is verified and now public on NovaFides.' : `Your company was not approved: ${s(f, 'reason') || 'please contact support'}.` });
  await log(sb, ok ? 'Company approved' : 'Company not approved', ((await sb.from('companies').select('name').eq('id', s(f, 'id')).maybeSingle()).data?.name as string | undefined) ?? s(f, 'id'), ok ? undefined : s(f, 'reason'));
  revalidatePath('/admin');
}
async function decideReport(f: FormData, uphold: boolean) {
  const sb = await admin();
  await sb.from('review_reports').update({ status: uphold ? 'upheld' : 'rejected' }).eq('id', s(f, 'id'));
  if (uphold) await sb.from('reviews').update({ hidden: true }).eq('id', s(f, 'review'));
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
export async function countFlagged(f: FormData) { const sb = await admin(); await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: 'count' }); await log(sb, 'Flagged review counted in full', `review ${s(f, 'review')}`); revalidatePath('/admin'); }
export async function keepFlagged(f: FormData) { const sb = await admin(); await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: 'keep' }); await log(sb, 'Flagged review kept with reduced weight', `review ${s(f, 'review')}`); revalidatePath('/admin'); }
export async function hideFlagged(f: FormData) {
  const sb = await admin();
  await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: 'keep' });
  await sb.from('reviews').update({ hidden: true }).eq('id', s(f, 'review'));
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
