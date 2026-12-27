'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { signInAgain } from '@/lib/again';
import { saveFirstName } from '@/lib/first-name';
import { chatError } from '@/lib/quote-say';
import { justNow, LOST, LOST_PRESS, pressedAgain, refused, silent as noAnswer, WENT_FIRST } from '@/lib/lost';
import { whyNot } from '@/lib/requests';
import { openTextError } from '@/lib/open-text';
import { SIGNED_OUT } from '@/lib/signed-out';
import { blockedSay } from '@/lib/things';
import { OFFICE_JOB } from './words';

/** Why a chat with this person does not open: they take no messages from other pros, or one of the two blocked the other. */
const closed = (m: string) => m.startsWith('colleague chat closed') || m.startsWith('neighbor chat closed') || m.includes('not accepting messages');

/** Opens (or reuses) the chat between the signed-in person and a pro or a company office. Two pros have one chat, whoever
 *  opened it (database: open_pro_chat, 0093). When it cannot open, the page the person came from says why, in sight
 *  (#chat-note): closed, blocked, own, gone, busy; a guest comes back from the sign-in to the same button. When the database gave no
 *  answer nobody knows: that is said under the button (a chat opened twice is one chat). */
async function startChat(f: FormData): Promise<{ error: string }> {
  const pro = String(f.get('pro') ?? ''), company = String(f.get('company') ?? '');
  const back = pro ? `/pro/${pro}` : `/company/${company}`;
  // opened from a bill (app/invoice/[id]): the chat names it, as the link to a chat that exists already does
  const inv = String(f.get('inv') ?? ''), at = (id: string) => `/messages/${id}${/^[0-9a-f-]{36}$/.test(inv) ? `?inv=${inv}` : ''}`;
  if (!isLive()) redirect(`${back}?chat=demo`);
  const me = await getMe();
  if (!me) redirect(signInAgain(back, pro ? 'message' : 'office'));
  const sb = await supabaseServer();
  // The bill of somebody whose page NovaFides stopped: there is no page to go through, and the job's own chat opens (open_job_chat).
  const job = String(f.get('job') ?? '');
  if (/^[0-9a-f-]{36}$/.test(job)) {
    const { data: chat, error } = await sb.rpc('open_job_chat', { b_id: job });
    if (error && !refused(error.code)) return { error: LOST_PRESS };
    if (error || !chat) return { error: chatError(error?.message ?? '', f.get('office') ? 'office' : 'pro') };
    redirect(at(chat));
  }
  // "takes no messages from other pros" is for a colleague only; a client a pro blocked reads that they take none now
  const no = (m?: string): never => redirect(`${back}?chat=${m?.includes('not accepting messages') ? 'blocked' : m ? whyNot(m) : 'gone'}#chat-note`);
  const lost = { error: LOST_PRESS };
  const { data: target, error: silent } = pro ? await sb.from('pros').select('id').eq('slug', pro).maybeSingle() : await sb.from('companies').select('id').eq('slug', company).maybeSingle();
  if (noAnswer(silent)) return lost;
  if (!target) return no(silent?.message);
  if (target.id === me.id) return no('own chat');
  if (pro) {
    const { data: chat, error } = await sb.rpc('open_pro_chat', { p: target.id }); if (noAnswer(error)) return lost;
    if (error || !chat) return no(error?.message);
    redirect(at(chat));
  }
  const mine = () => sb.from('conversations').select('id').eq('client_id', me.id).eq('company_id', target.id).is('pro_id', null).maybeSingle();
  const { data: found, error: unread } = await mine(); if (noAnswer(unread)) return lost;
  if (found) redirect(at(found.id));
  const { data, error } = await sb.from('conversations').insert({ client_id: me.id, company_id: target.id }).select('id').single(); if (noAnswer(error)) return lost;
  const chat = data ?? (error?.code === '23505' ? (await mine()).data : null); // 23505: opened at the same moment in another tab
  // (a technician of this company reads why under the button: its page says nothing to the company's own people)
  if (!chat) return me.companies.some((c) => c.id === target.id && c.role === 'technician') ? { error: chatError(error?.message ?? '', 'office') } : no(error?.message);
  redirect(at(chat.id));
}

