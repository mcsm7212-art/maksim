'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { saveFirstName } from '@/lib/first-name';

/** Why a chat with this person does not open: they take no messages from other pros, or one of the two blocked the other. */
const closed = (m: string) => m.startsWith('colleague chat closed') || m.startsWith('neighbor chat closed') || m.includes('not accepting messages');

/** Opens (or reuses) the chat between the signed-in person and a pro or a company office. Two pros have one chat, whoever
 *  opened it (database: open_pro_chat, 0093). */
export async function startChat(f: FormData) {
  const pro = String(f.get('pro') ?? ''), company = String(f.get('company') ?? '');
  const back = pro ? `/pro/${pro}` : `/company/${company}`;
  if (!isLive()) redirect(`${back}?chat=demo`);
  const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(back)}`);
  const sb = await supabaseServer();
  const target = pro
    ? (await sb.from('pros').select('id').eq('slug', pro).maybeSingle()).data
    : (await sb.from('companies').select('id').eq('slug', company).maybeSingle()).data;
  if (!target) redirect(back);
  if (target.id === me.id) redirect('/messages');
  if (pro) {
    const { data: chat, error } = await sb.rpc('open_pro_chat', { p: target.id });
    if (error || !chat) redirect(`${back}?chat=${error && closed(error.message) ? 'closed' : 'error'}`);
    redirect(`/messages/${chat}`);
  }
  const { data: found } = await sb.from('conversations').select('id').eq('client_id', me.id).eq('company_id', target.id).is('pro_id', null).maybeSingle();
  if (found) redirect(`/messages/${found.id}`);
  const { data, error } = await sb.from('conversations').insert({ client_id: me.id, company_id: target.id }).select('id').single();
  if (error) redirect(`${back}?chat=error`);
  redirect(`/messages/${data.id}`);
}

export async function sendMessage(f: FormData) {
  const me = await getMe(); if (!me) redirect('/login?next=/messages');
  const id = String(f.get('id') ?? ''), body = String(f.get('body') ?? '').trim().slice(0, 4000);
  const { ownPhotoUrl, ownChatPhoto } = await import('@/lib/photos');
  const photos = f.getAll('photo_url').map(String).filter((u) => ownChatPhoto(u, me.id) || ownPhotoUrl(u, me.id)).slice(0, 6);
  if (!body && !photos.length) return {};
  const sb = await supabaseServer();
  // A client without a name (sign-in asks none) gives it with the first message.
  const nameErr = await saveFirstName(sb, me, f); if (nameErr) return { error: nameErr };
  // Each photo is its own message; the text goes with the first one.
  const rows = photos.length ? photos.map((photo_url, i) => ({ conversation_id: id, sender_id: me.id, body: i === 0 ? body : '', photo_url })) : [{ conversation_id: id, sender_id: me.id, body }];
  const { error } = await sb.from('messages').insert(rows);
  revalidatePath(`/messages/${id}`);
  const deal = (await import('@/lib/text-rules')).dealError(error?.message);
  if (deal) return { error: deal };
  if (error) return { error: error.message.startsWith('colleague chat closed') ? 'This pro does not take messages from other pros right now.' : error.message.startsWith('neighbor chat closed') ? 'This neighbor is no longer available for chat.' : error.message.includes('not accepting messages') ? 'This person is not accepting messages right now.' : 'Could not send. Please try again.' };
  return {};
}

/** Block or unblock the other person of a chat. They are not told; their messages just stop being accepted. */
export async function blockUser(f: FormData) {
  const me = await getMe(); if (!me) redirect('/login?next=/messages');
  const conv = String(f.get('conv') ?? ''); const sb = await supabaseServer();
  const { data: other } = await sb.rpc('chat_other', { cid: conv, me: me.id });
  if (!other) return;
  if (f.get('on') === '1') await sb.from('user_blocks').upsert({ user_id: me.id, blocked_id: other }, { onConflict: 'user_id,blocked_id', ignoreDuplicates: true });
  else await sb.from('user_blocks').delete().eq('user_id', me.id).eq('blocked_id', other);
  revalidatePath(`/messages/${conv}`);
}
/** Report the other person of a chat to the NovaFides admin. */
export async function reportUser(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) redirect('/login?next=/messages');
  const conv = String(f.get('conv') ?? ''); const kind = String(f.get('kind') ?? '');
  if (!['rude', 'spam', 'scam', 'unsafe', 'other'].includes(kind)) return { error: 'Choose what happened.' };
  const sb = await supabaseServer();
  const { data: other } = await sb.rpc('chat_other', { cid: conv, me: me.id });
  if (!other) return { error: 'Could not send. Please try again.' };
  const { error } = await sb.from('user_reports').insert({ target_id: other, conversation_id: conv, kind, body: String(f.get('details') ?? '').trim().slice(0, 1000) });
  if (error) return { error: 'Could not send the report. You may already have several open reports.' };
  return { ok: 'Report sent. A NovaFides moderator will look at the chat and answer within 3 business days.' };
}

/** A pro who cannot take the job suggests a colleague; nothing moves until the client agrees. */
export async function offerHandoff(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) return { error: 'Sign in first.' };
  const conv = String(f.get('conv') ?? ''); const colleague = String(f.get('colleague') ?? '');
  if (!colleague) return { error: 'Pick a colleague.' };
  const { error } = await (await supabaseServer()).rpc('offer_handoff', { conv, colleague, words: String(f.get('note') ?? '').slice(0, 600) });
  if (error) return { error: /polite/.test(error.message) ? 'Please keep it polite.' : /limit/.test(error.message) ? 'You can pass up to 10 jobs a day.' : /already/.test(error.message) ? 'The client has not answered your last suggestion yet.' : 'Could not send. Pick a verified colleague from your list.' };
  revalidatePath(`/messages/${conv}`);
  return { ok: 'Sent. The client decides.' };
}

export async function withdrawHandoff(f: FormData) {
  const me = await getMe(); if (!me) return;
  await (await supabaseServer()).rpc('withdraw_handoff', { h: String(f.get('id') ?? '') });
  revalidatePath(`/messages/${String(f.get('conv') ?? '')}`);
}

export async function answerHandoff(f: FormData) {
  const me = await getMe(); if (!me) redirect('/login?next=/messages');
  const conv = String(f.get('conv') ?? '');
  const { data } = await (await supabaseServer()).rpc('answer_handoff', { h: String(f.get('id') ?? ''), yes: f.get('yes') === '1' });
  if (data) redirect(`/messages/${data}`);
  revalidatePath(`/messages/${conv}`);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The chat with a friend, a pro from my list (pro:slug) or a neighbor (conv:id); a pro chat is opened if there is none yet. */
async function chatWith(sb: any, meId: string, to: string): Promise<string | null | { closed: true }> {
  if (to.startsWith('conv:')) {
    const { data } = await sb.from('conversations').select('id').eq('id', to.slice(5)).maybeSingle(); // only my own chats are visible
    return data?.id ?? null;
  }
  if (!to.startsWith('pro:')) return null;
  const { data: p } = await sb.from('pros').select('id').eq('slug', to.slice(4)).maybeSingle();
  if (!p || p.id === meId) return null;
  const { data, error } = await sb.rpc('open_pro_chat', { p: p.id });
  return error ? (closed(error.message) ? { closed: true } : null) : (data as string);
}

/** "Send to a friend": a pro's page goes into a chat with a friend, a pro from my list or a neighbor. */
export async function sendProTo(f: FormData) {
  const slug = String(f.get('pro') ?? ''); const back = `/pro/${slug}`;
  const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(back)}`);
  if (!isLive()) redirect(back);
  const sb = await supabaseServer();
  const { data: p } = await sb.from('pros').select('display_name, slug').eq('slug', slug).maybeSingle();
  if (!p) redirect('/search');
  const conv = await chatWith(sb, me.id, String(f.get('to') ?? ''));
  if (conv && typeof conv === 'object') redirect(`${back}?sent=closed#send`);
  if (!conv) redirect(`${back}?sent=pick#send`);
  const { getT } = await import('@/lib/i18n'); const { SITE } = await import('@/lib/seo'); const tr = await getT();
  const note = String(f.get('note') ?? '').trim().slice(0, 300);
  const { error } = await sb.from('messages').insert({ conversation_id: conv, sender_id: me.id, body: `👍 ${note || tr('Take a look at this pro: {name}', { name: p.display_name })}\n${SITE}/${p.slug}` });
  if (error) redirect(`${back}?sent=${closed(error.message) ? 'closed' : 'error'}#send`);
  redirect(`/messages/${conv}`);
}

