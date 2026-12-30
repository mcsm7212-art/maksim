'use server';
import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { keepFirstLang } from '@/lib/first-lang';
import { getLang } from '@/lib/i18n';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { LOST_PRESS } from '@/lib/lost';
import { safePath } from '@/lib/safe-path';
import { entryFor, entryQuery } from '../../login/entry';
import { rememberEntry } from '../remember-entry';

/** The person tapped "Sign in" on the page the email link opened: now the one-time link is used. */
export async function confirmSignIn(_p: { error?: string } | undefined, f: FormData): Promise<{ error?: string } | undefined> {
  const tokenHash = String(f.get('token_hash') ?? '');
  const type = String(f.get('type') ?? '');
  const next = safePath(String(f.get('next') ?? ''));
  const entry = entryFor(next, f.get('as'));
  const retry = `/login?error=link&${entryQuery(next, entry)}`;
  if (!tokenHash || !(type === 'magiclink' || type === 'email' || type === 'signup')) redirect(retry);
  const sb = await supabaseServer();
  // 'email' fits the first letter of a new person and every later one. The kind written in the link says only which template
  // was uploaded: with one template for both letters, the link of the first letter was always refused.
  const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  if (error && !(error.status && error.status < 500)) return { error: LOST_PRESS };
  if (error) redirect(retry);
  await sb.rpc('accept_terms', { v: LEGAL_VERSION });
  await keepFirstLang(sb, data.user, await getLang());
  await rememberEntry(entry);
  redirect(next);
}
