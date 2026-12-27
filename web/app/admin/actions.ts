'use server';
import { resolveProblem } from '@/app/orders/actions';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { cslbNo } from '@/lib/claims';
import { formText } from '@/lib/form-words';
import { INSURANCE } from '@/lib/insurance';
import { LOST, LOST_PRESS, pressedAgain, refused } from '@/lib/lost';
import { howMany } from '@/lib/more';
import { ANSWERED_SINCE, clientGone, REPORT_ANSWERED } from '@/lib/orders';
import { goneSince } from '@/lib/gone';
import { dropLeftOver } from '@/lib/photo-place';
import { extra, read } from '@/lib/read';
import { safePath } from '@/lib/safe-path';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';
import { isQueue, QUEUE_KEYS, type Did, type Queue } from './data';

type S = { error?: string; ok?: string } | undefined;
const s = (f: FormData, k: string) => String(f.get(k) ?? '');
/** What the owner typed for the other person: a reason, an answer. */
const words = (f: FormData) => formText(f.get('words'), 500);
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
/** The same when the database refused it in so many words. Without any answer the decision may have been saved: the next press says it
 *  (a decision is about what stood on the card, so nothing is decided twice). */
const notSaved = (e: { code?: string }, f: FormData) => (refused(e.code) ? NOT_SAVED : { error: words(f) ? LOST : LOST_PRESS });
const GONE = { error: 'This page is not on the site any more.' };
// (the database writes nothing to a closed account, and has no email or phone of it to show)
const CLOSED = { error: 'This account is closed: there is nobody to write to.' };

/** After a decision: the page as it is now, with a line about what was done under the heading of its queue (didSay). `t` makes every
 *  answer a new one: the same words a second time come into view again. The lists keep the length they had there ("Show more"). */
async function done(did: Did, at: Queue, more: Record<string, string | number | undefined> = {}): Promise<never> {
  revalidatePath('/admin');
  const q = new URLSearchParams({ did, at, t: Date.now().toString(36) }); for (const [k, v] of Object.entries(more)) if (v) q.set(k, String(v));
  const page = (await headers()).get('referer') ?? '', was = URL.canParse(page) ? new URL(page) : null;
  if (was?.pathname === '/admin') for (const k of [...QUEUE_KEYS, 'removed', 'journal']) if (was.searchParams.get(k)) q.set(k, String(howMany(was.searchParams.get(k))));
  redirect(`/admin?${q}#${at}`);
}
/** The queue the form stands in (a pro can wait among the new ones or among the ones that were refused). */
const queueOf = (f: FormData, or: Queue): Queue => { const at = s(f, 'at'); return isQueue(at) ? at : or; };

/** Nothing was changed by the press: the pro sent another number meanwhile, or this one does not wait any more (it was decided, or the
 *  page was stopped, in another window). */
const licenseMoved = async (sb: Sb, id: string, lic: string) => {
  const { data: p, error } = await sb.from('pros').select('license_no, license_status, status').eq('id', id).maybeSingle();
  if (error) return NOT_SAVED; // (which of the two it is nobody knows: the next press says it)
  return done(p?.status === 'verified' && p.license_status === 'pending' && p.license_no !== lic ? 'changed' : 'before', 'licenses', { who: id });
};

/** Two checked pages have one license number only when the administrator read it on the card (`twins`: the pages it named, twinsOf). The
 *  database looks again while it holds the number (license_taken, 0112): one that got it since then, in another window, is named on the card first. */
const seenTwins = (f: FormData) => s(f, 'twins').split(' ').filter(Boolean);
const anotherTwin = (): S => { revalidatePath('/admin'); return { error: 'Another checked page got this license number after you opened this one, so nothing was confirmed. The card names that page now: look at it, then press the button again.' }; };

