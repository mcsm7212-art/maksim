import { NextResponse, type NextRequest } from 'next/server';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

/** "Sign out" ends the sign-in on this device only: a pro who signs out on a borrowed computer stays signed in on the phone.
 *  With all=1 ("Sign out on every device", /account) it ends everywhere. */
export async function POST(req: NextRequest) {
  const all = (await req.formData().catch(() => null))?.get('all') === '1';
  const failed = isLive() ? Boolean((await (await supabaseServer()).auth.signOut({ scope: all ? 'global' : 'local' })).error) : false;
  if (all && failed) return NextResponse.redirect(new URL('/account?out=failed#out-all', req.url), { status: 303 });
  const res = NextResponse.redirect(new URL(all ? '/login?out=all' : '/', req.url), { status: 303 });
  // This device forgets the sign-in also when the sign-in service did not answer. The mode goes too: the next person here
  // starts in their own.
  for (const { name } of req.cookies.getAll()) if (name === 'nf_mode' || /^sb-[\w-]+-auth-token/.test(name)) res.cookies.delete(name);
  return res;
}