/** The same behind a button of the page (components/Press), which stays when there is no signal: "Write to the office", "Message". */
export async function openChat(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> { return startChat(f); }

const OFFICE_SHUT = 'Your office blocked this person, so your message was not sent.'; // (also when a colleague blocks them at this very moment)
/** Who takes no messages from me: a company's office is no person. */
async function closedTo(sb: Awaited<ReturnType<typeof supabaseServer>>, conv: string, uid: string): Promise<string> {
  const { data: c } = await sb.from('conversations').select('client_id, company_id').eq('id', conv).maybeSingle();
  return c?.company_id && c.client_id === uid ? 'The office is not accepting messages right now.' : 'This person is not accepting messages right now.';
}
/** Nothing is cut and nothing is left out in silence: what does not fit comes back as a sentence, and the words stay in the box. */
export async function sendMessage(f: FormData): Promise<{ error?: string }> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const id = String(f.get('id') ?? ''), body = String(f.get('body') ?? '').replace(/\r\n?/g, '\n').trim(); // a form sends its line ends as two signs
  const { ownPhotoUrl, ownChatPhoto } = await import('@/lib/photos');
  const photos = f.getAll('photo_url').map(String).filter((u) => ownChatPhoto(u, me.id) || ownPhotoUrl(u, me.id));
  if (!body && !photos.length) return {};
  if (body.length > 4000) return { error: 'Please make the text shorter: up to 4,000 letters.' };
  if (photos.length > 6) return { error: 'Up to 6 photos in one message.' };
  const sb = await supabaseServer();
  // Whom I blocked I do not write to either: they could not answer.
  const { data: other, error: silent } = await sb.rpc('chat_other', { cid: id, me: me.id });
  const [mine, office] = other ? await Promise.all([sb.from('user_blocks').select('blocked_id').eq('user_id', me.id).eq('blocked_id', other).maybeSingle(), sb.rpc('chat_blocked', { conv: id })]) : [null, null];
  if (silent || mine?.error || office?.error) return { error: 'Could not send. Please try again.' };
  // (in a company's chat one block is the whole office's: the chat says who made it, with the way back)
  if (office?.data?.length) return { error: OFFICE_SHUT };
  if (mine?.data) return { error: 'You blocked this person. Unblock them first: My account → Who can contact me.' };
  // A client without a name (sign-in asks none) gives it with the first message.
  const nameErr = await saveFirstName(sb, me, f); if (nameErr) return { error: nameErr };
  // Pressed once more because no answer came (`again`: the newest message of the chat at the first press): it may stand there already.
  if (f.has('again')) {
    const { data: since, error: e } = await sb.from('messages').select('body, photo_url').eq('conversation_id', id).eq('sender_id', me.id).gt('id', Number(f.get('again')) || 0);
    if (e) return { error: LOST };
    if (since.some((m) => (photos.length ? photos.includes(m.photo_url ?? '') : !m.photo_url && m.body.trim() === body))) { revalidatePath(`/messages/${id}`); return {}; }
  }
  // Each photo is its own message; the text goes with the first one.
  const rows = photos.length ? photos.map((photo_url, i) => ({ conversation_id: id, sender_id: me.id, body: i === 0 ? body : '', photo_url })) : [{ conversation_id: id, sender_id: me.id, body }];
  const { error } = await sb.from('messages').insert(rows);
  if (noAnswer(error)) return { error: LOST }; // (whether it is there, the chat tells at its next look)
  revalidatePath(`/messages/${id}`);
  const deal = (await import('@/lib/text-rules')).dealError(error?.message);
  if (deal) return { error: deal };
  if (error) return { error: error.message.startsWith('colleague chat closed') ? 'This pro does not take messages from other pros right now.' : error.message.startsWith('neighbor chat closed') ? 'This neighbor is no longer available for chat.' : error.message.startsWith('account closed') ? 'This client closed the account, so nobody would read it.' : error.message.startsWith('office blocked') ? OFFICE_SHUT : error.message.includes('not accepting messages') ? await closedTo(sb, id, me.id) : 'Could not send. Please try again.' };
  return {};
}

/** Report the other person of a chat to the NovaFides admin: what happened, and the person's own words. The chat then says
 *  what became of it (my_chat_report, 0103). */
