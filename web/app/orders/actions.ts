'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';
import { ANSWERED_SINCE, ASKED_ALREADY, jobStepError, lengthError, LINE_KINDS, NOT_YOURS, notYours, officeAskError, orderSay, OTHER_ANSWER, photoError, PROBLEM_KINDS, problemKinds, REPORT_ANSWERED, type ProblemKind, type QuoteLine } from '@/lib/orders';
import { parseMoney } from '@/lib/money';
import { safePath } from '@/lib/safe-path';
import { pacificToday } from '@/lib/time';
import { dealError } from '@/lib/text-rules';
import { addressArea, NO_TOWN, withState } from '@/lib/address-area';
import { lengthOk } from '@/lib/visit-length';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { stampText } from '@/lib/notes';
import { chatError, quoteError } from '@/lib/quote-say';
import { getLang, getT } from '@/lib/i18n';
import { failed, firstPress, justNow, LOST, LOST_PRESS, pressedAgain, refused, silent, standing, WENT_FIRST } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { PRO_STOPPED, QUOTE_CLOSED } from '@/lib/stopped';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const str = (f: FormData, k: string, max = 1000) => formText(f.get(k), max);
async function who(next: string) { const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(next)}`); return { me, sb: await supabaseServer() }; }
const nice = (m: string) => (m.includes('pro stopped') ? PRO_STOPPED : orderSay(m));

/** The page a quote button came from (the order or the chat), on this site only. */
const backTo = (f: FormData, conv: string) => safePath(str(f, 'back', 300), `/messages/${conv}`);
const COLLEAGUE_BLOCKED = 'Somebody in your office blocked this client, so the chat cannot open. That person can unblock them in “Who can contact me”.';
/** The pro opens the chat with the client of their own open job: a quote goes out in a chat, and a request from the booking form has none.
 *  `client`: its client does, when no page of theirs is left to write from; it says whom they write to ('pro' or 'office'). */
export async function openJobChat(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'), office = Boolean(str(f, 'office')), client = str(f, 'client'); const { me, sb } = await who(`/orders/${id}`);
  const { data: chat, error } = await sb.rpc('open_job_chat', { b_id: id });
  if (error && !refused(error.code)) return { error: LOST_PRESS };
  if (office && error?.message.includes('you blocked this client')) {
    // the office's chat is closed when anybody of the office blocked the client: whose block it is decides what one can do about it
    const { data: b } = await sb.from('bookings').select('client_id').eq('id', id).maybeSingle();
    const { data: own } = b ? await sb.from('user_blocks').select('blocked_id').eq('user_id', me.id).eq('blocked_id', b.client_id).limit(1) : { data: null };
    if (own && !own.length) return { error: COLLEAGUE_BLOCKED };
  }
  if (error || !chat) return { error: chatError(error?.message ?? '', client ? (client === 'office' ? 'office' : 'pro') : undefined) };
  // the quote form there is for this job; the office's own chat (0106) has none, nor has the client of a job whose pro has no page any more
  revalidatePath(`/orders/${id}`); redirect(office || client ? `/messages/${chat}` : `/messages/${chat}?job=${id}`);
}

/** Pro sends a quote in a chat (or a new version for an existing job). */
export async function sendQuote(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const conv = str(f, 'conv');
  const { me, sb } = await who(`/messages/${conv}`);
  // The send's own key (QuoteForm makes one per "Send quote"): the same send twice makes one quote (Codex Part 6 review 31).
  const submitKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(str(f, 'key')) ? str(f, 'key') : null;
  // The same send again (a page reloaded meanwhile, or another tab that sent this draft first) whose quote is already made:
  // "Quote sent." before any other check, also when another quote was opened in the chat since (Codex Part 6 review 41),
  // and again before the question "new version or another job?" below, for a quote that another tab made with this key
  // while this send was on its way between the two reads (Codex Part 6 review 42).
  // (a read that fails says neither: "try again", and the form keeps this send's key, so the database gives back the quote
  // if it was made after all (Codex Part 6 review 43))
  const alreadySent = async (): Promise<S | null> => {
    if (!submitKey) return null;
    const { data: made, error: readErr } = await sb.from('quotes').select('id, booking_id').eq('conversation_id', conv).eq('pro_id', me.id).eq('submit_key', submitKey).limit(1);
    if (readErr) return { error: 'Could not send. Please try again.' };
    if (!(made ?? []).length) return null;
    revalidatePath(`/messages/${conv}`); if (made![0].booking_id) revalidatePath(`/orders/${made![0].booking_id}`);
    return { ok: 'Quote sent.' };
  };
  const sentBefore = await alreadySent();
  if (sentBefore) return sentBefore;
  const kinds = f.getAll('kind').map(String), labels = f.getAll('label').map(String), amounts = f.getAll('amount').map(String);
  // Amounts are read like money ("12.50" and "12,50" are $12.50); nothing with a price is dropped without a word.
  const rows = kinds.map((k, i) => ({ kind: (k in LINE_KINDS ? k : 'other') as QuoteLine['kind'], label: (labels[i] ?? '').trim().slice(0, 80), amount: parseMoney(amounts[i] ?? '') }));
  if (rows.some((l) => Number.isNaN(l.amount) || l.amount > 500000)) return { error: 'Check the amounts: type them like 12.50.' };
  if (rows.some((l) => !l.label && l.amount > 0)) return { error: 'A line has a price but no description. Describe it or remove it.' };
  const lines = rows.filter((l) => l.label); // only rows with neither a description nor a price are left out
  // words without any price are not a quote yet: a forgotten amount went out as "$0.00", and the client could accept it (M1)
  if (!lines.some((l) => l.kind !== 'discount' && l.amount > 0)) return { error: 'Add at least one line with a price.' };
  const title = str(f, 'title', 120);
  if (title.length < 3) return { error: 'Name the job in a few words.' };
  const until = str(f, 'valid_until');
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null;
  if (validUntil && validUntil < pacificToday()) return { error: 'The “valid until” date has passed. Pick today or a later day.' };
  const booking = str(f, 'booking') || null;
  const service = str(f, 'service') || null;
  // Without a license that covers this trade (own or the current company's, as the database checks a new job) and without
  // a service, the pro says whether the job needs a city building permit (B&P 7048).
  const pa = str(f, 'permit'); const permit = pa === 'yes' ? true : pa === 'no' ? false : null;
  if (!booking && !service && !['yes', 'no', 'unsure'].includes(pa)) {
    const { data: works, error: silent } = await sb.rpc('pro_works_licensed', { p: me.id }); if (silent) return (await alreadySent()) ?? { error: 'Could not send. Please try again.' };
    if (!works) return { error: 'Answer the question: does this job need a city building permit?' };
  }
  // A quote for a new job while another new-job quote is open: the pro says whether it replaces that one or is another job.
  // The quote this same send already made (from a page reloaded meanwhile, or a second tab) is not that other quote: the
  // database gives it back.
  const rep = str(f, 'replace');
  if (!booking && !rep) {
    let others = sb.from('quotes').select('id').eq('conversation_id', conv).eq('status', 'sent').is('booking_id', null);
    if (submitKey) others = others.or(`submit_key.is.null,submit_key.neq.${submitKey}`);
    const { data: open, error: openErr } = await others.limit(1);
    // (a read that fails is not "no other open quote": a quote never goes out as another job without the pro choosing,
    // Codex Part 6 review 43)
    if (openErr) return (await alreadySent()) ?? { error: 'Could not send. Please try again.' };
    if ((open ?? []).length) return (await alreadySent()) ?? { error: 'Choose whether this is a new version of the open quote or another job.' };
  }
  const { error } = await sb.rpc('send_quote', { conv, title, lines, includes: str(f, 'includes') || null, notes: str(f, 'notes') || null,
    valid_until: validUntil, service, booking, dur: str(f, 'duration', 60) || null, hrs: Number(str(f, 'hrs', 4)) || null,
    // No open quote was seen: another job. A quote sent meanwhile from another tab stays open too (never replaced unasked).
    replace_id: !booking && /^[0-9a-f-]{36}$/i.test(rep) ? rep : null, separate: !booking && (rep === 'separate' || !rep), permit, submit_key: submitKey });
  if (error) return refused(error.code) ? { error: quoteError(error.message) } : (await alreadySent()) ?? { error: LOST };
  revalidatePath(`/messages/${conv}`); if (booking) revalidatePath(`/orders/${booking}`);
  return { ok: 'Quote sent.' };
}

/** A button of a quote's card (components/QuoteCard.tsx): its answer stands under it, and without a signal the page stays (components/Press.tsx).
 *  `to`: where the button brings the quote. Found there already, the press before this one did the work and only its answer was lost, so it is
 *  no error. Gives back the quote's job. Without an answer of the database the page is left as it is: its own questions would get none either. */
async function quoteStep(f: FormData, fn: 'accept_quote' | 'decline_quote' | 'withdraw_quote', to: string, args: { reason?: string | null } = {}): Promise<{ error?: string; job?: string }> {
  if (!isLive()) return { error: DEMO };
  if (!(await getMe())) return { error: SIGNED_OUT };
  const conv = str(f, 'conv'), q_id = str(f, 'id'), sb = await supabaseServer();
  const { data, error } = await sb.rpc(fn, { q_id, ...args });
  const { data: now, error: silent } = error?.message.includes('no longer open') ? await sb.from('quotes').select('status, booking_id, closed_why').eq('id', q_id).maybeSingle() : { data: null, error: null };
  if ([error, silent].some((e) => e && !refused(e.code))) return { error: LOST_PRESS };
  revalidatePath(`/messages/${conv}`); revalidatePath(backTo(f, conv).split('?')[0]);
  // (a stopped page, or a pro who joins or leaves a company, closes the quotes for new jobs at once: whoever accepts one from an older page hears the reason)
  if (error && now?.status !== to) return { error: (fn === 'accept_quote' && now?.status === 'closed' && !now.booking_id && QUOTE_CLOSED[now.closed_why ?? 'stopped']) || nice(error.message) };
  return { job: fn === 'accept_quote' ? data ?? now?.booking_id : undefined };
}
/** The agreed price of a job, or a new job: its order opens. */
export async function acceptQuote(_p: S, f: FormData): Promise<S> {
  const { error, job } = await quoteStep(f, 'accept_quote', 'accepted'); if (error) return { error };
  revalidatePath('/orders'); revalidatePath('/account');
  redirect(job ? `/orders/${job}` : `/orders`);
}
export async function declineQuote(_p: S, f: FormData): Promise<S> {
  const r = str(f, 'reason'), { error } = await quoteStep(f, 'decline_quote', 'declined', { reason: ['price', 'timing', 'found', 'other'].includes(r) ? r : null });
  return error ? { error } : undefined;
}
export async function withdrawQuote(_p: S, f: FormData): Promise<S> {
  const { error } = await quoteStep(f, 'withdraw_quote', 'withdrawn'); return error ? { error } : undefined;
}
/** The client asks for a new quote (the old one expired, was withdrawn, or the client declined it): one message in the chat. */
export async function askNewQuote(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const sb = await supabaseServer(), no = (e: { code?: string } | null): S => ({ error: e && !refused(e.code) ? LOST_PRESS : 'Could not send. Please try again.' });
  const { data: q, error: silent } = await sb.from('quotes').select('title, client_id, conversation_id').eq('id', str(f, 'id')).maybeSingle();
  if (silent || !q || q.client_id !== me.id) return no(silent);
  const body = str(f, 'why') === 'declined' ? `Could you send me a new version of the quote for “${q.title}”?`
    : str(f, 'why') === 'expired' ? `Could you send me a new quote for “${q.title}”? The one I have has expired.`
    : `Could you send me a new quote for “${q.title}”?`;
  // The same words do not go out twice while the pro has not answered them: with a message, or with a quote (M20). After three
  // days without a word the client may ask again.
  let { data: asked, error: none } = await sb.from('messages').select('created_at').eq('conversation_id', q.conversation_id).eq('sender_id', me.id).eq('body', body)
    .gt('created_at', new Date(Date.now() - 3 * 864e5).toISOString()).order('id', { ascending: false }).limit(1).maybeSingle();
  if (none) return no(none);
  const chat = `/messages/${q.conversation_id}`, back = backTo(f, q.conversation_id).split('?')[0];
  if (asked) {
    const [{ data: words, error: e1 }, { data: quotes, error: e2 }] = await Promise.all([
      sb.from('messages').select('id').eq('conversation_id', q.conversation_id).neq('sender_id', me.id).eq('auto', false).gt('created_at', asked.created_at).limit(1),
      sb.from('quotes').select('id').eq('conversation_id', q.conversation_id).gt('created_at', asked.created_at).limit(1)]);
    if (e1 || e2) return no(e1 ?? e2);
    // minutes ago: the same press again, whose answer was lost on the way
    if (!words?.length && !quotes?.length && Date.now() - Date.parse(asked.created_at) > 10 * 60e3) { revalidatePath(back); return { error: ASKED_ALREADY }; }
    if (words?.length || quotes?.length) asked = null;
  }
  const { error } = asked ? { error: null } : await sb.from('messages').insert({ conversation_id: q.conversation_id, sender_id: me.id, body });
  if (error) return refused(error.code) ? { error: blockedSay(error.message) ?? 'Could not send. Please try again.' } : no(error);
  // in the chat the words stand there now, and the card says that they were sent; from the order the chat opens
  revalidatePath(chat); if (back !== chat) redirect(chat);
}

export async function pickTime(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id');
  const { sb } = await who(`/orders/${id}`);
  const t = str(f, 't');
  if (!t) return { error: 'Please pick a time.' };
  const address = withState(str(f, 'address', 200));
  if (address.length < 5) return { error: 'Please enter the job address.' };
  if (!(await addressArea(sb, address))) return { error: NO_TOWN };
  const { error } = await sb.rpc('set_booking_time', { b_id: id, starts: t, addr: address }); if (silent(error)) return { error: LOST };
  // The same time once more is no error, and an address corrected before the second press counts until the visit is confirmed (0109). What the
  // first press set stands on the page then.
  const stands = error?.message.includes('address set') ? 'The pro has confirmed the visit for the address you sent first. If it was wrong, write to the pro in the chat.'
    : error?.message.includes('time already set') ? 'This visit already has a time: it stands on the page now. To change it, press “Move the visit to another time”.' : null;
  if (stands) { revalidatePath(`/orders/${id}`); return { error: stands }; }
  if (error) { revalidatePath(`/orders/${id}`); return { // (the times are read again: one that is taken by now leaves the list)
     error: error.message.includes('license needed') ? 'This pro has no valid CSLB license for this job now ($1,000 or more, or a permit), so the visit cannot be scheduled. Write to the pro, or cancel the job.' : nice(error.message) }; }
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account');
  return { ok: 'Time sent to the pro.' };
}

const MOVED_ON = 'This visit has changed since you opened the page. Look at it as it is now, then decide again.';
export async function orderStatus(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id');
  const { sb } = await who(`/orders/${id}`);
  // The confirm is for the time the pro saw on the page: if the client moved the visit meanwhile, the database refuses it.
  const seen = str(f, 'seen');
  const status = str(f, 'status');
  // A pro declining a request can add a few words for the client: the database closes the request and puts the words
  // in the job's chat in one step, once (a second tap sends nothing), or changes nothing and says why.
  const reply = status === 'cancelled' ? str(f, 'reply', 1000) : '';
  // The state of the visit the page showed: a "no" from an old page never cancels what has gone on meanwhile (0109).
  const was = str(f, 'seen_status', 20) || null;
  if (status === 'cancelled' && !was) return { error: MOVED_ON }; // a page of an older version of the site does not say what it showed
  // the technician the page showed goes along: an out-of-date page changes nothing about somebody else's visit
  const shown = /^[0-9a-f-]{36}$/i.test(str(f, 'seen_pro', 40)) ? { seen_pro: str(f, 'seen_pro', 40) } : {};
  const { data: chat, error } = reply
    ? await sb.rpc('decline_with_note', { b_id: id, seen: seen || null, note: reply, seen_status: was, ...shown })
    : await sb.rpc('set_booking_status', { b_id: id, new_status: status, seen_start: seen || null, seen_status: was, ...shown });
  if (silent(error)) return { error: reply ? LOST : LOST_PRESS };
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account');
  if (reply && typeof chat === 'string') revalidatePath(`/messages/${chat}`);
  if (error && /not accepting messages/i.test(error.message)) return { error: 'The client does not take messages from you now, so your words cannot be sent. Clear the box and press the button again.' };
  if (error && status === 'cancelled' && /(step|time|technician) changed/i.test(error.message)) return { error: MOVED_ON };
  // The pro sees why the job did not move (no valid license for it now, or the job is already closed).
  return error ? { error: jobStepError(error.message) } : { ok: 'ok' };
}

/** A company's technician tells the office they can't make it to a visit (the office decides; 0088). The reason goes
 *  only to the office. */
export async function cantMakeIt(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const { error } = await sb.rpc('cant_make_it', { b_id: id, note: str(f, 'note', 500), seen_start: str(f, 'seen', 40) || null, seen_status: str(f, 'seen_status', 20) || null }); if (silent(error)) return { error: LOST };
  revalidatePath(`/orders/${id}`); revalidatePath('/pro'); revalidatePath('/business'); revalidatePath('/business/board');
  return error ? { error: officeAskError(error.message) } : { ok: f.get('told') ? 'Sent to the office. The client knows that you are not on the way any more. The visit stays yours until the office decides.' : 'Sent to the office. The visit stays yours until the office decides.' };
}

/** The client of a company visit asks the office for another technician (0088). The reason goes only to the office. */
export async function askOtherTech(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  // the technician the page showed: once the office has given the visit to someone else, an old page asks nothing
  const shown = str(f, 'seen_pro', 40);
  const { error } = await sb.rpc('ask_other_tech', { b_id: id, note: str(f, 'note', 500), seen_pro: /^[0-9a-f-]{36}$/i.test(shown) ? shown : null }); if (silent(error)) return { error: LOST };
  revalidatePath(`/orders/${id}`); revalidatePath('/business'); revalidatePath('/business/board');
  return error ? { error: officeAskError(error.message) } : { ok: 'Sent to the office. You get a notification when it answers.' };
}

/** The office settles a technician's or a client's ask without changing the visit (it keeps the technician; 0088). */
export async function closeOfficeRequest(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'req'); const back = safePath(str(f, 'back', 300), '/business');
  const { sb } = await who(back);
  const { data: closed, error } = await sb.rpc('close_office_request', { req: id }); if (silent(error)) return { error: LOST_PRESS };
  revalidatePath(back); revalidatePath('/business'); revalidatePath('/business/board');
  // (settled before: by a colleague, or by the technician who set off after all; nobody is told anything by this press)
  return error ? { error: 'Could not save. Reload the page and try again.' } : closed === false && !pressedAgain(f) ? { error: 'This was settled already, so nothing was sent now. The page shows how the visit stands.' }
    : { ok: 'Done: the technician stays on the visit, and the one who asked is told.' };
}

/** The client moves a visit to another free time; the pro confirms again. It is the visit the page showed: one that was confirmed, moved or given
 *  to somebody else meanwhile is looked at first (0109). */
export async function reschedule(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const t = str(f, 't'); if (!t) return { error: 'Please pick a time.' };
  const shown = str(f, 'seen_pro', 40);
  const { error } = await sb.rpc('reschedule_booking', { b_id: id, starts: t, seen_start: str(f, 'seen', 40) || null, seen_pro: /^[0-9a-f-]{36}$/i.test(shown) ? shown : null, seen_status: str(f, 'seen_status', 20) || null });
  if (silent(error)) return { error: LOST };
  if (error && /(step|time|technician) changed/i.test(error.message)) { revalidatePath(`/orders/${id}`); return { error: MOVED_ON }; }
  if (error) { revalidatePath(`/orders/${id}`); return {
     error: error.message.includes('license needed') ? 'This pro has no valid CSLB license for this job now ($1,000 or more, or a permit), so the visit cannot be scheduled. Write to the pro, or cancel the job.' : nice(error.message) }; }
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account');
  return { ok: 'New time sent to the pro.' };
}
/** The pro or the office says how long the visit takes: the calendar keeps all of it (0104). */
export async function setVisitHours(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`); const hrs = Number(str(f, 'hrs', 4));
  if (!lengthOk(hrs)) return { error: 'Choose how long the visit takes.' };
  const { data: got, error } = await sb.rpc('set_visit_hours', { b_id: id, hrs }); const office = Boolean(str(f, 'office'));
  const at = async (text: string, stamp: string) => (await getT())(text, { time: stampText(stamp, await getLang()) });
  if (silent(error)) return { error: LOST };
  if (error) { const why = lengthError(error.message, office); return { error: why.at ? await at(why.text, why.at) : why.text }; }
  revalidatePath(`/orders/${id}`); revalidatePath('/pro'); revalidatePath('/business'); revalidatePath('/business/board'); revalidatePath('/account/calendar');
  // saved, and a time taken in the pro's own calendar stands inside it: it may be this very visit, so it is only said (0109)
  const busy = String(got ?? '').match(/^busy (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/)?.[1];
  if (busy) return { ok: await at(office ? 'Saved. The technician’s own calendar is taken from {time}: check that both fit.' : 'Saved. Your own calendar is taken from {time}: check that both fit.', busy) };
  // (pressed twice: the second changes nothing, and what the first said stays true)
  return got === 'same' && _p?.ok ? _p : { ok: 'Saved. The calendar keeps this time.' };
}
/** The pro states the warranty on the work. */
export async function setWarranty(_p: unknown, f: FormData): Promise<{ error?: string; ok?: string }> {
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const { error } = await sb.rpc('set_warranty', { b_id: id, days: Math.max(0, Math.min(3650, Math.round(Number(str(f, 'days')) || 0))) });
  if (error) return { error: /only be extended/.test(error.message) ? 'The client confirmed the job: the warranty can now only be made longer.' : notYours(error) ?? failed(error, 'Could not save. Check the connection and try again.') };
  revalidatePath(`/orders/${id}`); revalidatePath('/my-home');
  return { ok: 'Saved.' };
}

