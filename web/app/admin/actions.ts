'use server';
import { resolveProblem } from '@/app/orders/actions';
import { licenseNeeded, serviceById } from '@/lib/catalog';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { cslbNo } from '@/lib/claims';
import { safePath } from '@/lib/safe-path';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';
import { isQueue, type Did, type Queue } from './data';

type S = { error?: string; ok?: string } | undefined;
const s = (f: FormData, k: string) => String(f.get(k) ?? '');
/** What the owner typed for the other person: a reason, an answer. */
const words = (f: FormData) => s(f, 'words').trim().slice(0, 500);
/** Null: signed out by now (the form says so and keeps what was typed). */
async function admin() {
  const me = await getMe(); if (!me) return null;
  if (me.role !== 'admin') redirect('/');
  return await supabaseServer();
}
type Sb = NonNullable<Awaited<ReturnType<typeof admin>>>;
const OUT = { error: SIGNED_OUT };
// nothing at all was changed: the owner tries again
const NOT_SAVED = { error: 'The decision was not saved, and nothing was changed. Please try again.' };
const GONE = { error: 'This page is not on the site any more.' };

/** After a decision: the page as it is now, with a line about what was done under the heading of its queue (didSay). `t` makes every
 *  answer a new one: the same words a second time come into view again. */
function done(did: Did, at: Queue, more: Record<string, string | number | undefined> = {}): never {
  revalidatePath('/admin');
  const q = new URLSearchParams({ did, at, t: Date.now().toString(36) }); for (const [k, v] of Object.entries(more)) if (v) q.set(k, String(v));
  redirect(`/admin?${q}#${at}`);
}
/** The queue the form stands in (a pro can wait among the new ones or among the ones that were refused). */
const queueOf = (f: FormData, or: Queue): Queue => { const at = s(f, 'at'); return isQueue(at) ? at : or; };

/** Moderation journal: what was decided, about whom, and why. (Refusals, warnings, removals and chat reports are written there by the
 *  database itself.) */
async function log(sb: Sb, action: string, target: string, note?: string) {
  await sb.from('admin_log').insert({ action, target: target.slice(0, 200), note: note?.trim().slice(0, 500) || null });
}
const proName = async (sb: Sb, id: string) => ((await sb.from('pros').select('display_name').eq('id', id).maybeSingle()).data?.display_name as string | undefined) ?? id;
const notePro = (sb: Sb, uid: string, msg: string, link?: string) => sb.rpc('admin_notify', { uid, msg, ...(link ? { link } : {}) });
const LICENSE = '/account/profile#license', LINKS = '/account/work#links';