export async function reportUser(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const conv = String(f.get('conv') ?? ''); const kind = String(f.get('kind') ?? ''), words = formText(f.get('details'), 1000);
  if (!['rude', 'spam', 'scam', 'unsafe', 'other'].includes(kind)) return { error: 'Choose what happened.' };
  if (words.length < 5) return { error: 'Write in a few words what is wrong.' };
  const sb = await supabaseServer();
  const { data: other } = await sb.rpc('chat_other', { cid: conv, me: me.id });
  if (!other) return { error: 'Could not send. Please try again.' };
  // An open report of this chat with the very same words is this one, whoever pressed how often. Other words are another report.
  const { data: mine, error: silent } = await sb.rpc('my_chat_report', { conv });
  if (silent) return { error: LOST };
  const there = (mine ?? []).some((x: { status: string; kind: string; body: string }) => x.status === 'open' && x.kind === kind && x.body === words);
  const { error } = there ? { error: null } : await sb.from('user_reports').insert({ target_id: other, conversation_id: conv, kind, body: words });
  if (error) return { error: !refused(error.code) ? LOST : error.message.includes('report limit') ? 'You have 5 open reports already. Wait until NovaFides answers one of them.' : 'Could not send. Please try again.' };
  revalidatePath(`/messages/${conv}`);
  return { ok: 'Report sent. A NovaFides moderator will look at the chat and answer within 3 business days.' };
}

/** Anyone of the office takes back the block of this client, whoever of them made it (office_unblock): once more changes nothing. */
export async function unblockForOffice(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const conv = String(f.get('conv') ?? '');
  const { error } = await (await supabaseServer()).rpc('office_unblock', { conv });
  if (error) return { error: refused(error.code) ? 'Could not save. Reload the page and try again.' : LOST_PRESS };
  revalidatePath(`/messages/${conv}`); revalidatePath('/account/contact');
}

/** A pro who cannot take the job suggests a colleague; nothing moves until the client agrees. A visit of a company is its office's to give. */
export async function offerHandoff(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const conv = String(f.get('conv') ?? ''); const colleague = String(f.get('colleague') ?? '');
  if (!colleague) return { error: 'Pick a colleague.' };
  const words = formText(f.get('note'), 600); const bad = openTextError(words); if (bad) return { error: bad }; // (the form promises: no phone, no address)
  const sb = await supabaseServer();
  // Pressed once more because no answer came: the first press has suggested this colleague, and the client may have said yes or no by now. It is
  // not suggested a second time. (One that was taken back is not of this press: the form stands there anew since.)
  if (pressedAgain(f)) {
    const { data: was, error: silent } = await sb.from('handoffs').select('note').eq('conversation_id', conv).eq('from_pro', me.id).eq('to_pro', colleague).neq('status', 'withdrawn').gte('created_at', justNow(f)); if (silent) return { error: LOST };
    if (was.length) { revalidatePath(`/messages/${conv}`); return was.some((x) => x.note.trim() === words.trim()) ? { ok: 'Sent. The client decides.' } : { error: WENT_FIRST }; }
  }
  const { error } = await sb.rpc('offer_handoff', { conv, colleague, words });
  if (error) return { error: !refused(error.code) ? LOST : /^company job/.test(error.message) ? OFFICE_JOB : /polite/.test(error.message) ? 'Please keep it polite.' : /limit/.test(error.message) ? 'You can pass on up to 10 jobs in 24 hours. Try again later.' : /already/.test(error.message) ? 'The client has not answered your last suggestion yet.' : blockedSay(error.message) ?? 'Could not send. Pick a verified colleague from your list.' };
  revalidatePath(`/messages/${conv}`);
  return { ok: 'Sent. The client decides.' };
}

export async function withdrawHandoff(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const { error } = await (await supabaseServer()).rpc('withdraw_handoff', { h: String(f.get('id') ?? '') });
  if (error) return { error: LOST_PRESS };
  revalidatePath(`/messages/${String(f.get('conv') ?? '')}`); // (answered at the same moment: the page says how it stands)
}

