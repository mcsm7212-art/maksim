import type { SupabaseClient } from '@supabase/supabase-js';
import { SITE_PERSON_ERROR } from './claim-errors';

export const NO_NAME = 'Please write your name: the pro sees it.';
/** A name as it is kept: single spaces, up to 60 signs. Without two letters it is not a name (null). */
export const cleanName = (raw: unknown): string | null => { const n = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60); return (n.match(/\p{L}/gu) ?? []).length < 2 ? null : n; };
// The site's own name, however it is written: the rule of public.site_name (0111), which has the last word.
const SITE = /[nнпиην][oоο0][vвѵνυ][aаα4@][fфƒ][iиіιӏlı1!|][dдԁ][eеєε3][sсѕ5$]/, OTHER_SIGNS = [/[^a-zа-я0-9іӏєѕѵԁοαιεηυνƒı$@!|]/g, /[^a-zа-я0-9іӏєѕѵԁοαιεηυνƒı]/g];
export const siteName = (t: string): boolean => { const x = t.normalize('NFKD').toLowerCase(); return OTHER_SIGNS.some((re) => SITE.test(x.replace(re, ''))); };
/** What is wrong with a typed name, for a form that asks before it sends (a guest hears it before the code, while the field is there). */
export const nameError = (raw: string): string | null => (!cleanName(raw) ? NO_NAME : siteName(raw) ? SITE_PERSON_ERROR : null);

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
