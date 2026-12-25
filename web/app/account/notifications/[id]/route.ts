import { NextResponse, type NextRequest } from 'next/server';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

// A tap on a notification: it counts as read and its page opens. Only the person's own notifications are found
// (row rules), and only a page of this site is opened.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const back = new URL('/account/notifications', req.url);
  if (!isLive() || !/^\d{1,18}$/.test(id)) return NextResponse.redirect(back, 303);
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=/account/notifications`, req.url), 303);
  const { data: n } = await sb.from('notifications').select('id, link, read_at').eq('id', id).eq('user_id', user.id).maybeSingle();
  // the note is gone (a newer one of its kind took its place), or its page is: the list says so
  back.searchParams.set('gone', '1');
  if (!n) return NextResponse.redirect(back, 303);
  if (!n.read_at) await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id).eq('user_id', user.id);
  const link = typeof n.link === 'string' && /^\/(?!\/)[A-Za-z0-9/_#?=&.%-]*$/.test(n.link) ? new URL(n.link, req.url) : back;
  const res = NextResponse.redirect(link, 303);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}