// Only a number of 5 to 8 digits is a CSLB license (the database counts no other): such a number is not confirmed.
const NOT_CSLB = { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the license was not confirmed. Ask the pro for the license number.' };
/** "Licenses to check": the admin opened the number on the CSLB site and decides. The number, the jobs that need it, the note to the pro
 *  and the journal are one step of the database (license_answer, 0112): it changes nothing when this number does not wait any more. */
async function answerLicense(f: FormData, ok: boolean): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), lic = s(f, 'lic');
  if (ok && !cslbNo(lic)) return NOT_CSLB;
  const { data, error } = await sb.rpc('license_answer', { who: id, num: lic, ok, nm: s(f, 'name') || null, twins: seenTwins(f) });
  if (error) return notSaved(error, f); if (!data) return licenseMoved(sb, id, lic);
  if (data.said === 'twin') return anotherTwin();
  if (data.said === 'renamed') return done('renamed', 'licenses', { who: id }); // the number was compared with the name on the card
  // ('covered': the license of their company counts, no job is closed; `c`, `h`: the visits that cannot start now and the invites that are closed)
  return done(ok ? 'confirmed' : data.said === 'covered' ? 'covered' : 'not-found', 'licenses', { who: id, c: data.clients, h: data.helpers });
}
export async function licenseFound(_p: S, f: FormData): Promise<S> { return answerLicense(f, true); }
export async function licenseNotFound(_p: S, f: FormData): Promise<S> { return answerLicense(f, false); }
/** "Licenses that ended": a confirmed number that is not active in the official list any more. It counts on (the list was late), or
 *  the jobs that need it are closed and a company's page stops (database: license_decide, 0112, with the note and the journal). The
 *  card must still stand in that list: "Still active" or a stopped page in another window took it out. */
export async function licenseEnded(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), kind = s(f, 'kind') === 'company' ? 'company' : 'pro', gone = s(f, 'gone') === '1', lic = s(f, 'lic');
  const { data, error } = await sb.rpc('license_decide', { p_kind: kind, who: id, num: lic, gone });
  if (error && !error.message.includes('license changed')) return notSaved(error, f);
  if (error) {
    const { data: now, error: silent } = await sb.from(kind === 'company' ? 'companies' : 'pros').select('license_no').eq('id', id).maybeSingle(); // (the same number: decided in another window)
    if (silent) return NOT_SAVED;
    return done(!now?.license_no || now.license_no === lic ? 'before' : 'changed', 'lapsed', { kind, who: id });
  }
  return done(!gone ? 'active' : kind === 'company' ? 'ended-co' : data?.company ? 'ended-covered' : 'ended', 'lapsed', { kind, who: id, n: data?.closed, b: data?.back, q: data?.quotes, on: data?.under_way, c: data?.clients, h: data?.helpers });
}

/** "Profiles on other sites": the admin opened the links and decides about the ones shown on the page (the hidden "links" field). The
 *  answer, the note to the pro and the journal are one step of the database (links_answer, 0112): it changes nothing when the pro has
 *  other links now, or these were decided about, or the page was stopped, in another window. */
async function answerLinks(f: FormData, ok: boolean): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id');
  let links: unknown = null; try { links = JSON.parse(s(f, 'links')); } catch { /* (no links in the form: they are not the ones of the pro) */ }
  const { data, error } = await sb.rpc('links_answer', { who: id, links, ok });
  if (error) return notSaved(error, f); if (data) return done(ok ? 'links-ok' : 'links-off', 'links', { who: id });
  const { data: now, error: silent } = await sb.from('pros').select('ext_links, ext_checked_at, status').eq('id', id).maybeSingle();
  if (silent) return NOT_SAVED;
  return done(now && now.status !== 'suspended' && !now.ext_checked_at && Object.keys(now.ext_links ?? {}).length ? 'links-changed' : 'before', 'links', { who: id });
}
export async function extOk(_p: S, f: FormData): Promise<S> { return answerLinks(f, true); }
export async function extRemove(_p: S, f: FormData): Promise<S> { return answerLinks(f, false); }

/** What stood on the card beside its question: the state of the page, when it was refused, and when the person asked to look again
 *  (empty: neither). The database compares them with the ones of now while it holds the page (card_moved, 0112): a pro refused again stays
 *  closed, and a company that asks again waits like a new one, so the state alone says nothing. An old page never undoes a decision, in
 *  either direction, and a newer request is read before it is answered. */
