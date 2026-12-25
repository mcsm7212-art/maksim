'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';

async function who() { const me = await getMe(); if (!me) redirect('/login?next=/account/contact'); return { me, sb: await supabaseServer() }; }

export async function setEmail(f: FormData) {
  const { sb } = await who();
  await sb.rpc('set_email_prefs', { notify: f.get('on') === '1' });
  revalidatePath('/account/contact'); revalidatePath('/account');
}
/** No emails between two hours (Bay Area time); "off" clears it. */
export async function setQuiet(f: FormData) {
  const { sb } = await who();
  const a = String(f.get('from') ?? ''), b = String(f.get('to') ?? '');
  await sb.rpc('set_quiet_hours', f.get('off') || a === '' || b === '' ? { h_from: -1, h_to: -1 } : { h_from: Number(a), h_to: Number(b) });
  revalidatePath('/account/contact');
}
/** Which notifications come at all: the page sends the kinds it showed (`kind`), which of them were on (`was`) and which are
 *  on now (`on`). Only what was changed here is changed: a kind the page did not show, or one switched in another tab since,
 *  keeps what it is. The kinds themselves are the database's (note_kind, 0100). */
export async function setNotes(f: FormData) {
  const { me, sb } = await who();
  const shown = f.getAll('kind').map(String); const on = new Set(f.getAll('on').map(String)), was = new Set(f.getAll('was').map(String));
  const { data, error: unread } = await sb.from('profiles').select('notes_off').eq('id', me.id).maybeSingle();
  if (unread) redirect('/account/contact?notes=failed#notes'); // not knowing what is off now, it would switch it on
  const off = new Set((data?.notes_off as string[] | null) ?? []);
  for (const k of shown.filter((x) => on.has(x) !== was.has(x))) if (on.has(k)) off.delete(k); else off.add(k);
  const { error } = await sb.rpc('set_notes_off', { kinds: [...off] });
  revalidatePath('/account/contact');
  redirect(`/account/contact?notes=${error ? 'failed' : 'saved'}#notes`);
}
export async function unblock(f: FormData) {
  const { me, sb } = await who();
  await sb.from('user_blocks').delete().eq('user_id', me.id).eq('blocked_id', String(f.get('id')));
  revalidatePath('/account/contact');
}
