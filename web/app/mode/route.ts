import { NextResponse } from 'next/server';
import { getMe } from '@/lib/auth';
import { workKind } from '@/lib/mode';

// POST only (a link prefetch must never flip the mode). to=hire | work
export async function POST(req: Request) {
  const f = await req.formData();
  const hire = f.get('to') === 'hire';
  const me = await getMe();
  const work = me ? workKind(me) : null;
  const section = String(f.get('section') ?? '');
  const task = me?.pro && ['first-steps', 'check', 'work-photos'].includes(section);
  const dest = hire || !work ? '/' : task ? `/account#${section}` : work === 'company' ? '/business' : '/account';
  const res = NextResponse.redirect(new URL(dest, req.url), 303);
  res.cookies.set('nf_mode', hire ? 'hire' : 'work', { path: '/', maxAge: 31536000, sameSite: 'lax' });
  return res;
}
