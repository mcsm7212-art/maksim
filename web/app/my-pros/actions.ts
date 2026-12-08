'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';

/** Turns the "My pros" share link on (a fresh secret link) or off (the old link stops working). */
export async function shareList(f: FormData) {
  const me = await getMe(); if (!me) return;
  const sb = await supabaseServer();
  await sb.from('pro_lists').delete().eq('user_id', me.id);
  if (f.get('on') === '1') await sb.from('pro_lists').insert({ user_id: me.id });
  revalidatePath('/my-pros');
}
