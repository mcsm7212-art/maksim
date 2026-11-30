'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

const NIL = '00000000-0000-0000-0000-000000000000';

/** Opens (or reuses) the chat between the signed-in client and a pro or a company office. */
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
  const col = pro ? 'pro_id' : 'company_id';
  const { data: found } = await sb.from('conversations').select('id').eq('client_id', me.id).eq(col, target.id).is(pro ? 'company_id' : 'pro_id', null).maybeSingle();
  if (found) redirect(`/messages/${found.id}`);
  const { data, error } = await sb.from('conversations').insert({ client_id: me.id, [col]: target.id }).select('id').single();
  if (error) redirect(`${back}?chat=error`);
  void NIL;
  redirect(`/messages/${data.id}`);
}

export async function sendMessage(f: FormData) {
  const me = await getMe(); if (!me) redirect('/login?next=/messages');
  const id = String(f.get('id') ?? ''), body = String(f.get('body') ?? '').trim().slice(0, 4000);
  const { ownPhotoUrl } = await import('@/lib/photos');
  const photos = f.getAll('photo_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 6);
  if (!body && !photos.length) return {};
  const sb = await supabaseServer();
  // Each photo is its own message; the text goes with the first one.
  const rows = photos.length ? photos.map((photo_url, i) => ({ conversation_id: id, sender_id: me.id, body: i === 0 ? body : '', photo_url })) : [{ conversation_id: id, sender_id: me.id, body }];
  const { error } = await sb.from('messages').insert(rows);
  revalidatePath(`/messages/${id}`);
  if (error) return { error: error.message.startsWith('colleague chat closed') ? 'This pro does not take messages from colleagues right now.' : error.message.startsWith('neighbor chat closed') ? 'This neighbor is no longer available for chat.' : error.message.includes('not accepting messages') ? 'This person is not accepting messages right now.' : 'Could not send. Please try again.' };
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
