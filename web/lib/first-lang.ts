import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Lang } from './i18n-base';

/**
 * The language of the letters of a new account: that of the page it was made on (chosen there, or the browser's). Only at the very
 * first sign-in, the one that confirmed the email: an older account keeps the language its owner has in it.
 */
export async function keepFirstLang(sb: SupabaseClient, user: User | null | undefined, lang: Lang) {
  const at = (x?: string) => Date.parse(x ?? '');
  if (lang === 'en' || !user || !(Math.abs(at(user.last_sign_in_at) - at(user.email_confirmed_at)) < 60_000)) return; // 'en' is what a new account has
  await sb.rpc('set_email_prefs', { language: lang });
}