// The license number was not confirmed with CSLB: remove it and switch off what needs a license
// (jobs with a permit or priced $1,000+ and own jobs of $1,000+). Small jobs stay.
// lic is the number the admin looked at: if the pro sent another one meanwhile, nothing is removed. `waits`: it must still wait for
// the check on an open page (it was confirmed, or the page was stopped, in another window: nothing is removed either).
async function dropLicense(sb: Sb, id: string, lic: string, waits = false): Promise<Hit> {
  // Own jobs of $1,000+ wait again while the number still stands there: without one the database takes no change of such a job.
  const { data: now, error } = await sb.from('pros').select('license_no, license_status, status').eq('id', id).maybeSingle();
  if (error) return 'failed'; if (now?.license_no !== lic || (waits && (now.license_status !== 'pending' || now.status !== 'verified'))) return 'changed';
  if ((await sb.from('pro_custom_services').update({ needs_approval: true }).eq('pro_id', id).gte('price', 1000)).error) return 'failed';
  const hit = await ifLicense(() => { const q = sb.from('pros').update({ license_no: null, license_status: 'none', license_checked_at: new Date().toISOString() }).eq('id', id); return waits ? q.eq('license_status', 'pending').eq('status', 'verified') : q; }, lic);
  if (hit !== 'ok') return hit;
  const { data: svcs } = await sb.from('pro_services').select('service_id, price').eq('pro_id', id).eq('active', true);
  const off = (svcs ?? []).filter((x) => { const sv = serviceById(x.service_id); return sv && licenseNeeded(sv, x.price != null ? Number(x.price) : null); }).map((x) => x.service_id);
  if (off.length) await sb.from('pro_services').update({ active: false }).eq('pro_id', id).in('service_id', off);
  await sb.from('pro_services').update({ needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
  return 'ok';
}
// License confirmed: the jobs that waited for it are switched on.
async function openLicenseJobs(sb: Sb, id: string) {
  await sb.from('pro_services').update({ active: true, needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
  await sb.from('pro_custom_services').update({ needs_approval: false }).eq('pro_id', id).eq('needs_approval', true);
}
const NOT_FOUND = 'We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit. Check the number and send it again in your account.';

// The admin decides about the license number shown on the page (the hidden "lic" field). The pro or the company
// may send another number while the admin checks the first one on the CSLB site: then the update finds no row,
// nothing is confirmed, and the admin is asked to look at the new number.
// make() builds the update; it runs only on a row whose number is still lic ('' = no number: null or blank).
// Two plain filters instead of one "or": an "or" filter is refused on updates by some versions of the database API.
type Hit = 'ok' | 'changed' | 'failed';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ifLicense(make: () => any, lic: string): Promise<Hit> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hit = async (q: any): Promise<Hit> => { const { data, error } = await q.select('id'); return error ? 'failed' : data?.length ? 'ok' : 'changed'; };
  if (lic) return hit(make().eq('license_no', lic));
  const none = await hit(make().is('license_no', null));
  return none === 'changed' ? hit(make().eq('license_no', '')) : none;
}

/** Nothing was changed by the press: the pro sent another number meanwhile, or this one does not wait any more (it was decided, or the
 *  page was stopped, in another window). */
const licenseMoved = async (sb: Sb, id: string, lic: string) => {
  const { data: p } = await sb.from('pros').select('license_no, license_status, status').eq('id', id).maybeSingle();
  return done(p?.status === 'verified' && p.license_status === 'pending' && p.license_no !== lic ? 'changed' : 'before', 'licenses', { who: id });
};

// "Licenses to check": the admin opened the number on the CSLB site and decides.
export async function licenseFound(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), lic = s(f, 'lic');
  // Only a number of 5 to 8 digits is a CSLB license (the database counts no other): such a number is not confirmed.
  if (!cslbNo(lic)) return { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the license was not confirmed. Ask the pro for the license number.' };
  const { data: hit, error } = await sb.from('pros').update({ license_status: 'verified', license_checked_at: new Date().toISOString() }).eq('id', id).eq('license_no', lic).eq('license_status', 'pending').eq('status', 'verified').select('id');
  if (error) return NOT_SAVED; if (!hit?.length) return licenseMoved(sb, id, lic);
  await openLicenseJobs(sb, id);
  await notePro(sb, id, 'Your CSLB license is confirmed. Jobs that need a license are open to you now.', LICENSE);
  await log(sb, 'License confirmed', await proName(sb, id), lic);
  return done('confirmed', 'licenses', { who: id });
}
export async function licenseNotFound(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), lic = s(f, 'lic');
  const hit = await dropLicense(sb, id, lic, true);
  if (hit === 'failed') return NOT_SAVED;
  if (hit === 'changed') return licenseMoved(sb, id, lic);
  await notePro(sb, id, NOT_FOUND, LICENSE);
  await log(sb, 'License not confirmed, number removed', await proName(sb, id), lic);
  return done('not-found', 'licenses', { who: id });
}
/** "Licenses that ended": a confirmed number that is not active in the official list any more. It counts on (the list was late), or
 *  the jobs that need it are closed and a company's page stops (database: license_decide, 0103, with the note and the journal). */
export async function licenseEnded(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), kind = s(f, 'kind') === 'company' ? 'company' : 'pro', gone = s(f, 'gone') === '1', lic = s(f, 'lic');
  // it must still stand in the list of the page: "Still active" or a stopped page in another window took it out
  const { data: ended, error: silent } = await sb.rpc('licenses_lapsed'); if (silent) return NOT_SAVED;
  const stands = ((ended ?? []) as { kind: string; id: string; license_no: string }[]).some((x) => x.kind === kind && x.id === id && x.license_no === lic);
  const { data, error } = stands ? await sb.rpc('license_decide', { p_kind: kind, who: id, num: lic, gone }) : { data: null, error: null };
  if (error && !error.message.includes('license changed')) return NOT_SAVED;
  if (!stands || error) {
    const { data: now } = await sb.from(kind === 'company' ? 'companies' : 'pros').select('license_no').eq('id', id).maybeSingle(); // (the same number: decided in another window)
    return done(!now?.license_no || now.license_no === lic ? 'before' : 'changed', 'lapsed', { kind, who: id });
  }
  return done(!gone ? 'active' : kind === 'company' ? 'ended-co' : 'ended', 'lapsed', { kind, who: id, n: data?.closed, on: data?.under_way });
}

/** Nothing was changed by the press: decided (or the page was stopped) in another window, or the pro changed the links meanwhile. */
const linksMoved = async (sb: Sb, id: string) => {
  const { data: now } = await sb.from('pros').select('ext_links, ext_checked_at, status').eq('id', id).maybeSingle();
  return done(now && now.status !== 'suspended' && !now.ext_checked_at && Object.keys(now.ext_links ?? {}).length ? 'links-changed' : 'before', 'links', { who: id });
};
// "Profiles on other sites": the admin opened the links and decides about the ones shown on the page (the hidden "links" field).
export async function extOk(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id');
  const { data, error } = await sb.from('pros').update({ ext_checked_at: new Date().toISOString() }).eq('id', id).neq('status', 'suspended').eq('ext_links', s(f, 'links')).is('ext_checked_at', null).select('id');
  if (error) return NOT_SAVED; if (!data?.length) return linksMoved(sb, id);
  await notePro(sb, id, 'We checked your profiles on other sites: your page says now that they belong to you.', LINKS);
  await log(sb, 'Review-site links confirmed', await proName(sb, id));
  return done('links-ok', 'links', { who: id });
}
export async function extRemove(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id');
  const { data, error } = await sb.from('pros').update({ ext_links: {}, ext_checked_at: null }).eq('id', id).neq('status', 'suspended').eq('ext_links', s(f, 'links')).is('ext_checked_at', null).select('id');
  if (error) return NOT_SAVED; if (!data?.length) return linksMoved(sb, id);
  await notePro(sb, id, 'We could not confirm that the review-site links are your profiles, so they were removed. Add the right ones in “Work & chat settings”.', LINKS);
  await log(sb, 'Review-site links removed', await proName(sb, id));
  return done('links-off', 'links', { who: id });
}

/** Decided in another window meanwhile: the card showed (`was`) another state than the one of now, or (`refused`) an older refusal: one
 *  refused again stays closed, so its state says nothing. An old page never undoes a decision, in either direction. */
const movedOn = (f: FormData, now: string, refusedAt?: string | null) => (Boolean(s(f, 'was')) && s(f, 'was') !== now) || (Boolean(s(f, 'refused')) && s(f, 'refused') !== refusedAt);
/** The refusal that stands now: when it was written, and when the person asked to look again. */
const refusal = async (sb: Sb, kind: 'pro' | 'company', id: string) => {
  const { data, error } = await sb.from('refusals').select('at, again_at').eq(kind === 'company' ? 'company_id' : 'pro_id', id).maybeSingle();
  return { silent: Boolean(error), at: data?.at as string | undefined, again: data?.again_at as string | null | undefined };
};
/** An approval that found no row: decided in that very moment in another window, or the license number is another one now. */
const missed = async (sb: Sb, kind: 'pro' | 'company', id: string, was: string, at: Queue) =>
  done((await sb.from(kind === 'company' ? 'companies' : 'pros').select('status').eq('id', id).maybeSingle()).data?.status === was ? 'changed' : 'before', at, { kind, who: id });
/** A new pro, or one whose page was refused or stopped, is checked: the page is open, without the "not checked yet" label. */
export async function approvePro(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), lic = s(f, 'lic'), at = queueOf(f, 'pros');
  const licOk = Boolean(lic) && Boolean(f.get('license_ok'));
  const [{ data: cur, error }, shut] = await Promise.all([sb.from('pros').select('license_no, company_id, status').eq('id', id).maybeSingle(), refusal(sb, 'pro', id)]);
  if (error || shut.silent) return NOT_SAVED; if (!cur) return GONE;
  if (cur.status === 'verified' || movedOn(f, cur.status, shut.at)) return done('before', at); // (nobody is told twice)
  // the number the admin saw is the one decided on; another number sent meanwhile waits for its own check
  if ((cur.license_no ?? '') !== lic) return done('changed', at, { who: id });
  if (licOk && !cslbNo(lic)) return { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the license was not confirmed. Ask the pro for the license number.' };
  // The kind of insurance the admin saw goes with "Insurance seen": the page names it (California), so insurance is not
  // confirmed without one. The database clears the kind when there is no insurance (0086).
  const kind = s(f, 'insurance_kind'), insured = Boolean(f.get('insured_ok'));
  if (insured && !['liability', 'workers_comp', 'both'].includes(kind)) return { error: 'Choose the kind of insurance you saw: the pro page names it. Nothing was saved.' };
  const bad = Boolean(lic) && !licOk && !cur.company_id;
  const row = { status: 'verified', license_status: licOk ? 'verified' : 'none', id_verified: Boolean(f.get('id_ok')), insured, insurance_kind: insured ? kind : null, license_checked_at: new Date().toISOString() };
  const hit = await ifLicense(() => sb.from('pros').update(row).eq('id', id).eq('status', cur.status), lic);
  if (hit === 'failed') return NOT_SAVED; if (hit === 'changed') return missed(sb, 'pro', id, cur.status, at);
  if (bad) await dropLicense(sb, id, lic);
  if (licOk) await openLicenseJobs(sb, id);
  await notePro(sb, id, bad ? `We checked your profile. ${NOT_FOUND}` : cur.status === 'suspended' ? 'We checked your page again: it is open, and clients can ask you for visits.'
    : 'We checked your profile: the “not checked yet” label is gone from your page.', bad ? LICENSE : '/pro');
  await log(sb, bad ? 'Pro approved, license not confirmed' : 'Pro approved', await proName(sb, id));
  return done(bad ? 'approved-no' : 'approved', at, { who: id });
}
export async function approveCompany(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), lic = s(f, 'lic'), at = queueOf(f, 'companies');
  // Only a number of 5 to 8 digits is a CSLB license (the database counts no other), so a company without one is not
  // approved (the database refuses a checked company without it too).
  if (!cslbNo(lic)) return { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the company was not approved. Ask the company for its license number.' };
  const [{ data: co, error }, shut] = await Promise.all([sb.from('companies').select('name, owner_id, license_no, status').eq('id', id).maybeSingle(), refusal(sb, 'company', id)]);
  if (error || shut.silent) return NOT_SAVED; if (!co) return GONE;
  if (co.status === 'verified' || movedOn(f, co.status, shut.at)) return done('before', at);
  // approved with the license number the admin checked; a company that changed it meanwhile stays waiting
  const hit = await ifLicense(() => sb.from('companies').update({ status: 'verified' }).eq('id', id).eq('status', co.status), lic);
  if (hit === 'failed') return NOT_SAVED; if (hit === 'changed') return missed(sb, 'company', id, co.status, at);
  // A verified company's license covers its technicians: the license jobs they added while it was checked are switched on.
  const { data: techs } = await sb.from('pros').select('id').eq('company_id', id);
  for (const t of techs ?? []) await openLicenseJobs(sb, t.id);
  await notePro(sb, co.owner_id, 'Your company is verified and now public on NovaFides.', '/business');
  await log(sb, 'Company approved', co.name);
  return done('approved-co', at, { kind: 'company', who: id });
}
/** "Do not approve", "Refuse again" and "Stop this page", for a pro and for a company: one step of the database (refuse_check, 0103)
 *  closes the page and its open visits, tells the person the reason and the clients that the visit is closed, and writes the journal. */
export async function refusePage(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), kind = s(f, 'kind') === 'company' ? 'company' : 'pro', at = queueOf(f, kind === 'company' ? 'companies' : 'pros');
  // approved in another window: an old page does not stop it. Refused there, and nobody has asked to look again since: the person is not told twice
  const [{ data: now, error: quiet }, shut] = await Promise.all([sb.from(kind === 'company' ? 'companies' : 'pros').select('status').eq('id', id).maybeSingle(), refusal(sb, kind, id)]);
  if (quiet || shut.silent) return NOT_SAVED;
  if ((now && movedOn(f, now.status, shut.at)) || (shut.at && !shut.again)) return done('before', at);
  const { data, error } = await sb.rpc('refuse_check', { p_kind: kind, who: id, why: words(f), seen: s(f, 'was') || null }); // (`seen`: 0109, the same question asked under the lock)
  if (error?.message.includes('decided meanwhile')) return done('before', at);
  if (error) return error.message.includes('say why') ? { error: 'Write in a few words why.' } : error.message.includes('not found') ? GONE : NOT_SAVED;
  return done('stopped', at, { kind, who: id, n: data?.closed, on: data?.under_way });
}
/** A warning with its reason (database: admin_warn, 0103): the person reads it in Notifications, the journal keeps it. */
export async function warnPerson(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { error } = await sb.rpc('admin_warn', { uid: s(f, 'id'), why: words(f) });
  if (error) return error.message.includes('say why') ? { error: 'Write in a few words why.' } : error.message.includes('not found') ? GONE : NOT_SAVED;
  revalidatePath('/admin');
  return { ok: 'The warning is sent.' };
}