const stood = (f: FormData) => ({ seen: s(f, 'was') || null, refused: s(f, 'refused') || null, asked: s(f, 'asked') });
// "ID checked" says that a photo was compared with an ID (the database asks for one too)
const NO_PHOTO = { error: 'There is no photo on the page, so there is nothing to compare the ID with. Nothing was saved.' };
/** An approval: the page, the boxes, the jobs a license opens, the note and the journal are one step of the database (approve_check,
 *  0112). It approves what stood on the card: when the number, the state, the refusal, the request, the name a license was compared with,
 *  the name or the photo the ID was compared with, or anything else on the page is another one now, nothing is changed, and the line under
 *  the heading says what is new. */
async function approve(sb: Sb, f: FormData, kind: 'pro' | 'company', saw: { lic_ok?: boolean; id_ok?: boolean; ins?: string | null; nm?: string; face?: string } = {}): Promise<S> {
  const id = s(f, 'id'), at = queueOf(f, kind === 'company' ? 'companies' : 'pros');
  const { data, error } = await sb.rpc('approve_check', { p_kind: kind, who: id, num: s(f, 'lic'), ...stood(f), ...saw, card: s(f, 'card') || null, twins: seenTwins(f) });
  if (error) return error.message.includes('not found') ? GONE : error.message.includes('no photo') ? NO_PHOTO : notSaved(error, f);
  if (data === 'twin') return anotherTwin();
  // (a company that asks again waits among the new ones)
  return done(data === 'approved' && kind === 'company' ? 'approved-co' : data as Did, data === 'asked' && kind === 'company' ? 'companies' : at, { kind, who: id });
}
/** A new pro, or one whose page was refused or stopped, is checked: the page is open, without the "not checked yet" label. */
export async function approvePro(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const lic = s(f, 'lic'), licOk = Boolean(lic) && Boolean(f.get('license_ok'));
  if (licOk && !cslbNo(lic)) return NOT_CSLB;
  // The kind of insurance the admin saw goes with "Insurance seen": the page names it (California), so insurance is not
  // confirmed without one.
  const kind = s(f, 'insurance_kind'), insured = Boolean(f.get('insured_ok'));
  if (insured && !Object.hasOwn(INSURANCE, kind)) return { error: 'Choose the kind of insurance you saw: the pro page names it. Nothing was saved.' };
  return approve(sb, f, 'pro', { lic_ok: licOk, id_ok: Boolean(f.get('id_ok')), ins: insured ? kind : null, nm: s(f, 'name'), face: s(f, 'face') });
}
/** A company: its license covers its technicians, so the jobs that waited for one are open. */
export async function approveCompany(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  // Only a number of 5 to 8 digits is a CSLB license (the database counts no other), so a company without one is not
  // approved (the database refuses a checked company without it too).
  if (!cslbNo(s(f, 'lic'))) return { error: 'This is not a CSLB license number (it has 5 to 8 digits), so the company was not approved. Ask the company for its license number.' };
  return approve(sb, f, 'company', { nm: s(f, 'name') });
}
/** "Do not approve", "Refuse again" and "Stop this page", for a pro and for a company: one step of the database (refuse_check, 0112)
 *  closes the page and its open visits, tells the person the reason and the clients that the visit is closed, and writes the journal. It is
 *  about the page as it was read (`card`): one that was corrected while the reason was written keeps its visits, is drawn again, and is
 *  looked at first. The next press goes through without that question (`again`: the question was not closed since, ConfirmStep): somebody who
 *  keeps changing the page does not hold the decision up. */