export async function confirmDone(_p: S, f: FormData): Promise<S> {
  const id = str(f, 'id');
  const { sb } = await who(`/orders/${id}`);
  // A confirmation that did not go through says so (it used to refresh the page without a word: Codex Part 9 review).
  const { error } = await sb.rpc('confirm_done', { b_id: id });
  if (error) return { error: /not marked it done/i.test(error.message) ? 'This job has changed since the page was opened. Reload the page to see where it stands now.' : failed(error, 'The job was not confirmed. Check the connection and try again.', false) };
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account'); revalidatePath('/my-home');
  return { ok: 'ok' };
}

export async function reportProblem(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id');
  const { me, sb } = await who(`/orders/${id}`);
  const kind = str(f, 'kind'); const body = str(f, 'body', 2000);
  // each side has its own list: "Pro did not come" is the client's, "Not paid" the pro's (0102)
  const { data: b, error: unread } = await sb.from('bookings').select('client_id').eq('id', id).maybeSingle(); if (unread) return { error: 'Could not send. Please try again.' };
  if (!(problemKinds(b?.client_id === me.id ? 'client' : 'pro') as string[]).includes(kind)) return { error: 'Choose what happened.' };
  if (body.length < 5) return { error: 'Describe what happened in a few words.' };
  // An open report with these very words is this one: pressed twice, sent from a page of before, or from the words this browser had kept.
  const { data: there, error: silence } = await sb.from('problems').select('id').eq('booking_id', id).eq('reporter_id', me.id).eq('kind', kind).eq('body', body).eq('status', 'open').limit(1);
  const { error } = silence || there?.length ? { error: silence } : await sb.from('problems').insert({ booking_id: id, reporter_id: me.id, kind, body });
  if (error) return { error: silent(error) ? LOST : nice(error.message) };
  revalidatePath(`/orders/${id}`);
  return { ok: 'Sent. The NovaFides team will look at it and reply here.' };
}

