import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { safePath } from '@/lib/safe-path';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

/** "Sign out" ends the sign-in on this device only: a pro who signs out on a borrowed computer stays signed in on the phone.
 *  With all=1 ("Sign out on every device", /account) it ends everywhere. `next`: the page of this site to come back to with another account.
 *  The button itself (components/SignOut) asks for `{ to, out }`: the page to go on to, and `out: false` when nothing was done. A form sent without the page's script is led there. */
export async function POST(req: NextRequest) {
  const f = await req.formData().catch(() => null), all = f?.get('all') === '1', next = safePath(String(f?.get('next') ?? ''), '');
  const auth = isLive() ? (await supabaseServer()).auth : null; let failed = false, stale = false;
  if (auth && all) {
    // Only a sign-in that still works can end the others: from a page left open after it had ended here, "signed out on every
    // device" would not be true. (No answer from the sign-in service is not "ended": then nothing is said to be done.)
    const { data, error } = await auth.getUser();
    if (data.user) failed = Boolean((await auth.signOut({ scope: 'global' })).error);
    else if (error && (isAuthRetryableFetchError(error) || error.status === 429 || (error.status ?? 0) >= 500)) failed = true;
    else stale = true;
  } else if (auth) await auth.signOut({ scope: 'local' });
  const says = (req.headers.get('accept') ?? '').includes('application/json'), go = (to: string, out: boolean) => (says ? NextResponse.json({ to, out }) : NextResponse.redirect(new URL(to, req.url), { status: 303 }));
  if (failed) return go('/account/settings?out=failed#out-all', false);
  const res = go(stale ? '/login?out=ended&next=/account' : all ? '/login?out=all' : next ? `/login?next=${encodeURIComponent(next)}` : '/', true);
  // This device forgets the sign-in also when the sign-in service did not answer. The mode goes too: the next person here
  // starts in their own. So does the place of the last search, which may be somebody's street.
  for (const { name } of req.cookies.getAll()) if (['nf_mode', 'nf_loc'].includes(name) || /^sb-[\w-]+-auth-token/.test(name)) res.cookies.delete(name);
  // What was typed here is forgotten by the button itself (components/SignOut). Pressed on a slow line, before the page's script was there, it forgot
  // nothing: the next page finds this mark, does it, and takes the mark away (components/DraftOwner). It holds no secret.
  res.cookies.set('nf_left', '1', { path: '/', maxAge: 60 * 60 * 24 * 30, sameSite: 'lax' });
  return res;
}
