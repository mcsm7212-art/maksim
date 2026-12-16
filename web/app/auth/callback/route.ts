import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/supabase/server';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { safePath } from '@/lib/safe-path';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const next = safePath(url.searchParams.get('next'));
  const sb = await supabaseServer();
  if (code) {
    // Link from the sign-in email (opened in the same browser that asked for it)
    const { error } = await sb.auth.exchangeCodeForSession(code);
    // the link is only sent after the Terms checkbox was ticked on the sign-in form
    if (!error) await sb.rpc('accept_terms', { v: LEGAL_VERSION });
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  if (tokenHash && (type === 'magiclink' || type === 'email' || type === 'signup')) {
    // One-time link that works on any device. Opening it only shows a "Sign in" button: mail scanners open links
    // too, and signing in on that visit would use up the code in the same email before the person types it.
    return NextResponse.redirect(new URL(`/auth/confirm?${new URLSearchParams({ token_hash: tokenHash, type, next })}`, url.origin));
  }
  return NextResponse.redirect(new URL('/login?error=link', url.origin));
}