const REVIEW_REASONS = ['not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other'];
/** "Anna C. → Max Solo": how the journal names a review. */
const reviewName = async (sb: Sb, id: string) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = (await sb.from('reviews').select('author_name, pro:pros(display_name)').eq('id', id).maybeSingle()).data as any;
  return [r?.author_name, r?.pro?.display_name].filter(Boolean).join(' → ') || `review ${id}`;
};
/** Hides a review with a reason. Hiding it and closing its reports are one step in the database: a report is never closed with its
 *  review still shown, nor a hidden review left in a queue; the log says only what was done (Codex Part 6 reviews 13, 14). */
async function hide(sb: Sb, f: FormData, report: number | null): Promise<S> {
  if (!REVIEW_REASONS.includes(s(f, 'why'))) return { error: 'Pick a reason.' };
  if (s(f, 'why') === 'other' && words(f).length < 5) return { error: 'Write in a few words why.' };
  const { error } = await sb.rpc('admin_review_hide', { rid: s(f, 'review'), report, why: s(f, 'why'), words: words(f) || null });
  if (error) return { error: error.message.includes('no such review') ? 'It is not on the site any more.' : 'The review was not hidden, and nothing else was changed. Please try again.' };
}
/** A report about a review: it breaks a rule and is hidden, or it stays. The one who reported it reads the answer (0103). */
export async function decideReport(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const report = Number(s(f, 'id')) || null, what = s(f, 'do');
  const { data: q, error: silent } = await sb.from('review_reports').select('status').eq('id', report ?? 0).maybeSingle();
  // decided already (another admin, another tab): the page shows where it stands, and nothing is told or logged again
  if (silent) return NOT_SAVED; if (q?.status !== 'open') return done('before', 'review-reports');
  if (what === 'hide') { const no = await hide(sb, f, report); if (no) return no; }
  else if (what === 'keep') {
    const { data, error } = await sb.rpc('admin_review_keep', { report, words: words(f) || null });
    if (error) return NOT_SAVED; if (data === false) return done('before', 'review-reports');
  } else return { error: 'Press one of the two buttons.' };
  await log(sb, what === 'hide' ? 'Review hidden after a report' : 'Review kept after a report', await reviewName(sb, s(f, 'review')), words(f));
  return done(what === 'hide' ? 'hidden' : 'kept', 'review-reports');
}
/** Suspicious-pattern queue: count in full, keep the reduced weight, or hide (only when a rule is broken).
 *  A decision that was not saved says so and is not logged (Codex Part 6 review 14). */
