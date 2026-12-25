import { NextResponse, type NextRequest } from 'next/server';
import { isLang } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { safePath } from '@/lib/safe-path';
import { supabaseServer } from '@/lib/supabase/server';

// Language switcher: /lang?to=es → sets the cookie and returns to the page the visitor was on.
// For a signed-in person the choice is also saved, so emails come in the same language. A guest (and a search robot that
// follows these links on every page) has nothing to save, so the database is not asked.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const to = url.searchParams.get('to');
  const res = NextResponse.redirect(new URL(safePath(url.searchParams.get('back'), '/'), url.origin));
  if (isLang(to)) {
    res.cookies.set('lang', to, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
    if (isLive() && req.cookies.getAll().some((c) => /^sb-[\w-]+-auth-token/.test(c.name))) { try { await (await supabaseServer()).rpc('set_email_prefs', { language: to }); } catch { /* the sign-in is over */ } }
  }
  return res;
}