/** A pro asks a friend or a pro from their list to help on a job. Only the pro's own words go: no client name, phone or address. */
export async function askHelp(f: FormData) {
  const me = await getMe(); if (!me?.pro) redirect('/account');
  const conv = String(f.get('conv') ?? ''); const back = `/messages/${conv}`;
  const note = String(f.get('note') ?? '').trim().slice(0, 600);
  if (note.length < 5) redirect(`${back}?help=short#help`);
  const sb = await supabaseServer();
  // Without a contractor license nobody may be hired to help on the job (California B&P 7048): pass the job to a colleague instead.
  if (!(await sb.rpc('pro_license_no', { p: me.id })).data) redirect(`${back}?help=license#help`);
  const target = await chatWith(sb, me.id, String(f.get('to') ?? ''));
  if (target && typeof target === 'object') redirect(`${back}?help=closed#help`);
  if (!target || target === conv) redirect(`${back}?help=pick#help`);
  const { getT } = await import('@/lib/i18n'); const tr = await getT();
  const { error } = await sb.from('messages').insert({ conversation_id: target, sender_id: me.id, body: `🧰 ${tr('Can you help me on a job?')}\n${note}` });
  if (error) redirect(`${back}?help=${closed(error.message) ? 'closed' : 'error'}#help`);
  redirect(`/messages/${target}?sent=help`);
}
