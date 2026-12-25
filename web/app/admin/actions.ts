'use server';
import { resolveProblem } from '@/app/orders/actions';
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

/** Moderation journal: what was decided, about whom, and why. (Licenses, approvals, refusals, warnings, removals and chat reports are
 *  written there by the database itself, in the same step as the decision and the note to the person.) */
async function log(sb: Sb, action: string, target: string, note?: string) {
  await sb.from('admin_log').insert({ action, target: target.slice(0, 200), note: note?.trim().slice(0, 500) || null });
}
const proName = async (sb: Sb, id: string) => ((await sb.from('pros').select('display_name').eq('id', id).maybeSingle()).data?.display_name as string | undefined) ?? id;
const notePro = (sb: Sb, uid: string, msg: string, link?: string) => sb.rpc('admin_notify', { uid, msg, ...(link ? { link } : {}) });
const LINKS = '/account/work#links';

/** Nothing was changed by the press: the pro sent another number meanwhile, or this one does not wait any more (it was decided, or the
 *  page was stopped, in another window). */
const licenseMoved = async (sb: Sb, id: string, lic: string) => {
  const { data: p } = await sb.from('pros').select('license_no, license_status, status').eq('id', id).maybeSingle();
  return done(p?.status === 'verified' && p.license_status === 'pending' && p.license_no !== lic ? 'changed' : 'before', 'licenses', { who: id });
};

// Only a number of 5 to 8 digits is a CSLB license (the database counts no other): such a number is not confirmed.
const NOT_CSLB = { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the license was not confirmed. Ask the pro for the license number.' };
/** "Licenses to check": the admin opened the number on the CSLB site and decides. The number, the jobs that need it, the note to the pro
 *  and the journal are one step of the database (license_answer, 0112): it changes nothing when this number does not wait any more. */
async function answerLicense(f: FormData, ok: boolean): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), lic = s(f, 'lic');
  if (ok && !cslbNo(lic)) return NOT_CSLB;
  const { data, error } = await sb.rpc('license_answer', { who: id, num: lic, ok });
  if (error) return NOT_SAVED; if (!data) return licenseMoved(sb, id, lic);
  return done(ok ? 'confirmed' : data === 'covered' ? 'covered' : 'not-found', 'licenses', { who: id }); // ('covered': the license of their company counts, no job is closed)
}
export async function licenseFound(_p: S, f: FormData): Promise<S> { return answerLicense(f, true); }
export async function licenseNotFound(_p: S, f: FormData): Promise<S> { return answerLicense(f, false); }
/** "Licenses that ended": a confirmed number that is not active in the official list any more. It counts on (the list was late), or
 *  the jobs that need it are closed and a company's page stops (database: license_decide, 0112, with the note and the journal). The
 *  card must still stand in that list: "Still active" or a stopped page in another window took it out. */
export async function licenseEnded(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), kind = s(f, 'kind') === 'company' ? 'company' : 'pro', gone = s(f, 'gone') === '1', lic = s(f, 'lic');
  const { data, error } = await sb.rpc('license_decide', { p_kind: kind, who: id, num: lic, gone });
  if (error && !error.message.includes('license changed')) return NOT_SAVED;
  if (error) {
    const { data: now } = await sb.from(kind === 'company' ? 'companies' : 'pros').select('license_no').eq('id', id).maybeSingle(); // (the same number: decided in another window)
    return done(!now?.license_no || now.license_no === lic ? 'before' : 'changed', 'lapsed', { kind, who: id });
  }
  return done(!gone ? 'active' : kind === 'company' ? 'ended-co' : data?.company ? 'ended-covered' : 'ended', 'lapsed', { kind, who: id, n: data?.closed, on: data?.under_way });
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

/** Decided in another window meanwhile: the card showed (`was`) another state than the one of now, or (`refused`, empty: none) another
 *  refusal: a pro refused again stays closed, and a company that asks again waits like a new one, so the state alone says nothing. An old
 *  page never undoes a decision, in either direction. */
const movedOn = (f: FormData, now: string, refusedAt?: string | null) => (Boolean(s(f, 'was')) && s(f, 'was') !== now) || (f.has('refused') && s(f, 'refused') !== (refusedAt ?? ''));
/** The refusal that stands now: when it was written, and when the person asked to look again. */
const refusal = async (sb: Sb, kind: 'pro' | 'company', id: string) => {
  const { data, error } = await sb.from('refusals').select('at, again_at').eq(kind === 'company' ? 'company_id' : 'pro_id', id).maybeSingle();
  return { silent: Boolean(error), at: data?.at as string | undefined, again: data?.again_at as string | null | undefined };
};
/** An approval: the page, the boxes, the jobs a license opens, the note and the journal are one step of the database (approve_check,
 *  0112). It approves what stood on the card: when the number, the state or the refusal is another one now, nothing is changed. */
