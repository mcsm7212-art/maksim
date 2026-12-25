'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';

/** Turns the "My pros" share link on (a fresh secret link) or off (the old link stops working). */
export async function shareList(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const sb = await supabaseServer();
  let { error } = await sb.from('pro_lists').delete().eq('user_id', me.id);
  if (!error && f.get('on') === '1') ({ error } = await sb.from('pro_lists').insert({ user_id: me.id }));
  revalidatePath('/my-pros');
  return error ? { error: 'Could not save. Try again.' } : undefined;
}