/** The client's yes or no to the colleague this page named. What the pro took back, or suggested anew, meanwhile is not answered by it. */
export async function answerHandoff(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const conv = String(f.get('conv') ?? '');
  const h = String(f.get('id') ?? ''), yes = f.get('yes') === '1', sb = await supabaseServer();
  const { data, error } = await sb.rpc('answer_handoff', { h, yes });
  if (error && !refused(error.code)) return { error: LOST_PRESS };
  if (error?.message.includes('nothing to answer') && pressedAgain(f)) { // pressed once more because no answer came: this very answer stands
    const { data: was } = await sb.from('handoffs').select('status, new_conversation_id').eq('id', h).maybeSingle();
    if (was?.status === (yes ? 'agreed' : 'declined')) { revalidatePath(`/messages/${conv}`); if (yes && was.new_conversation_id) redirect(`/messages/${was.new_conversation_id}`); return; }
  }
  if (error?.message.includes('nothing to answer')) { revalidatePath(`/messages/${conv}`); return { error: 'The pro took this suggestion back, or it has an answer already. The chat shows how it stands now.' }; }
  if (error) return { error: /not available any more/.test(error.message) ? 'This pro is not available.' : /too many new chats/.test(error.message) ? 'You opened too many new chats in the last 24 hours. You can open new ones later. The chats you already have stay open.' : blockedSay(error.message) ?? 'Could not send. Please try again.' };
  if (data) redirect(`/messages/${data}`);
  revalidatePath(`/messages/${conv}`);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The chat with a friend, a pro from my list (pro:slug) or a neighbor (conv:id); a pro chat is opened if there is none yet. */
async function chatWith(sb: any, meId: string, to: string): Promise<string | { no: 'pick' | 'closed' | 'error' | 'lost' }> {
  if (to.startsWith('conv:')) {
    const { data, error } = await sb.from('conversations').select('id').eq('id', to.slice(5)).maybeSingle(); // only my own chats are visible
    return data?.id ?? { no: noAnswer(error) ? 'lost' : error && error.code !== '22P02' ? 'error' : 'pick' };
  }
  if (!to.startsWith('pro:')) return { no: 'pick' };
  const { data: p, error: silent } = await sb.from('pros').select('id').eq('slug', to.slice(4)).maybeSingle();
  if (!p || p.id === meId) return { no: noAnswer(silent) ? 'lost' : silent ? 'error' : 'pick' };
  const { data, error } = await sb.rpc('open_pro_chat', { p: p.id });
  return error ? { no: noAnswer(error) ? 'lost' : closed(error.message) ? 'closed' : 'error' } : (data as string);
}

const NOT_SENT = { closed: 'This person does not take messages right now.', pick: 'Could not send. Pick who gets it and try again.', error: 'Could not send. Pick who gets it and try again.', lost: LOST };
/** "Send to a friend": a pro's page goes into a chat with a friend, a pro from my list or a neighbor. What did not go is said under the form,
 *  where the words stay; pressed once more after a lost answer, it is one message. */
export async function sendProTo(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> {
  const slug = String(f.get('pro') ?? '');
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  if (!isLive()) redirect(`/pro/${slug}`);
  const sb = await supabaseServer();
  const { data: p, error: silent } = await sb.from('pros').select('display_name, slug').eq('slug', slug).maybeSingle();
  if (silent) return { error: LOST };
  if (!p) redirect('/search');
  const conv = await chatWith(sb, me.id, String(f.get('to') ?? ''));
  if (typeof conv === 'object') return { error: NOT_SENT[conv.no] };
  const { SITE } = await import('@/lib/seo');
  const note = formText(f.get('note'), 300), body = `👍 ${note || `Take a look at this pro: ${p.display_name}`}\n${SITE}/${p.slug}`; // read in the reader's language (./words)
  const { data: there, error: e } = await sb.from('messages').select('id').eq('conversation_id', conv).eq('sender_id', me.id).eq('body', body).gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString()).limit(1);
  const { error } = e || there?.length ? { error: e } : await sb.from('messages').insert({ conversation_id: conv, sender_id: me.id, body });
  if (error) return { error: refused(error.code) ? (await import('@/lib/text-rules')).dealError(error.message) ?? NOT_SENT[closed(error.message) ? 'closed' : 'error'] : LOST };
  redirect(`/messages/${conv}`);
}