/** The other side answers a report (/rules: 48 hours); until the team has closed it the answer can be written again (0102). */
export async function answerProblem(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'), report = str(f, 'problem', 40); const { me, sb } = await who(`/orders/${id}`);
  const words = str(f, 'answer', 2000);
  if (words.length < 5) return { error: 'Write your answer in a few words.' };
  // `seen`: when the answer on the page was sent ('' = none yet). The technician and the office answer the same report: nobody writes
  // over the other's words unread (0109).
  const { error } = await sb.rpc('answer_problem', { p_id: report, words, seen: f.has('seen') ? str(f, 'seen', 40) : null });
  const no = !error ? undefined : silent(error) ? LOST : /report closed/i.test(error.message) ? 'The NovaFides team has already answered this report. Its answer stands here now.'
    // (it can be one's own: the first press went through, and its answer was lost)
    : /answer changed/i.test(error.message) ? await standing(sb.from('problems').select('answer, at:answered_at').eq('id', report).eq('answered_by', me.id).maybeSingle(), (r) => r.answer === words, f, OTHER_ANSWER)
    : notYours(error) ?? 'Could not save. Check the connection and try again.';
  if (no === LOST) return { error: LOST };
  revalidatePath(`/orders/${id}`);
  return no ? { error: no } : { ok: 'Sent. The other side and the NovaFides team see your answer.' };
}