async function approve(sb: Sb, f: FormData, kind: 'pro' | 'company', saw: { lic_ok?: boolean; id_ok?: boolean; ins?: string | null } = {}): Promise<S> {
  const id = s(f, 'id'), at = queueOf(f, kind === 'company' ? 'companies' : 'pros');
  if (!s(f, 'refused')) { const shut = await refusal(sb, kind, id); if (shut.silent) return NOT_SAVED; if (shut.at) return done('before', at); } // (no refusal on the card: it is older than the one that stands now)
  const { data, error } = await sb.rpc('approve_check', { p_kind: kind, who: id, num: s(f, 'lic'), seen: s(f, 'was') || null, refused: s(f, 'refused') || null, ...saw });
  if (error) return error.message.includes('not found') ? GONE : NOT_SAVED;
  return done(data === 'before' || data === 'changed' || data === 'approved-no' || data === 'approved-covered' ? data : kind === 'company' ? 'approved-co' : 'approved', at, { kind, who: id });
}
/** A new pro, or one whose page was refused or stopped, is checked: the page is open, without the "not checked yet" label. */
export async function approvePro(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const lic = s(f, 'lic'), licOk = Boolean(lic) && Boolean(f.get('license_ok'));
  if (licOk && !cslbNo(lic)) return NOT_CSLB;
  // The kind of insurance the admin saw goes with "Insurance seen": the page names it (California), so insurance is not
  // confirmed without one.
  const kind = s(f, 'insurance_kind'), insured = Boolean(f.get('insured_ok'));
  if (insured && !['liability', 'workers_comp', 'both'].includes(kind)) return { error: 'Choose the kind of insurance you saw: the pro page names it. Nothing was saved.' };
  return approve(sb, f, 'pro', { lic_ok: licOk, id_ok: Boolean(f.get('id_ok')), ins: insured ? kind : null });
}
/** A company: its license covers its technicians, so the jobs that waited for one are open. */
export async function approveCompany(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  // Only a number of 5 to 8 digits is a CSLB license (the database counts no other), so a company without one is not
  // approved (the database refuses a checked company without it too).
  if (!cslbNo(s(f, 'lic'))) return { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the company was not approved. Ask the company for its license number.' };
  return approve(sb, f, 'company');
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
/** Whether the writer had used the one correction when the page was opened (reviews.updated_once): a review is not decided about by
 *  words that were corrected since. The card is drawn again with the new words, and what was typed stays. */
const edited = (f: FormData) => (s(f, 'edited') ? s(f, 'edited') === '1' : null);
const REWRITTEN = { error: 'The client has changed this review since you opened this page, and the new words stand above now. Read them, then press the button again: your words are still here.' };
/** Hides a review with a reason. Hiding it and closing its reports are one step in the database: a report is never closed with its
 *  review still shown, nor a hidden review left in a queue; the log says only what was done (Codex Part 6 reviews 13, 14). */
async function hide(sb: Sb, f: FormData, report: number | null, at: Queue): Promise<S> {
  if (!REVIEW_REASONS.includes(s(f, 'why'))) return { error: 'Pick a reason.' };
  if (s(f, 'why') === 'other' && words(f).length < 5) return { error: 'Write in a few words why.' };
  const { data, error } = await sb.rpc('admin_review_hide', { rid: s(f, 'review'), report, why: s(f, 'why'), words: words(f) || null, edited: edited(f) });
  if (error?.message.includes('changed since')) { revalidatePath('/admin'); return REWRITTEN; }
  if (error) return { error: error.message.includes('no such review') ? 'It is not on the site any more.' : 'The review was not hidden, and nothing else was changed. Please try again.' };
  if (!data) return done('before', at);
}
/** A report about a review: it breaks a rule and is hidden, or it stays. The one who reported it reads the answer (0103). */
export async function decideReport(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const report = Number(s(f, 'id')) || null, what = s(f, 'do');
  // (decided already, by another admin or in another tab: the database changes nothing, and nothing is told or logged again)
  if (!report) return done('before', 'review-reports');
  if (what === 'hide') { const no = await hide(sb, f, report, 'review-reports'); if (no) return no; }
  else if (what === 'keep') {
    const { data, error } = await sb.rpc('admin_review_keep', { report, words: words(f) || null });
    if (error) return NOT_SAVED; if (!data) return done('before', 'review-reports');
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
  if (what === 'hide') { const no = await hide(sb, f, null, 'patterns'); if (no) return no; }
  else if (what === 'count' || what === 'keep') {
    const { data, error: no } = await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: what, edited: edited(f) });
    if (no?.message.includes('changed since')) { revalidatePath('/admin'); return REWRITTEN; }
    if (no) return NOT_SAVED; if (!data) return done('before', 'patterns');
  }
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
