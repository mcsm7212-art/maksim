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
export async function unblock(f: FormData) {
  const { me, sb } = await who();
  await sb.from('user_blocks').delete().eq('user_id', me.id).eq('blocked_id', String(f.get('id')));
  revalidatePath('/account/contact');
}
