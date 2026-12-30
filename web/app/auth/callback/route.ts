import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/supabase/server';
import { keepFirstLang } from '@/lib/first-lang';
import { getLang } from '@/lib/i18n';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { safePath } from '@/lib/safe-path';
import { entryFor, entryQuery } from '../../login/entry';
import { rememberEntry } from '../remember-entry';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const next = safePath(url.searchParams.get('next'));
  const entry = entryFor(next, url.searchParams.get('as'));
  const query = entryQuery(next, entry);
  const sb = await supabaseServer();
  if (code) {
    // Link from the sign-in email (opened in the same browser that asked for it)
    const { data, error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      // the link is only sent after the Terms checkbox was ticked on the sign-in form
      await sb.rpc('accept_terms', { v: LEGAL_VERSION });
      await keepFirstLang(sb, data.user, await getLang());
      await rememberEntry(entry);
      return NextResponse.redirect(new URL(next, url.origin));
    }
  }
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  if (tokenHash && (type === 'magiclink' || type === 'email' || type === 'signup')) {
    // One-time link that works on any device. Opening it only shows a "Sign in" button: mail scanners open links
    // too, and signing in on that visit would use up the code in the same email before the person types it.
    return NextResponse.redirect(new URL(`/auth/confirm?${new URLSearchParams({ token_hash: tokenHash, type })}&${query}`, url.origin));
  }
  return NextResponse.redirect(new URL(`/login?error=link&${query}`, url.origin));
}
