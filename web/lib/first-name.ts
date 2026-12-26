import type { SupabaseClient } from '@supabase/supabase-js';
import { SITE_PERSON_ERROR } from './claim-errors';

export const NO_NAME = 'Please write your name: the pro sees it.';
/** A name as it is kept: single spaces, up to 60 signs. Without two letters it is not a name (null). */
export const cleanName = (raw: unknown): string | null => { const n = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60); return (n.match(/\p{L}/gu) ?? []).length < 2 ? null : n; };

/**
 * Sign-in asks no name. A client without one gives it with the first request or message (field "my_name"),
 * or a guest typed it in the form (field "g_name"). Saved only while the account has no name: later it is changed in the
 * account (saveMyName, app/account/actions.ts).
 * Returns a text to show when the name is missing or could not be saved, else null.
 */
export async function saveFirstName(sb: SupabaseClient, me: { id: string; name: string }, f: FormData): Promise<string | null> {
  if (me.name.trim() || !(f.has('my_name') || f.has('g_name'))) return null;
  const n = cleanName(f.get(f.has('my_name') ? 'my_name' : 'g_name')); if (!n) return NO_NAME;
  const { error } = await sb.from('profiles').update({ full_name: n }).eq('id', me.id);
  return !error ? null : /site name/.test(error.message) ? SITE_PERSON_ERROR : 'Your name was not saved. Please try again.';
}
