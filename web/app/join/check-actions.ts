'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { supabaseServer } from '@/lib/supabase/server';

/** "Ask for another check" of a page that was not approved: what was corrected goes to the team (once a day). */
export async function askCheck(_: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string } | undefined> {
  const me = await getMe();
  if (!me) return { error: 'Sign in first.' };
  const kind = f.get('kind') === 'company' ? 'company' : 'pro';
  const { error } = await (await supabaseServer()).rpc('ask_check', { p_kind: kind, who: kind === 'pro' ? me.id : String(f.get('id') ?? ''), words: formText(f.get('words'), 500), number: String(f.get('number') ?? '').trim() || null });
  const m = error?.message ?? '';
  if (m.includes('check: say what you corrected')) return { error: 'Write in a few words what you corrected.' };
  if (m.includes('check: asked already')) return { error: 'You have asked already. You can ask once in 24 hours.' };
  if (m.includes('license format')) return { error: 'A CSLB license number has 5 to 8 digits.' };
  if (m.includes('check: nothing to ask')) return { error: 'There is nothing to check again: reload the page.' };
  if (error) return { error: 'Could not send. Please try again.' };
  revalidatePath('/', 'layout');
  return { ok: 'Sent. The answer comes to Notifications and by email.' };
}
