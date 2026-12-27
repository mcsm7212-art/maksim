'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { failed, firstPress, standing, WENT_FIRST } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';

/** "Ask for another check" of a page that was not approved: what was corrected goes to the team (once a day). */
export async function askCheck(_: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string } | undefined> {
  const me = await getMe();
  if (!me) return { error: SIGNED_OUT };
  const kind = f.get('kind') === 'company' ? 'company' : 'pro', who = kind === 'pro' ? me.id : String(f.get('id') ?? ''), words = formText(f.get('words'), 500);
  const number = (g: FormData) => String(g.get('number') ?? '').trim(), sb = await supabaseServer();
  const { error } = await sb.rpc('ask_check', { p_kind: kind, who, words, number: number(f) || null });
  const m = error?.message ?? '';
  if (m.includes('check: say what you corrected')) return { error: 'Write in a few words what you corrected.' };
  if (m.includes('license format')) return { error: 'A CSLB license number has 5 to 8 digits.' };
  // (the answer to the first press was lost: what it asked stands there)
  if (/check: (asked already|nothing to ask)/.test(m)) {
    const was = firstPress(f), why = await standing(sb.from('refusals').select('again_words, at:asked_at').eq(kind === 'pro' ? 'pro_id' : 'company_id', who).maybeSingle(), (r) => r.again_words === words && (!was || number(was) === number(f)), f,
      m.includes('asked already') ? 'You have asked already. You can ask once in 24 hours.' : 'There is nothing to check again: reload the page.');
    if (why === WENT_FIRST) revalidatePath('/', 'layout'); if (why) return { error: why };
  } else if (error) return { error: failed(error, 'Could not send. Please try again.') };
  revalidatePath('/', 'layout');
  return { ok: 'Sent. The answer comes to Notifications, and by email if your emails are on.' };
}