/** The team's answer goes to both sides, so it always has words (0102). */
export async function resolveProblem(_p: S, f: FormData): Promise<S> {
  const { me, sb } = await who('/admin');
  if (me.role !== 'admin') return { error: 'Something went wrong. Please try again.' };
  const words = str(f, 'resolution'), id = str(f, 'id'), COLS = 'kind, resolution, booking:bookings(client_name, pro_name, company_name)';
  if (words.length < 5) return { error: 'Write your answer in a few words.' };
  // Only a report that is still open: the answer another admin has sent meanwhile stays. `seen`: when the other side had answered, as the
  // page showed it ('' = not yet): an answer that came meanwhile is read before the report is closed.
  const seen = f.get('seen'); const q = sb.from('problems').update({ status: 'resolved', resolution: words }).eq('id', id).eq('status', 'open');
  const { data: p, error } = await (typeof seen !== 'string' ? q : seen ? q.eq('answered_at', seen) : q.is('answered_at', null))
    .select(COLS).maybeSingle();
  if (silent(error)) return { error: LOST };
  // Pressed once more because no answer came: the first press may have closed the report, with these words or with the ones it sent.
  const { data: now, error: unread } = !error && !p && pressedAgain(f) ? await sb.from('problems').select(COLS).eq('id', id).eq('status', 'resolved').maybeSingle() : { data: null, error: null };
  if (unread) return { error: LOST };
  const first = now && [words, str(firstPress(f) ?? new FormData(), 'resolution')].includes(now.resolution) ? now : null, did = p ?? first;
  // The journal of the team: which report, between whom, and the answer both sides read (T47). The first press wrote no line when the database's answer was lost.
  if (did) {
    const b = (Array.isArray(did.booking) ? did.booking[0] : did.booking) as { client_name?: string | null; pro_name?: string | null; company_name?: string | null } | null;
    const line = { action: 'Problem answered', target: [PROBLEM_KINDS[did.kind as ProblemKind] ?? did.kind, b?.client_name, b?.pro_name ?? b?.company_name].filter(Boolean).join(' · ').slice(0, 200), note: String(did.resolution).slice(0, 500) };
    const there = first ? await sb.from('admin_log').select('id').match(line).gte('created_at', justNow(f)).limit(1) : null;
    if (!there || (!there.error && !there.data.length)) await sb.from('admin_log').insert(line);
  }
  if (first && first.resolution !== words) return { error: WENT_FIRST }; // (the card stays with its words: drawn anew it would be gone, and this with it)
  revalidatePath('/admin');
  if (did) return { ok: 'ok' };
  // Nothing was closed by this press: another admin was quicker, or the other side has answered at this very moment, and that is read first.
  const { data: still, error: nobody } = error ? { data: null, error } : await sb.from('problems').select('status').eq('id', id).maybeSingle();
  return { error: nobody ? 'Could not save. Check the connection and try again.' : still?.status === 'open' ? ANSWERED_SINCE : REPORT_ANSWERED };
}

