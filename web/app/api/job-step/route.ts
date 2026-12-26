import { revalidatePath } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';
import { getMe } from '@/lib/auth';
import { LOST_PRESS, refused } from '@/lib/lost';
import { jobStepError, lateError, PRESSED, STEP_KEPT_MS } from '@/lib/orders';
import { agreedSum } from '@/lib/quote-say';
import { extra } from '@/lib/read';
import { sameSite } from '@/lib/same-site';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

const no = (error: string, status: number) => NextResponse.json({ error }, { status });
const uuid = (x: unknown) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(x ?? '')) ? String(x) : undefined);
const moment = (x: unknown) => (/^\d{4}-\d{2}-\d{2}T[\d:.+Z-]{5,30}$/.test(String(x ?? '')) && !Number.isNaN(Date.parse(String(x))) ? String(x) : undefined);

/**
 * A step of the pro's job from the step button (On my way with its minutes, Start work, Job done), "Running late", and the
 * sum agreed in person, which goes to the client as a quote before the work starts.
 * The button waits a few seconds for "Undo" first and, if the pro leaves the page meanwhile, sends it as the page
 * closes (fetch keepalive), so it is a plain POST and not a form action. Only from the site's own pages.
 */
export async function POST(req: NextRequest) {
  if (!sameSite(req.headers)) return no('not allowed', 403);
  if (!isLive()) return no('Demo mode: nothing was saved. Connect the database to accept real sign-ups.', 400);
  const me = await getMe(); if (!me) return no('Your sign-in has ended. Sign in again, then try once more.', 401);
  let b: { id?: unknown; to?: unknown; eta?: unknown; kind?: unknown; minutes?: unknown; seen_pro?: unknown; seen_start?: unknown; sum?: unknown; key?: unknown; mine?: unknown; again?: unknown } = {};
  try { b = await req.json(); } catch { return no('bad request', 400); }
  const id = uuid(b.id); if (!id) return no('bad request', 400);
  const sb = await supabaseServer();
  if (b.kind === 'sum') {
    const r = await agreedSum(sb, id, String(b.sum ?? ''), String(b.key ?? ''), Array.isArray(b.mine) ? b.mine.map(uuid).filter((x) => x !== undefined) : []); if (r.error || !r.chat) return no(r.error ?? 'Could not send. Please try again.', r.lost ? 503 : 409);
    revalidatePath(`/orders/${id}`); revalidatePath(`/messages/${r.chat}`);
    return NextResponse.json({ ok: true, sum: r.sum });
  }
  let res: { data?: unknown; error: { message: string; code?: string } | null };
  // The technician and the time the page showed: a step from a page that is out of date changes nothing (0088), and neither a step nor
  // "running late" tells the client about a visit that has moved or gone to somebody else meanwhile (0109).
  const seen_pro = uuid(b.seen_pro), seen_start = moment(b.seen_start);
  if (b.kind === 'late') {
    res = await sb.rpc('job_running_late', { b_id: id, minutes: Math.round(Number(b.minutes)), seen_pro, seen_start });
  } else {
    const to = String(b.to ?? '');
    if (!PRESSED.includes(to)) return no('bad request', 400);
    // Sent again, so many ms after the press (lib/pressed.ts): the first one may have arrived after all, or a later step has followed it.
    const again = Math.max(0, Number(b.again) || 0);
    if (again) {
      const now = extra(await sb.from('bookings').select('status, eta_at').eq('id', id).maybeSingle());
      if (now && PRESSED.indexOf(now.status) >= PRESSED.indexOf(to)) return NextResponse.json({ ok: true, eta: now.eta_at ?? null });
      if (again > STEP_KEPT_MS) return no('It could not be sent in time, so nothing has changed. Press the button again if it is still right.', 409);
    }
    const eta = to === 'on_the_way' && b.eta != null ? Math.round(Number(b.eta) - again / 60e3) : null;
    res = await sb.rpc('set_booking_status', { b_id: id, new_status: to, seen_start: seen_start ?? null, eta_min: eta != null && again ? Math.max(5, eta) : eta, seen_pro });
  }
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account');
  if (res.error && !refused(res.error.code)) return no(LOST_PRESS, 503);
  if (res.error) return no(b.kind === 'late' ? lateError(res.error.message) : jobStepError(res.error.message), 409);
  // "On my way" pressed again after a lost answer changes nothing: the button then says which arrival time the client has.
  if (b.to === 'on_the_way' && b.kind !== 'late') res.data = extra(await sb.from('bookings').select('eta_at').eq('id', id).maybeSingle())?.eta_at;
  return NextResponse.json({ ok: true, eta: res.data ?? null });
}
