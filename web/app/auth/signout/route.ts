import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

/** "Sign out" ends the sign-in on this device only: a pro who signs out on a borrowed computer stays signed in on the phone.
 *  With all=1 ("Sign out on every device", /account) it ends everywhere. */
export async function POST(req: NextRequest) {
  const all = (await req.formData().catch(() => null))?.get('all') === '1';
  const auth = isLive() ? (await supabaseServer()).auth : null; let failed = false, stale = false;
  if (auth && all) {
    // Only a sign-in that still works can end the others: from a page left open after it had ended here, "signed out on every
    // device" would not be true. (No answer from the sign-in service is not "ended": then nothing is said to be done.)
    const { data, error } = await auth.getUser();
    if (data.user) failed = Boolean((await auth.signOut({ scope: 'global' })).error);
    else if (error && (isAuthRetryableFetchError(error) || error.status === 429 || (error.status ?? 0) >= 500)) failed = true;
    else stale = true;
  } else if (auth) await auth.signOut({ scope: 'local' });
  if (failed) return NextResponse.redirect(new URL('/account?out=failed#out-all', req.url), { status: 303 });
  const res = NextResponse.redirect(new URL(stale ? '/login?out=ended&next=/account' : all ? '/login?out=all' : '/', req.url), { status: 303 });
  // This device forgets the sign-in also when the sign-in service did not answer. The mode goes too: the next person here
  // starts in their own.
  for (const { name } of req.cookies.getAll()) if (name === 'nf_mode' || /^sb-[\w-]+-auth-token/.test(name)) res.cookies.delete(name);
  return res;
}