const CARD_CHANGED = 'The page was changed after you opened it, so nothing was decided. The card shows it as it is now, and the link on the card opens the page with its prices and photos. Look, then press the button again. Your words are still here.';
export async function refusePage(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const id = s(f, 'id'), kind = s(f, 'kind') === 'company' ? 'company' : 'pro', at = queueOf(f, kind === 'company' ? 'companies' : 'pros');
  const { data, error } = await sb.rpc('refuse_check', { p_kind: kind, who: id, why: words(f), ...stood(f), card: _p?.error === CARD_CHANGED && s(f, 'again') ? null : s(f, 'card') || null });
  if (error?.message.includes('card changed')) { for (const at of ['/admin', '/pro/[slug]', '/company/[slug]']) revalidatePath(at, 'page'); return { error: CARD_CHANGED }; }
  if (error?.message.includes('decided meanwhile')) return done('before', at);
  // (the card is drawn again with the new request, and what was typed stays)
  if (error?.message.includes('asked again')) { revalidatePath('/admin'); return { error: 'There is a new request to look again since you opened this page: it stands on the card now. Read it, then press the button again: your words are still here.' }; }
  if (error) return error.message.includes('say why') ? { error: 'Write in a few words why.' } : error.message.includes('not found') ? GONE : notSaved(error, f);
  return done('stopped', at, { kind, who: id, n: data?.closed, b: data?.back, q: data?.quotes, on: data?.under_way, h: data?.helpers });
}
/** "For the NovaFides team" on the page of a pro (TeamBox): the marks of a page that is open already, for the name and the photo that stand
 *  in the box. The marks, the note to the pro and the journal are one step of the database (admin_marks, 0112). */
export async function saveMarks(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const kind = s(f, 'insurance_kind');
  const { data, error } = await sb.rpc('admin_marks', { who: s(f, 'id'), nm: s(f, 'name'), face: s(f, 'face'), seen: s(f, 'seen'), id_ok: Boolean(f.get('id_ok')), ins: Object.hasOwn(INSURANCE, kind) ? kind : null });
  if (error) return error.message.includes('no photo') ? NO_PHOTO : error.message.includes('not found') ? GONE : notSaved(error, f);
  revalidatePath('/pro/[slug]', 'page'); // the page as it is now: the marks clients read, and what the box compares
  // (a mark that went off: the note promises a letter about how to show the paper again, and the administrator writes it)
  const [idWas, insWas] = s(f, 'seen').split('|'), off = Boolean((idWas && !f.get('id_ok')) || (insWas && !Object.hasOwn(INSURANCE, kind)));
  return data === 'face-changed' ? { error: 'The name or the photo is another one now, so nothing was saved. Compare it with the ID again.' }
    : data === 'before' ? { error: 'The marks were changed, or the page was stopped, in another window, so nothing was saved. Look at what stands here now.' }
    : { ok: data === 'same' ? 'The page has these marks already. Nothing was changed.' : off ? 'Saved. The note to the pro says that NovaFides will write how to show the ID or the paper again: press “Write to them” below and do it now.' : 'Saved. The page says it now, and the pro got a note.' };
}
/** A warning with its reason (database: admin_warn, 0103): the person reads it in Notifications, the journal keeps it. */
export async function warnPerson(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { error } = await sb.rpc('admin_warn', { uid: s(f, 'id'), why: words(f) });
  if (error) return error.message.includes('say why') ? { error: 'Write in a few words why.' } : error.message.includes('not found') ? CLOSED : notSaved(error, f);
  revalidatePath('/admin');
  return { ok: 'The warning is sent.' };
}

/** "Email and phone" on a card (database: admin_contact, for an administrator only): they come when they are asked for. */
export type Contact = { email?: string | null; phone?: string | null; error?: string };
export async function contactOf(who: string): Promise<Contact> {
  const sb = await admin(); if (!sb) return OUT;
  const { data, error } = await sb.rpc('admin_contact', { who });
  if (error) return { error: 'The email and the phone did not come. Please try again.' };
  const x = (data as { email: string | null; phone: string | null }[] | null)?.[0]; return x ? { email: x.email, phone: x.phone } : CLOSED;
}
/** "Write to them": how to show an ID or a paper, or what is wrong with a number (database: admin_write). A note that goes by email too;
 *  the journal keeps it. */
