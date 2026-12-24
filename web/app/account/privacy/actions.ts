'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { deleteBlock } from '@/lib/account-delete';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

type S = { error?: string; ok?: string } | undefined;

/** Step 1 of closing the account: a 6-digit code to the account's email (the same kind of code as for signing in). */
export async function sendDeleteCode(_p: S, _f: FormData): Promise<S> {
  if (!isLive()) return { error: 'Demo mode: accounts turn on when the database is connected.' };
  const me = await getMe(); if (!me) redirect('/login?next=/account/privacy');
  if (!me.email) return { error: 'This account has no email to send a code to. Write to support@novafides.pro.' };
  const block = await deleteBlock(me); if (block) return { error: block };
  const { error } = await (await supabaseServer()).auth.signInWithOtp({ email: me.email, options: { shouldCreateUser: false } });
  if (error) return { error: /security purposes|after \d+ seconds/i.test(error.message) ? 'A code was sent less than a minute ago. Wait a minute, then send a new one.'
    : /rate limit/i.test(error.message) ? 'Too many codes were sent to this email. Please wait an hour and try again, or use the last code you got.'
    : 'The code was not sent. Check the connection and try again.' };
  return { ok: 'sent' };
}

/** Step 2: the code is checked (it signs this person in again), the account is closed, then its request photos go. */
export async function deleteAccount(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: 'Demo mode: accounts turn on when the database is connected.' };
  const me = await getMe(); if (!me) redirect('/login?next=/account/privacy');
  if (!me.email) return { error: 'This account has no email to send a code to. Write to support@novafides.pro.' };
  const code = String(f.get('code') ?? '').replace(/\D/g, '');
  if (code.length !== 6) return { error: 'Enter the 6-digit code from the email.' };
  if (String(f.get('sure') ?? '') !== '1') return { error: 'Tick the box to confirm that you want to delete the account.' };
  const sb = await supabaseServer();
  const { data, error } = await sb.auth.verifyOtp({ email: me.email, token: code, type: 'email' });
  if (error || data.user?.id !== me.id) return { error: 'That code is not right or has expired. Use the code from the newest email, or send a new one.' };
  // checked again right before anything is removed (an order or a bill may have come since the page opened)
  const block = await deleteBlock(me); if (block) return { error: block };
  // The photos this person attached to visit requests and questions are files in their own folder of the public
  // photo storage (of a former pro's posts for friends: in the closed one, 0096). A photo sent in a chat stays with
  // the chat, as the page says (older chat photos were kept in the public folder too). The list is read whole first,
  // then the database closes the account in one step (all or nothing), and only then are the files removed: a failure
  // before that leaves the account and every photo as they were.
  const PUB = '/storage/v1/object/public/photos/';
  const inChat = new Set<string>();
  for (let off = 0; off < 100000; off += 1000) {
    const { data: ms, error: me2 } = await sb.from('messages').select('photo_url').eq('sender_id', me.id).not('photo_url', 'is', null).order('id').range(off, off + 999);
    if (me2) return { error: 'The account was not deleted. Check the connection and try again.' };
    for (const m of ms ?? []) { const u = String(m.photo_url); const k = u.indexOf(PUB); if (k >= 0) inChat.add(decodeURIComponent(u.slice(k + PUB.length).split('?')[0])); }
    if ((ms ?? []).length < 1000) break;
  }
  const files = { photos: [] as string[], closed: [] as string[] };
  const walk = async (bucket: keyof typeof files, dir: string, depth: number): Promise<boolean> => {
    for (let off = 0; off < 100000; off += 1000) {
      const { data: list, error: le } = await sb.storage.from(bucket).list(dir, { limit: 1000, offset: off });
      if (le) return false;
      for (const x of list ?? []) {
        const path = `${dir}/${x.name}`;
        if (x.id) { if (bucket !== 'photos' || !inChat.has(path)) files[bucket].push(path); } else if (depth < 2 && !(await walk(bucket, path, depth + 1))) return false;
      }
      if ((list ?? []).length < 1000) break;
    }
    return true;
  };
  if (!(await walk('photos', me.id, 0)) || !(await walk('closed', me.id, 0))) return { error: 'Your photos could not be read, so the account was not deleted. Check the connection and try again.' };
  const { error: gone } = await sb.rpc('delete_my_account');
  if (gone) return { error: /open orders/.test(gone.message) ? 'You have open orders. Finish or cancel them first, then come back here.'
    : /unpaid bills/.test(gone.message) ? 'You have unpaid bills. Pay them (and press “I’ve paid”) or settle them with the pro first.'
    : /pro or company/.test(gone.message) ? 'This is a pro or company account: it has a public page, clients and maybe a team. To close it, write to support@novafides.pro and we will help.'
    : 'The account was not deleted. Check the connection and try again.' };
  // The account is closed. Its files go now, with the session this request still holds (each batch tried three
  // times); any that stay are counted, logged for the team and named on the next page.
  let left = 0;
  for (const bucket of ['photos', 'closed'] as const) for (let i = 0; i < files[bucket].length; i += 100) {
    const part = files[bucket].slice(i, i + 100);
    let done = false;
    for (let k = 0; k < 3 && !done; k++) done = !(await sb.storage.from(bucket).remove(part)).error;
    if (!done) left += part.length;
  }
  if (left) console.error('account closed, photos left in storage', me.id, left);
  // every session was ended in the database; this browser forgets its own too
  await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
  // the next page forgets this browser's drafts only after a real deletion (this mark lasts ten minutes; it holds no
  // secret, so it is readable by the page's script on any connection; on the whole site, as the page is reached by
  // the site's own navigation, which keeps the cookies of the page it started from)
  (await cookies()).set('nf_bye', left ? 'left' : '1', { path: '/', maxAge: 600, sameSite: 'lax' });
  redirect('/account/deleted');
}
