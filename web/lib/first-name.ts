import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Sign-in asks no name. A client without one gives it with the first request or message (field "my_name"),
 * or a guest typed it in the form (field "g_name"). Saved only while the account has no name.
 * Returns a text to show when the name is missing or could not be saved, else null.
 */
export async function saveFirstName(sb: SupabaseClient, me: { id: string; name: string }, f: FormData): Promise<string | null> {
  if (me.name.trim() || !(f.has('my_name') || f.has('g_name'))) return null;
  const n = String(f.get(f.has('my_name') ? 'my_name' : 'g_name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if ((n.match(/\p{L}/gu) ?? []).length < 2) return 'Please write your name: the pro sees it.';
  const { error } = await sb.from('profiles').update({ full_name: n }).eq('id', me.id);
  return error ? 'Your name was not saved. Please try again.' : null;
}