export async function writePerson(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const who = s(f, 'who'); const { error } = await sb.rpc('admin_write', { who, words: words(f), company: s(f, 'company') === '1' });
  if (error) return error.message.includes('say what') ? { error: 'Write your message in a few words.' }
    // (nor does it write to the administrator who presses: the box of the team stands on their own page too)
    : error.message.includes('not found') ? who === (await getMe())?.id ? { error: 'This is your own account: there is nobody to write to.' } : CLOSED
    : { error: refused(error.code) ? 'Your message was not sent. Please try again: your words are still here.' : LOST };
  revalidatePath('/admin');
  // (somebody who turned emails off gets only the note on the site, and in the quiet hours they chose the email waits: then the administrator should know it)
  const p = extra(await sb.from('profiles').select('email_notify, quiet_from, quiet_to').eq('id', who).maybeSingle()); const mail = p?.email_notify as boolean | undefined;
  const waits = mail && p?.quiet_from != null && extra(await sb.rpc('in_quiet_hours', { f: p.quiet_from, t: p.quiet_to }));
  return { ok: waits ? 'Sent: a note on the site. This person has quiet hours, so the email comes when they are over.' : mail ? 'Sent: a note on the site and an email.' : mail === false ? 'Sent: a note on the site. This person turned our emails off: “Email and phone” shows how else to reach them.' : 'Sent: a note on the site, and an email unless this person turned emails off.' };
}

const REVIEW_REASONS = ['not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other'];
/** Whether the writer had used the one correction when the page was opened (reviews.updated_once): a review is not decided about by
 *  words that were corrected since. The card is drawn again with the new words, and what was typed stays. */
const edited = (f: FormData) => (s(f, 'edited') ? s(f, 'edited') === '1' : null);
const REWRITTEN = 'The client has changed this review since you opened this page, and the new words stand above now. Read them, then press the button again.';
const REWRITTEN_KEPT = 'The client has changed this review since you opened this page, and the new words stand above now. Read them, then press the button again: your words are still here.';
const rewritten = (f: FormData): S => { revalidatePath('/admin'); return { error: words(f) ? REWRITTEN_KEPT : REWRITTEN }; };
/** Hides a review with a reason. Hiding it and closing its reports are one step in the database: a report is never closed with its
 *  review still shown, nor a hidden review left in a queue. The journal of the decisions is written by the database in the same step
 *  (review_journal, 0112): written here, a decision whose answer was lost had no line in it. */
async function hide(sb: Sb, f: FormData, report: number | null, at: Queue): Promise<S> {
  if (!REVIEW_REASONS.includes(s(f, 'why'))) return { error: 'Pick a reason.' };
  if (s(f, 'why') === 'other' && words(f).length < 5) return { error: 'Write in a few words why.' };
  const { data, error } = await sb.rpc('admin_review_hide', { rid: s(f, 'review'), report, why: s(f, 'why'), words: words(f) || null, edited: edited(f) });
  if (error?.message.includes('changed since')) return rewritten(f);
  if (error) return { error: error.message.includes('no such review') ? 'It is not on the site any more.' : refused(error.code) ? 'The review was not hidden, and nothing else was changed. Please try again.' : notSaved(error, f).error };
  if (!data) return done('before', at);
}
/** A report about a review: it breaks a rule and is hidden, or it stays. The one who reported it reads the answer (0103). */
export async function decideReport(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const report = Number(s(f, 'id')) || null, what = s(f, 'do');
  // (decided already, by another admin or in another tab: the database changes nothing, and nothing is told or logged again)
  if (!report) return done('before', 'review-reports');
  if (what === 'hide') { const no = await hide(sb, f, report, 'review-reports'); if (no) return no; }
  else if (what === 'keep') {
    const { data, error } = await sb.rpc('admin_review_keep', { report, words: words(f) || null, edited: edited(f) });
    if (error?.message.includes('changed since')) return rewritten(f);
    if (error) return notSaved(error, f); if (!data) return done('before', 'review-reports');
  } else return { error: 'Press one of the two buttons.' };
  return done(what !== 'hide' ? 'kept' : await criticGone(sb, f) ? 'hidden-gone' : 'hidden', 'review-reports');
}
/** Suspicious-pattern queue: count in full, keep the reduced weight, or hide (only when a rule is broken).
 *  A decision that was not saved says so (Codex Part 6 review 14). */
