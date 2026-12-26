'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { failed, standing, WENT_FIRST } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';

/** The writer does not agree with a removal and asks once to look again (database: ask_again, 0094). */
export async function askAgain(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const words = formText(f.get('words'), 500);
  if (words.length < 2) return { error: 'Write in a few words why it should come back.' };
  const sb = await supabaseServer(), id = String(f.get('id') ?? ''), { error } = await sb.rpc('ask_again', { r: id, words });
  const no = error?.message.includes('asked already') ? await standing(sb.from('removed_things').select('objection, at:objected_at').eq('id', id).maybeSingle(), (r) => r.objection === words, f, 'You have already asked. The answer comes within 3 business days.')
    : error ? failed(error, 'Could not send. Please try again.') : undefined;
  if (no && no !== WENT_FIRST) return { error: no };
  revalidatePath('/account/removed');
  return no ? { error: no } : { ok: 'ok' };
}