export async function decideFlagged(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const what = s(f, 'do');
  const { data: r, error } = await sb.from('reviews').select('needs_review, hidden').eq('id', s(f, 'review')).maybeSingle();
  if (error) return NOT_SAVED; if (!r?.needs_review || r.hidden) return done('before', 'patterns');
  if (what === 'hide') { const no = await hide(sb, f, null); if (no) return no; }
  else if (what === 'count' || what === 'keep') { if ((await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: what })).error) return NOT_SAVED; }
  else return { error: 'Press one of the buttons.' };
  await log(sb, what === 'hide' ? 'Flagged review hidden' : what === 'count' ? 'Flagged review counted in full' : 'Flagged review kept with reduced weight', await reviewName(sb, s(f, 'review')), words(f));
  return done(what === 'hide' ? 'hidden-own' : what === 'count' ? 'counted' : 'reduced', 'patterns');
}

/** Close a report from a chat with the answer its reporter reads (database: close_chat_report, 0103). */
export async function closeChatReport(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { error } = await sb.rpc('close_chat_report', { r_id: Number(s(f, 'id')), words: words(f) });
  if (error) return error.message.includes('closed already') ? done('before', 'reports') : error.message.includes('say what') ? { error: 'Write your answer in a few words.' } : NOT_SAVED;
  return done('chat', 'reports');
}
/** The answer to a problem on an order: sent by the action of the orders, then said on this page. */
export async function answerProblem(p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { data: now } = await sb.from('problems').select('status, answered_at').eq('id', s(f, 'id')).maybeSingle();
  if (now?.status === 'resolved') return done('before', 'problems');
  // the other side wrote its answer after this page was opened: it is read first (the card is drawn again, what was typed stays)
  if (now && s(f, 'seen') !== (now.answered_at ?? '')) { revalidatePath('/admin'); return { error: 'The other side has answered since you opened this page, and its answer stands above now. Read it, then press the button again: your words are still here.' }; }
  const r = await resolveProblem(p, f);
  return r?.ok ? done('answered', 'problems') : r;
}