export async function decideFlagged(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const what = s(f, 'do');
  const { data: r, error } = await sb.from('reviews').select('needs_review, hidden').eq('id', s(f, 'review')).maybeSingle();
  if (error) return NOT_SAVED; if (!r?.needs_review || r.hidden) return done('before', 'patterns');
  if (what === 'hide') { const no = await hide(sb, f, null, 'patterns'); if (no) return no; }
  else if (what === 'count' || what === 'keep') {
    const { data, error: no } = await sb.rpc('admin_review_decide', { rid: s(f, 'review'), decision: what, edited: edited(f), words: words(f) || null });
    if (no?.message.includes('changed since')) return rewritten(f);
    if (no) return notSaved(no, f); if (!data) return done('before', 'patterns');
  }
  else return { error: 'Press one of the buttons.' };
  return done(what === 'hide' ? await criticGone(sb, f) ? 'hidden-own-gone' : 'hidden-own' : what === 'count' ? 'counted' : 'reduced', 'patterns');
}

/** Close a report from a chat with the answer its reporter reads (database: close_chat_report, 0103). */
export async function closeChatReport(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { error } = await sb.rpc('close_chat_report', { r_id: Number(s(f, 'id')), words: words(f) });
  if (error) return error.message.includes('closed already') ? done('before', 'reports') : error.message.includes('say what') ? { error: 'Write your answer in a few words.' } : notSaved(error, f);
  return done(await isGone(sb, extra(await sb.from('user_reports').select('reporter_id').eq('id', Number(s(f, 'id'))).maybeSingle())?.reporter_id) ? 'chat-gone' : 'chat', 'reports');
}
/** The answer to a problem on an order: sent by the action of the orders, then said on this page. */
export async function answerProblem(p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { data: now, error } = await sb.from('problems').select('status, answered_at, kind, reporter_id, booking:bookings(client_id, client_name)').eq('id', s(f, 'id')).maybeSingle();
  if (error) return pressedAgain(f) ? { error: LOST } : NOT_SAVED;
  // (after a press without an answer it may be this very one that closed the report: resolveProblem looks)
  if (now?.status === 'resolved' && !pressedAgain(f)) return done('before', 'problems');
  // the other side wrote its answer after this page was opened: it is read first (the card is drawn again, what was typed stays)
  if (now?.status === 'open' && s(f, 'seen') !== (now.answered_at ?? '')) { revalidatePath('/admin'); return { error: ANSWERED_SINCE }; }
  const r = await resolveProblem(p, f), b = [now?.booking ?? []].flat()[0];
  if (r?.error === REPORT_ANSWERED) return done('before', 'problems');
  return r?.ok ? done(now?.kind === 'behavior' && b && now.reporter_id === b.client_id && clientGone(b) ? 'chat-gone' : 'answered', 'problems') : r;
}

const thingError = ({ message: m, code }: { message: string; code?: string }, f: FormData) => m.includes('pick a reason') ? 'Pick a reason.' : m.includes('say why') ? 'Write in a few words why.' : m.includes('removed already') ? 'It is removed already.'
  : m.includes('another answer') ? 'This pro has written another answer to the same question since then. One question takes one answer from a pro.' : m.includes('writer gone') ? 'The writer’s account is closed, so it cannot be put back: nobody would answer for it.' : m.includes('recommended again') ? 'This neighbor has recommended the same pro under the same question since then. One is enough.' : m.includes('not found') ? 'It is not on the site any more.' : notSaved({ code }, f).error;
/** Whether this person has closed the account: nobody is there to read a note, and no line says that one went out. */
const isGone = async (sb: Sb, who: string | null | undefined): Promise<boolean> => Boolean(who && (extra(await sb.rpc('closed_people', { ids: [who] })) as string[] | null)?.length);
/** The same for the writer of a removed record. */
const writerGone = async (sb: Sb, id: unknown): Promise<boolean> => isGone(sb, extra(await sb.from('removed_things').select('author_id').eq('id', String(id)).maybeSingle())?.author_id);
/** …and of a review. */
const criticGone = async (sb: Sb, f: FormData): Promise<boolean> => isGone(sb, extra(await sb.from('reviews').select('client_id').eq('id', s(f, 'review')).maybeSingle())?.client_id);
/** The pages that show records people write. */
const refreshOpen = () => { for (const x of ['/admin', '/feed', '/questions', '/lounge', '/neighbors']) revalidatePath(x, x === '/admin' ? undefined : 'layout'); };