/** Pages that show the photos of a pro's jobs: read again after a yes, a no, or when the pro hides them. */
async function freshPhotoPages(sb: Awaited<ReturnType<typeof supabaseServer>>, id: string) {
  revalidatePath(`/orders/${id}`); revalidatePath('/account');
  const { data: b } = await sb.from('bookings').select('pro:pros!bookings_pro_id_fkey(slug)').eq('id', id).maybeSingle();
  const pro = (Array.isArray(b?.pro) ? b?.pro[0] : b?.pro) as { slug?: string | null } | null | undefined;
  if (pro?.slug) { revalidatePath(`/pro/${pro.slug}`); revalidatePath(`/pro/${pro.slug}/jobs`); revalidatePath(`/${pro.slug}`); }
}
/** Photos of a client's home (0103): the pro asks, the client answers on this page, and only then they are on the pro's page. */
export async function askJobPhotos(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'booking', 40); const { sb } = await who(`/orders/${id}`);
  const { error } = await sb.rpc('ask_job_photos', { b_id: id }); if (silent(error)) return { error: LOST_PRESS };
  revalidatePath(`/orders/${id}`);
  return error && !(pressedAgain(f) && error.message.includes('asked already')) ? { error: photoError(error.message) } : { ok: 'ok' };
}
/** The client's yes or no; it can be changed at any time. */
export async function answerJobPhotos(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'booking', 40); const { sb } = await who(`/orders/${id}`);
  // a yes is a yes to the photos that stood on the client's page, not to one the pro added, or put in the place of another, meanwhile (0109)
  const seen = f.getAll('seen').map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 1000);
  const files = f.getAll('file').map(String).slice(0, 1000); // (every photo of the page: "Let them show all of them" cannot mean the first hundred)
  const { error } = await sb.rpc('answer_job_photos', { b_id: id, ok: str(f, 'ok') === '1' ? true : str(f, 'ok') === '0' ? false : null, seen, files }); if (silent(error)) return { error: LOST_PRESS };
  await freshPhotoPages(sb, id);
  return error ? { error: photoError(error.message) } : { ok: 'ok' };
}
/** The pro takes the photos the client agreed to off their page, or puts them back (the database lets only agreed ones through). */
export async function showJobPhotos(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'booking', 40); const { me, sb } = await who(`/orders/${id}`);
  const { data: hit, error } = await sb.from('pro_photos').update({ public: str(f, 'on') === '1' }).eq('pro_id', me.id).eq('booking_id', id).in('kind', ['before', 'after']).select('id'); if (silent(error)) return { error: LOST_PRESS };
  await freshPhotoPages(sb, id);
  return error ? { error: notYours(error) ?? 'Could not save. Check the connection and try again.' } : hit?.length ? { ok: 'ok' } : { error: NOT_YOURS };
}

