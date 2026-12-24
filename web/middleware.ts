import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isLive, SUPABASE_ANON_KEY, SUPABASE_URL } from './lib/supabase/config';

// Keeps the login session fresh on every request, and reads each address word once.
export async function middleware(request: NextRequest) {
  // A link with a word twice (?q=pipe&q=outlet) would hand a page a list where it reads one value: keep the first one.
  const sp = request.nextUrl.searchParams; const keys = [...sp.keys()];
  if ((request.method === 'GET' || request.method === 'HEAD') && keys.length !== new Set(keys).size) {
    const url = request.nextUrl.clone(); const seen = new Set<string>(); const one = new URLSearchParams();
    for (const [k, v] of sp) if (!seen.has(k)) { seen.add(k); one.append(k, v); }
    url.search = one.toString();
    return NextResponse.redirect(url, 307);
  }
  let response = NextResponse.next({ request });
  if (!isLive()) return response;
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  await supabase.auth.getUser();
  return response;
}
// The "No connection" helper files are plain static files, and the names for the search box are the same for everybody:
// no session work for them.
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|sw\\.js$|offline\\.html$|api/find$|.*\\.(?:png|webp|svg|jpg)$).*)'] };