/** The reports that stood on the card, for the database to compare (reports_still, 0112); null: none did, the owner removes what he sees. */
const reportsOf = (f: FormData) => (s(f, 'seen') ? s(f, 'seen').split(',').map(Number) : null);
const REPORTED = 'Somebody else has reported it since you opened this page, and the new report stands above now. Read it, then press the button again.';
const REPORTED_KEPT = 'Somebody else has reported it since you opened this page, and the new report stands above now. Read it, then press the button again: your words are still here.';
/** Nothing was changed: none of the reports is open any more (decided in another window, one way or the other), or there is a new one: it is
 *  read first (the card is drawn again, and what was typed stays). */
const reportsMoved = async (f: FormData, why: string): Promise<S> => {
  const back = s(f, 'back') && safePath(s(f, 'back'), '/admin');
  if (why.includes('decided meanwhile')) { if (back) redirect(`${back}?done=before`); return done('before', 'reports'); }
  if (why.includes('reported again')) { revalidatePath(back || '/admin'); return { error: words(f) ? REPORTED_KEPT : REPORTED }; }
};

/** Remove a record with a reason (database: remove_thing, 0112): hidden from everybody, its open reports are closed, the
 *  writer gets a note with the reason, and the journal its line. Nothing is erased. */
export async function removeThing(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  const { data: id, error } = await sb.rpc('remove_thing', { w: s(f, 'what'), i: s(f, 'id'), why: s(f, 'why') || null, words: words(f), seen: reportsOf(f) });
  if (error) return (await reportsMoved(f, error.message)) ?? { error: thingError(error, f) };
  refreshOpen(); const did = await writerGone(sb, id) ? 'removed-gone' : 'removed';
  // (what a closed account had left waits for this decision; the page of the administrator does the same)
  if (s(f, 'back')) { await dropLeftOver(); redirect(`${safePath(s(f, 'back'), '/admin')}?done=${did}`); }
  return done(did, 'reports');
}
/** It breaks no rule: the reports on it are closed, the people who sent them get a note, the record stays. */
export async function keepThing(_p: S, f: FormData): Promise<S> {
  const sb = await admin(); if (!sb) return OUT; const back = s(f, 'back') && safePath(s(f, 'back'), '/admin');
  const { data: told, error } = await sb.rpc('keep_thing', { w: s(f, 'what'), i: s(f, 'id'), note: words(f), seen: reportsOf(f) });
  if (error) return (await reportsMoved(f, error.message)) ?? notSaved(error, f);
  // (`told`: how many people got a note. None when whoever reported it has closed the account since, or is the administrator)
  if (back) { await dropLeftOver(); revalidatePath('/admin'); redirect(`${back}?done=${told === 0 ? 'kept-none' : 'kept'}`); }
  // (its writer may have deleted it while the card was open, and the people who reported it read just that: then nothing says here that it stays on the site)
  const there = s(f, 'gone') ? null : await goneSince(sb, [{ what: s(f, 'what'), thing_id: s(f, 'id') }]);
  return done(!there || there.lost.size || there.unread.size ? told === 0 ? 'gone-none' : 'gone' : told === 0 ? 'stays-none' : 'stays', 'reports');
}
/** The second look at a removed record: back on the site, or it stays removed; the writer reads the answer. */
async function decideRemoved(f: FormData, back: boolean): Promise<S> {
  const sb = await admin(); if (!sb) return OUT;
  // (`was`: the decision the card showed. Another one stands there now: decided in another window)
  const { data, error } = await sb.rpc('decide_removed', { r: s(f, 'id'), back, words: words(f), seen: s(f, 'was') || null });
  if (error?.message.includes('decided meanwhile')) return done('before', 'again');
  if (error) return { error: thingError(error, f) };
  refreshOpen();
  // ('under': the post or the question it stood under is removed too, so nobody sees it yet)
  return done(back ? data === 'under' ? 'back-under' : 'back' : await writerGone(sb, s(f, 'id')) ? 'stays-removed-gone' : 'stays-removed', 'again');
}
export async function putBack(_p: S, f: FormData): Promise<S> { return decideRemoved(f, true); }
export async function staysRemoved(_p: S, f: FormData): Promise<S> { return decideRemoved(f, false); }