const thingError = (m: string) => m.includes('pick a reason') ? 'Pick a reason.' : m.includes('say why') ? 'Write in a few words why.' : m.includes('removed already') ? 'It is removed already.'
  : m.includes('another answer') ? 'This pro has written another answer to the same question since then. One question takes one answer from a pro.' : m.includes('recommended again') ? 'This neighbor has recommended the same pro under the same question since then. One is enough.' : m.includes('not found') ? 'It is not on the site any more.' : NOT_SAVED.error;
/** The pages that show records people write. */
const refreshOpen = () => { for (const x of ['/admin', '/feed', '/questions', '/lounge', '/neighbors']) revalidatePath(x, x === '/admin' ? undefined : 'layout'); };

/** How many reports on the record of the form are open now; null: the database did not answer. */
const stillOpen = async (sb: Sb, f: FormData): Promise<number | null> => { const { count, error } = await sb.from('user_reports').select('id', { count: 'exact', head: true }).eq('what', s(f, 'what')).eq('thing_id', s(f, 'id')).eq('status', 'open'); return error ? null : count ?? 0; };
/** The card showed reports and none is open any more: decided in another window, one way or the other. */
const reportsDecided = (f: FormData): never => { if (s(f, 'back')) redirect(`${safePath(s(f, 'back'), '/admin')}?done=before`); return done('before', 'reports'); };

