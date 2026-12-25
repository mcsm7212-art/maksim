'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';
import { ASKED_ALREADY, jobStepError, lengthError, LINE_KINDS, officeAskError, orderSay, photoError, PROBLEM_KINDS, problemKinds, type ProblemKind, type QuoteLine } from '@/lib/orders';
import { parseMoney } from '@/lib/money';
import { safePath } from '@/lib/safe-path';
import { pacificToday } from '@/lib/time';
import { dealError } from '@/lib/text-rules';
import { addressArea, NO_TOWN, withState } from '@/lib/address-area';
import { lengthOk } from '@/lib/visit-length';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { stampText } from '@/lib/notes';
import { getLang, getT } from '@/lib/i18n';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const str = (f: FormData, k: string, max = 1000) => String(f.get(k) ?? '').trim().slice(0, max);
async function who(next: string) { const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(next)}`); return { me, sb: await supabaseServer() }; }
const nice = orderSay;

/** Why the database refused a quote, in words for the pro. */
function quoteError(m: string): string {
  const no = dealError(m) ?? blockedSay(m); if (no) return no;
  if (m.includes('not your client chat')) return 'This is a chat between two pros. A quote goes to a client, in the chat with that client.';
  if (m.includes('total below zero')) return 'The discount is bigger than the total.';
  if (m.includes('total is zero')) return 'This quote comes to $0. Write what the job costs.';
  if (/account closed/i.test(m)) return 'This client closed the account, so nobody can accept a quote.';
  if (m.includes('needs a permit')) return 'This job needs a permit, so it needs a CSLB license. Without one you can only quote jobs under $1,000 with no permit. Add your license in “Edit profile”.';
  if (m.includes('license needed')) return 'Without a CSLB license you can only quote jobs under $1,000 in total (labor and materials). Lower the total or add your license in “Edit profile”.';
  if (m.includes('valid until is in the past')) return 'The “valid until” date has passed. Pick today or a later day.';
  if (m.includes('english only: duration')) return 'Write how long the job takes in English, please.';
  if (/pick how long/i.test(m)) return 'Choose how long the visit takes.';
  if (m.includes('quote to replace is no longer open')) return 'The quote you chose to replace is no longer open: the client may have just answered it. Reload the chat and choose again.';
  if (m.includes('bad quote line')) return 'Check the lines: each needs a description and an amount like 12.50.';
  if (m.includes('not your job')) return 'This job is no longer open for you: it was finished, cancelled or given to another technician. Reload the chat to see it as it is now.';
  return nice(m);
}
/** The page a quote button came from (the order or the chat), on this site only. */
const backTo = (f: FormData, conv: string) => safePath(str(f, 'back', 300), `/messages/${conv}`);
/** Why the chat with the client of a job did not open (open_job_chat, 0091), in words for the pro. */
function chatError(m: string): string {
  if (m.includes('not accepting messages')) return 'This person is not accepting messages right now.';
  if (m.includes('you blocked this client')) return 'You blocked this client, so the chat cannot open. Unblock them in “Who can contact me” first.';
  if (m.includes('page not approved')) return 'Your page is hidden from clients: it was not approved. Our message about it is in Notifications.';
  return jobStepError(m);
}

/** The pro opens the chat with the client of their own open job: a quote goes out in a chat, and a request from the booking form has none. */
/** "Start work" without an accepted quote: the sum the two agreed on in person goes to the client as a quote for this job, in the
 *  job's chat. Both have it in writing, and the client's one tap makes it the agreed price. `key`: the same send twice is one quote. */
export async function sendAgreedSum(id: string, sum: string, key: string): Promise<{ error?: string; sum?: number }> {
  if (!isLive()) return { error: DEMO };
  if (![id, key].every((x) => /^[0-9a-f-]{36}$/i.test(String(x)))) return { error: 'Could not send. Please try again.' };
  const total = parseMoney(String(sum ?? '').trim().slice(0, 14)); if (!(total > 0) || total > 500000) return { error: 'Check the amounts: type them like 12.50.' };
  const { sb } = await who(`/orders/${id}`);
  const { data: b } = await sb.from('bookings').select(JOB_NAME_COLS).eq('id', id).maybeSingle(); if (!b) return { error: 'Could not send. Please try again.' };
  const { data: chat, error: noChat } = await sb.rpc('open_job_chat', { b_id: id }); if (noChat || !chat) return { error: chatError(noChat?.message ?? '') };
  const title = jobName(b as any, 'en', 'Job by agreement').slice(0, 80); // the pro's words or the catalog's, in English as every quote
  const { error } = await sb.rpc('send_quote', { conv: chat, title, lines: [{ kind: 'labor', label: title, amount: total }], includes: null, notes: null, valid_until: null, service: null, booking: id,
    dur: null, hrs: null, replace_id: null, separate: false, permit: null, submit_key: key });
  if (error) return { error: quoteError(error.message) };
  revalidatePath(`/orders/${id}`); revalidatePath(`/messages/${chat}`);
  return { sum: total };
}
export async function openJobChat(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const { data: chat, error } = await sb.rpc('open_job_chat', { b_id: id });
  if (error || !chat) return { error: chatError(error?.message ?? '') };
  // the quote form there is for this job; the office's own chat (0106) has none
  revalidatePath(`/orders/${id}`); redirect(str(f, 'office') ? `/messages/${chat}` : `/messages/${chat}?job=${id}`);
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
  if (!booking && !service && !['yes', 'no', 'unsure'].includes(pa) && !(await sb.rpc('pro_works_licensed', { p: me.id })).data) {
    return { error: 'Answer the question: does this job need a city building permit?' };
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
  if (error) return { error: quoteError(error.message) };
  revalidatePath(`/messages/${conv}`); if (booking) revalidatePath(`/orders/${booking}`);
  return { ok: 'Quote sent.' };
}

export async function acceptQuote(f: FormData) {
  const conv = str(f, 'conv'); const back = backTo(f, conv);
  const { sb } = await who(back);
  const { data, error } = await sb.rpc('accept_quote', { q_id: str(f, 'id') });
  if (error) redirect(`${back.split('?')[0]}?q=${encodeURIComponent(nice(error.message))}`);
  revalidatePath('/orders'); revalidatePath('/account'); revalidatePath(`/messages/${conv}`);
  redirect(`/orders/${data}`);
}
export async function declineQuote(f: FormData) {
  const conv = str(f, 'conv'); const back = backTo(f, conv);
  const { sb } = await who(back);
  const r = str(f, 'reason');
  const { error } = await sb.rpc('decline_quote', { q_id: str(f, 'id'), reason: ['price', 'timing', 'found', 'other'].includes(r) ? r : null });
  revalidatePath(`/messages/${conv}`); revalidatePath(back.split('?')[0]);
  if (error) redirect(`${back.split('?')[0]}?q=${encodeURIComponent(nice(error.message))}`);
}
export async function withdrawQuote(f: FormData) {
  const conv = str(f, 'conv'); const back = backTo(f, conv);
  const { sb } = await who(back);
  const { error } = await sb.rpc('withdraw_quote', { q_id: str(f, 'id') });
  revalidatePath(`/messages/${conv}`); revalidatePath(back.split('?')[0]);
  if (error) redirect(`${back.split('?')[0]}?q=${encodeURIComponent(nice(error.message))}`);
}
/** The client asks for a new quote (the old one expired, was withdrawn, or the client declined it): one message in the chat. */
export async function askNewQuote(f: FormData) {
  const conv = str(f, 'conv');
  const { me, sb } = await who(`/messages/${conv}`);
  const { data: q } = await sb.from('quotes').select('title, client_id, conversation_id').eq('id', str(f, 'id')).maybeSingle();
  if (!q || q.client_id !== me.id) redirect(`/messages/${conv}`);
  const body = str(f, 'why') === 'declined' ? `Could you send me a new version of the quote for “${q.title}”?`
    : str(f, 'why') === 'expired' ? `Could you send me a new quote for “${q.title}”? The one I have has expired.`
    : `Could you send me a new quote for “${q.title}”?`;
  // The same words do not go out twice while the pro has not answered them: with a message, or with a quote (M20). After three
  // days without a word the client may ask again.
  const { data: asked } = await sb.from('messages').select('created_at').eq('conversation_id', q.conversation_id).eq('sender_id', me.id).eq('body', body)
    .gt('created_at', new Date(Date.now() - 3 * 864e5).toISOString()).order('id', { ascending: false }).limit(1).maybeSingle();
  if (asked) {
    const [{ data: words }, { data: quotes }] = await Promise.all([
      sb.from('messages').select('id').eq('conversation_id', q.conversation_id).neq('sender_id', me.id).eq('auto', false).gt('created_at', asked.created_at).limit(1),
      sb.from('quotes').select('id').eq('conversation_id', q.conversation_id).gt('created_at', asked.created_at).limit(1)]);
    if (!words?.length && !quotes?.length) redirect(`/messages/${q.conversation_id}?q=${encodeURIComponent(ASKED_ALREADY)}`);
  }
  const { error } = await sb.from('messages').insert({ conversation_id: q.conversation_id, sender_id: me.id, body });
  revalidatePath(`/messages/${q.conversation_id}`);
  redirect(`/messages/${q.conversation_id}${error ? `?q=${encodeURIComponent('Could not send. Please try again.')}` : ''}`);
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
  const { error } = await sb.rpc('set_booking_time', { b_id: id, starts: t, addr: address });
  if (error) return { error: error.message.includes('license needed') ? 'This pro has no valid CSLB license for this job now ($1,000 or more, or a permit), so the visit cannot be scheduled. Write to the pro, or cancel the job.' : nice(error.message) };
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
  const { data: chat, error } = reply
    ? await sb.rpc('decline_with_note', { b_id: id, seen: seen || null, note: reply, seen_status: was })
    : await sb.rpc('set_booking_status', { b_id: id, new_status: status, seen_start: seen || null, seen_status: was,
      // the office's page also carries the technician it showed (an out-of-date page changes nothing)
      ...(/^[0-9a-f-]{36}$/i.test(str(f, 'seen_pro', 40)) ? { seen_pro: str(f, 'seen_pro', 40) } : {}) });
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account');
  if (reply && typeof chat === 'string') revalidatePath(`/messages/${chat}`);
  if (error && /not accepting messages/i.test(error.message)) return { error: 'The client does not take messages from you now, so your words cannot be sent. Clear the box to decline without words.' };
  if (error && status === 'cancelled' && /(step|time|technician) changed/i.test(error.message)) return { error: MOVED_ON };
  // The pro sees why the job did not move (no valid license for it now, or the job is already closed).
  return error ? { error: jobStepError(error.message) } : { ok: 'ok' };
}

/** A company's technician tells the office they can't make it to a visit (the office decides; 0088). The reason goes
 *  only to the office. */
export async function cantMakeIt(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const { error } = await sb.rpc('cant_make_it', { b_id: id, note: str(f, 'note', 500) });
  revalidatePath(`/orders/${id}`); revalidatePath('/pro'); revalidatePath('/business'); revalidatePath('/business/board');
  return error ? { error: officeAskError(error.message) } : { ok: 'Sent to the office. The visit stays yours until the office decides.' };
}

/** The client of a company visit asks the office for another technician (0088). The reason goes only to the office. */
export async function askOtherTech(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  // the technician the page showed: once the office has given the visit to someone else, an old page asks nothing
  const shown = str(f, 'seen_pro', 40);
  const { error } = await sb.rpc('ask_other_tech', { b_id: id, note: str(f, 'note', 500), seen_pro: /^[0-9a-f-]{36}$/i.test(shown) ? shown : null });
  revalidatePath(`/orders/${id}`); revalidatePath('/business'); revalidatePath('/business/board');
  return error ? { error: officeAskError(error.message) } : { ok: 'Sent to the office. You get a notification when it answers.' };
}

/** The office settles a technician's or a client's ask without changing the visit (it keeps the technician; 0088). */
export async function closeOfficeRequest(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'req'); const back = safePath(str(f, 'back', 300), '/business');
  const { sb } = await who(back);
  const { error } = await sb.rpc('close_office_request', { req: id });
  revalidatePath(back); revalidatePath('/business'); revalidatePath('/business/board');
  return error ? { error: 'Could not save. Reload the page and try again.' } : { ok: 'Done: the technician stays on the visit, and the one who asked is told.' };
}

/** The client moves a visit to another free time; the pro confirms again. */
export async function reschedule(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const t = str(f, 't'); if (!t) return { error: 'Please pick a time.' };
  const { error } = await sb.rpc('reschedule_booking', { b_id: id, starts: t });
  if (error) return { error: error.message.includes('license needed') ? 'This pro has no valid CSLB license for this job now ($1,000 or more, or a permit), so the visit cannot be scheduled. Write to the pro, or cancel the job.' : nice(error.message) };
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
  if (error) { const why = lengthError(error.message, office); return { error: why.at ? await at(why.text, why.at) : why.text }; }
  revalidatePath(`/orders/${id}`); revalidatePath('/pro'); revalidatePath('/business'); revalidatePath('/business/board'); revalidatePath('/account/calendar');
  // saved, and a time taken in the pro's own calendar stands inside it: it may be this very visit, so it is only said (0109)
  const busy = String(got ?? '').match(/^busy (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/)?.[1];
  if (busy) return { ok: await at(office ? 'Saved. The technician’s own calendar is taken from {time}: check that both fit.' : 'Saved. Your own calendar is taken from {time}: check that both fit.', busy) };
  return { ok: 'Saved. The calendar keeps this time.' };
}
/** The pro states the warranty on the work. */
export async function setWarranty(_p: unknown, f: FormData): Promise<{ error?: string; ok?: string }> {
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const { error } = await sb.rpc('set_warranty', { b_id: id, days: Math.max(0, Math.min(3650, Math.round(Number(str(f, 'days')) || 0))) });
  if (error) return { error: /only be extended/.test(error.message) ? 'The client confirmed the job: the warranty can now only be made longer.' : 'Could not save. Check the connection and try again.' };
  revalidatePath(`/orders/${id}`); revalidatePath('/my-home');
  return { ok: 'Saved.' };
}

export async function confirmDone(_p: S, f: FormData): Promise<S> {
  const id = str(f, 'id');
  const { sb } = await who(`/orders/${id}`);
  // A confirmation that did not go through says so (it used to refresh the page without a word: Codex Part 9 review).
  const { error } = await sb.rpc('confirm_done', { b_id: id });
  if (error) return { error: /not marked it done/i.test(error.message) ? 'This job has changed since the page was opened. Reload the page to see where it stands now.' : 'The job was not confirmed. Check the connection and try again.' };
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account'); revalidatePath('/my-home');
  return { ok: 'ok' };
}

export async function reportProblem(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id');
  const { me, sb } = await who(`/orders/${id}`);
  const kind = str(f, 'kind'); const body = str(f, 'body', 2000);
  // each side has its own list: "Pro did not come" is the client's, "Not paid" the pro's (0102)
  const { data: b } = await sb.from('bookings').select('client_id').eq('id', id).maybeSingle();
  if (!(problemKinds(b?.client_id === me.id ? 'client' : 'pro') as string[]).includes(kind)) return { error: 'Choose what happened.' };
  if (body.length < 5) return { error: 'Describe what happened in a few words.' };
  const { error } = await sb.from('problems').insert({ booking_id: id, reporter_id: me.id, kind, body });
  if (error) return { error: nice(error.message) };
  revalidatePath(`/orders/${id}`);
  return { ok: 'Sent. The NovaFides team will look at it and reply here.' };
}

/** The other side answers a report (/rules: 48 hours); until the team has closed it the answer can be written again (0102). */
export async function answerProblem(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'id'); const { sb } = await who(`/orders/${id}`);
  const words = str(f, 'answer', 2000);
  if (words.length < 5) return { error: 'Write your answer in a few words.' };
  // `seen`: when the answer on the page was sent ('' = none yet). The technician and the office answer the same report: nobody writes
  // over the other's words unread (0109).
  const { error } = await sb.rpc('answer_problem', { p_id: str(f, 'problem', 40), words, seen: f.has('seen') ? str(f, 'seen', 40) : null });
  revalidatePath(`/orders/${id}`);
  return error ? { error: /report closed/i.test(error.message) ? 'The NovaFides team has already answered this report. Reload the page to see it.'
      : /answer changed/i.test(error.message) ? 'Another answer was sent meanwhile: it stands above. Read it, then send yours if it is still needed.' : 'Could not save. Check the connection and try again.' }
    : { ok: 'Sent. The other side and the NovaFides team see your answer.' };
}

/** The team's answer goes to both sides, so it always has words (0102). */
export async function resolveProblem(_p: S, f: FormData): Promise<S> {
  const { me, sb } = await who('/admin');
  if (me.role !== 'admin') return { error: 'Something went wrong. Please try again.' };
  const words = str(f, 'resolution');
  if (words.length < 5) return { error: 'Write your answer in a few words.' };
  // Only a report that is still open: the answer another admin has sent meanwhile stays. `seen`: when the other side had answered, as the
  // page showed it ('' = not yet): an answer that came meanwhile is read before the report is closed.
  const seen = f.get('seen'); const q = sb.from('problems').update({ status: 'resolved', resolution: words }).eq('id', str(f, 'id')).eq('status', 'open');
  const { data: p, error } = await (typeof seen !== 'string' ? q : seen ? q.eq('answered_at', seen) : q.is('answered_at', null))
    .select('kind, booking:bookings(client_name, pro_name, company_name)').maybeSingle();
  // the journal of the team: which report, between whom, and the answer both sides read (T47)
  if (!error && p) {
    const b = (Array.isArray(p.booking) ? p.booking[0] : p.booking) as { client_name?: string | null; pro_name?: string | null; company_name?: string | null } | null;
    await sb.from('admin_log').insert({ action: 'Problem answered', target: [PROBLEM_KINDS[p.kind as ProblemKind] ?? p.kind, b?.client_name, b?.pro_name ?? b?.company_name].filter(Boolean).join(' · ').slice(0, 200), note: words.slice(0, 500) });
  }
  revalidatePath('/admin');
  return error ? { error: 'Could not save. Check the connection and try again.' } : !p ? { error: 'This report has already been answered. Reload the page to see the answer.' } : { ok: 'ok' };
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
  const { error } = await sb.rpc('ask_job_photos', { b_id: id });
  revalidatePath(`/orders/${id}`);
  return error ? { error: photoError(error.message) } : { ok: 'ok' };
}
/** The client's yes or no; it can be changed at any time. */
export async function answerJobPhotos(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'booking', 40); const { sb } = await who(`/orders/${id}`);
  // a yes is a yes to the photos that stood on the client's page, not to one the pro added, or put in the place of another, meanwhile (0109)
  const seen = f.getAll('seen').map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 100);
  const files = f.getAll('file').map(String).slice(0, 100);
  const { error } = await sb.rpc('answer_job_photos', { b_id: id, ok: str(f, 'ok') === '1' ? true : str(f, 'ok') === '0' ? false : null, seen, files });
  await freshPhotoPages(sb, id);
  return error ? { error: photoError(error.message) } : { ok: 'ok' };
}
/** The pro takes the photos the client agreed to off their page, or puts them back (the database lets only agreed ones through). */
export async function showJobPhotos(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = str(f, 'booking', 40); const { me, sb } = await who(`/orders/${id}`);
  const { error } = await sb.from('pro_photos').update({ public: str(f, 'on') === '1' }).eq('pro_id', me.id).eq('booking_id', id).in('kind', ['before', 'after']);
  await freshPhotoPages(sb, id);
  return error ? { error: 'Could not save. Check the connection and try again.' } : { ok: 'ok' };
}

/** One update of the client's review after the problem with the job was solved. */
/** A star rating 1..5 from a form field, or null when the field was left as "Not rated". */
const rating = (f: FormData, k: string) => { const v = Number(str(f, k)); return str(f, k) && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null; };
/** What the client reads when the database refuses a review (never the database's own words). */
function reviewError(e: { code?: string; message: string }) {
  if (e.code === '23505') return 'You already reviewed this job. Refresh the page to see your review.';
  if (e.message.includes('confirm the job first')) return 'Confirm the job is complete first, then rate it.';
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
  const { data: b } = await sb.from('bookings').select('id, pro_id').eq('id', id).maybeSingle();
  if (!b?.pro_id) return { error: 'You cannot review this job.' };
  const { data: r, error } = await sb.from('reviews').insert({
    booking_id: b.id, client_id: me.id, pro_id: b.pro_id, overall: stars,
    punctuality: rating(f, 'punctuality'), workmanship: rating(f, 'workmanship'), cleanliness: rating(f, 'cleanliness'), communication: rating(f, 'communication'), pricing: rating(f, 'pricing'),
    office_score: rating(f, 'office'), body: str(f, 'body', 2000) || null,
  }).select('id').single();
  // Refused (a second review from another tab, a job not confirmed): the form stays as typed and says why.
  if (error) return { error: reviewError(error) };
  // "Would you hire again" only when the client answered it (only NovaFides sees it).
  const again = str(f, 'again');
  if (r && (again === '1' || again === '0')) await sb.from('review_private').insert({ review_id: r.id, would_hire_again: again === '1' });
  revalidatePath(`/orders/${b.id}`); revalidatePath('/account');
  return undefined;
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
  if (error) return { error: error.message.includes('already') ? 'The review was already updated once.' : error.message.includes('solved') ? 'This is possible after the problem is marked as solved.' : 'Could not save. Try again.' };
  revalidatePath(`/orders/${id}`); revalidatePath('/account/reviews');
  return { ok: 'Your review is updated.' };
}