/** One update of the client's review after the problem with the job was solved. */
/** A star rating 1..5 from a form field, or null when the field was left as "Not rated". */
const rating = (f: FormData, k: string) => { const v = Number(str(f, k)); return str(f, k) && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null; };
const SKILL_KEYS = ['punctuality', 'workmanship', 'cleanliness', 'communication', 'pricing'] as const;
/** Is the review that stands there the one this form sends? */
const sameReview = (r: Record<string, unknown>, f: FormData, stars: number) => r.overall === stars && SKILL_KEYS.every((k) => (r[k] ?? null) === rating(f, k)) && (r.body ?? '') === str(f, 'body', 2000);
/** What the client reads when the database refuses a review (never the database's own words). */
function reviewError(e: { code?: string; message: string }) {
  if (e.code === '23505') return 'You already reviewed this job. Refresh the page to see your review.';
  if (e.message.includes('confirm the job first')) return 'Confirm the job is complete first, then rate it.';
  if (e.message.includes('own review')) return 'You work at this company now, so you cannot rate its work.';
  if (e.message.includes('not finished')) return 'You can rate the job once the pro marks it done.';
  if (e.message.includes('choose a star rating') || e.code === '23514') return 'Choose a star rating: 1 to 5 stars.';
  if (e.code === '42501' || e.message.includes('row-level security') || e.message.includes('not your job')) return 'You cannot review this job.';
  return 'Could not save. Try again.';
}