/** Remove a record with a reason (database: remove_thing, 0094): hidden from everybody, its open reports are closed, the
 *  writer gets a note with the reason, and the journal its line. Nothing is erased. */
export async function removeThing(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const what = s(f, 'what'), id = s(f, 'id');
  if (s(f, 'open')) { const n = await stillOpen(sb, f); if (n === null) return NOT_SAVED; if (!n) return reportsDecided(f); } // (without a report the owner removes what he sees)
  const { error } = await sb.rpc('remove_thing', { w: what, i: id, why: s(f, 'why') || null, words: words(f) });
  if (error) return { error: thingError(error.message) };
  refreshOpen();
  if (s(f, 'back')) redirect(`${safePath(s(f, 'back'), '/admin')}?done=removed`);
  return done('removed', 'reports');
}
/** It breaks no rule: the reports on it are closed, the people who sent them get a note, the record stays. */
export async function keepThing(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const back = s(f, 'back') && safePath(s(f, 'back'), '/admin');
  const n = await stillOpen(sb, f); if (n === null) return NOT_SAVED; if (!n) return reportsDecided(f);
  if ((await sb.rpc('keep_thing', { w: s(f, 'what'), i: s(f, 'id'), note: words(f) })).error) return NOT_SAVED;
  if (back) { revalidatePath('/admin'); redirect(`${back}?done=kept`); }
  return done(s(f, 'gone') ? 'gone' : 'stays', 'reports');
}
/** The second look at a removed record: back on the site, or it stays removed; the writer reads the answer. */
async function decideRemoved(f: FormData, back: boolean): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { data: now } = await sb.from('removed_things').select('decision').eq('id', s(f, 'id')).maybeSingle();
  if (now && (movedOn(f, now.decision ?? 'none') || now.decision === 'back' || (now.decision && !back))) return done('before', 'again'); // (`was`: the decision the card showed)
  const { error } = await sb.rpc('decide_removed', { r: s(f, 'id'), back, words: words(f) });
  if (error) return { error: thingError(error.message) };
  refreshOpen();
  return done(back ? 'back' : 'stays-removed', 'again');
}
export async function putBack(_p: S, f: FormData): Promise<S> { return decideRemoved(f, true); }
export async function staysRemoved(_p: S, f: FormData): Promise<S> { return decideRemoved(f, false); }
