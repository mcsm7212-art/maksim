import { NextResponse } from 'next/server';
import { getMe } from '@/lib/auth';
import { available, navKind, roleHome, workKind } from '@/lib/mode';
import { safePath } from '@/lib/safe-path';

// Never switch on a link prefetch. A removed membership cannot be selected from a stale tab.
export async function POST(req: Request) {
  const me = await getMe();
  const go = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  if (!me) return go('/login');
  const f = await req.formData(), to = f.get('to'), section = String(f.get('section') ?? '');
  const task = me.pro && ['first-steps', 'check', 'work-photos'].includes(section);
  const kind = to === 'hire' ? 'client' : to === 'work' ? (task ? 'pro' : workKind(me)) : to;
  if ((kind !== 'client' && kind !== 'pro' && kind !== 'company') || !available(me, kind)) {
    return go((await navKind(me)) === 'company' ? '/business' : '/account');
  }
  const fallback = kind === 'pro' && task ? `/account#${section}` : roleHome[kind];
  const res = go(safePath(String(f.get('back') ?? ''), fallback));
  res.cookies.set('nf_mode', kind === 'client' ? 'hire' : kind, { path: '/', maxAge: 31536000, sameSite: 'lax' });
  return res;
}