/**
 * The client's review of a finished job they confirmed. The overall stars are needed; the five skills, the office, the
 * words and "would you hire again" are optional. The database fills in the author's name, the pro, the company, the
 * job and the day it goes public (when the pro rates the client too, or in 14 days).
 */
export async function submitReview(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'You cannot review this job.' };
  const { me, sb } = await who(`/orders/${id}`);
  const stars = rating(f, 'overall');
  if (!stars) return { error: 'Choose a star rating: 1 to 5 stars.' };
  // The review and "Would you hire again" (only when the client answered it, only NovaFides sees it) are saved in one step (0109).
  const again = str(f, 'again'), hire = again === '1' ? true : again === '0' ? false : null, { error } = await sb.rpc('post_review', { b_id: id, stars, words: str(f, 'body', 2000) || null, hire,
    s1: rating(f, 'punctuality'), s2: rating(f, 'workmanship'), s3: rating(f, 'cleanliness'), s4: rating(f, 'communication'), s5: rating(f, 'pricing'), office: rating(f, 'office') });
  if (silent(error)) return { error: LOST };
  // Refused (a job not confirmed, another review of it): the form stays as typed and says why. Where the first press has done it, its review stands on the page.
  const there = async () => {
    const [r, h] = await Promise.all([sb.from('reviews').select('overall, punctuality, workmanship, cleanliness, communication, pricing, office_score, body, at:created_at').eq('booking_id', id).eq('client_id', me.id).maybeSingle(), sb.rpc('my_hire_answers').eq('booking_id', id).maybeSingle()]);
    return { data: r.data && { ...r.data, hire: (h.data as { hire?: boolean } | null)?.hire ?? null }, error: r.error ?? h.error };
  };
  const no = error?.code === '23505' ? await standing(there(), (r) => sameReview(r, f, stars) && (r.office_score ?? null) === rating(f, 'office') && r.hire === hire, f, reviewError(error)) : error ? reviewError(error) : undefined;
  if (no && no !== WENT_FIRST) return { error: no };
  revalidatePath(`/orders/${id}`); revalidatePath('/account');
  return no ? { error: no } : undefined;
}

