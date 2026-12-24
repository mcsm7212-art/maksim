'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';

/** The writer does not agree with a removal and asks once to look again (database: ask_again, 0094). */
export async function askAgain(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) redirect('/login?next=/account/removed');
  const words = String(f.get('words') ?? '').trim().slice(0, 500);
  if (words.length < 2) return { error: 'Write in a few words why it should come back.' };
  const { error } = await (await supabaseServer()).rpc('ask_again', { r: String(f.get('id') ?? ''), words });
  if (error) return { error: error.message.includes('asked already') ? 'You have already asked. The answer comes within 3 business days.' : 'Could not send. Please try again.' };
  revalidatePath('/account/removed');
  return { ok: 'ok' };
}
