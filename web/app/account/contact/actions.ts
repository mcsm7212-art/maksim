'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { failed } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';

type S = { error?: string; ok?: string } | undefined;
const AGAIN = 'Could not save. Please try again.';

/** No emails between two hours (Bay Area time); "off" clears it. The same hour twice would be stored as "off" (database:
 *  set_quiet_hours), so it is said instead. */
export async function setQuiet(_p: S, f: FormData): Promise<S> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const off = Boolean(f.get('off')); const from = parseInt(String(f.get('from')), 10), to = parseInt(String(f.get('to')), 10);
  if (!off && ![from, to].every((h) => h >= 0 && h <= 23)) return { error: AGAIN };
  if (!off && from === to) return { error: 'Choose two different hours: when the quiet hours start and when they end.' };
  const { error } = await (await supabaseServer()).rpc('set_quiet_hours', off ? { h_from: -1, h_to: -1 } : { h_from: from, h_to: to });
  if (error) return { error: failed(error, AGAIN) };
  revalidatePath('/account/contact');
  return { ok: 'Saved.' };
}
/** Which notifications come at all: the page sends the kinds it showed (`kind`), which of them were on (`was`) and which are
 *  on now (`on`). Only what was changed here is changed: a kind the page did not show, or one switched in another tab since,
 *  keeps what it is. The kinds themselves are the database's (note_kind, 0100). */
export async function setNotes(_p: S, f: FormData): Promise<S> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const sb = await supabaseServer();
  const shown = f.getAll('kind').map(String); const on = new Set(f.getAll('on').map(String)), was = new Set(f.getAll('was').map(String));
  const { data, error: unread } = await sb.from('profiles').select('notes_off').eq('id', me.id).maybeSingle();
  if (unread) return { error: AGAIN }; // not knowing what is off now, it would switch it on
  const off = new Set((data?.notes_off as string[] | null) ?? []);
  for (const k of shown.filter((x) => on.has(x) !== was.has(x))) if (on.has(k)) off.delete(k); else off.add(k);
  const { error } = await sb.rpc('set_notes_off', { kinds: [...off] });
  if (error) return { error: failed(error, AGAIN) };
  revalidatePath('/account/contact');
  return { ok: 'Saved.' };
}
export async function unblock(_p: S, f: FormData): Promise<S> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const { error } = await (await supabaseServer()).from('user_blocks').delete().eq('user_id', me.id).eq('blocked_id', String(f.get('id')));
  if (error) return { error: failed(error, AGAIN, false) };
  revalidatePath('/account/contact');
  return { ok: 'ok' };
}