/** Once, after a problem was solved: new stars, skills and words (the words can be removed). */
export async function updateReview(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const stars = rating(f, 'overall');
  if (!stars) return { error: 'Choose a star rating: 1 to 5 stars.' };
  const { error } = await sb.rpc('update_review_after_fix', {
    b_id: id, stars, words: str(f, 'body', 2000),
    s1: rating(f, 'punctuality'), s2: rating(f, 'workmanship'), s3: rating(f, 'cleanliness'), s4: rating(f, 'communication'), s5: rating(f, 'pricing'),
  });
  if (silent(error)) return { error: LOST };
  const no = error?.message.includes('already') ? await standing(sb.from('reviews').select('overall, punctuality, workmanship, cleanliness, communication, pricing, body, at:changed_at').eq('booking_id', id).maybeSingle(),
    (r) => sameReview(r, f, stars), f, 'The review was already updated once.') : error ? (error.message.includes('solved') ? 'This is possible after the problem is marked as solved.' : error.message.includes('review hidden') ? 'A moderator hid this review, so it cannot be changed now.'
      : error.message.includes('own review') ? 'You work at this company now, so you cannot rate its work.' : 'Could not save. Try again.') : undefined;
  if (no && no !== WENT_FIRST) return { error: no };
  revalidatePath(`/orders/${id}`); revalidatePath('/account/reviews');
  return no ? { error: no } : { ok: 'Your review is updated.' };
}
