import { revalidatePath } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';
import { getMe } from '@/lib/auth';
import { jobStepError, lateError } from '@/lib/orders';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

const no = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * A step of the pro's job from the step button (On my way with its minutes, Start work, Job done), and "Running late".
 * The button waits a few seconds for "Undo" first and, if the pro leaves the page meanwhile, sends it as the page
 * closes (fetch keepalive), so it is a plain POST and not a form action. Only from the site's own pages.
 */
export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin'); const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  let same = false; try { same = Boolean(origin && host && new URL(origin).host === host); } catch { same = false; }
  if (!same) return no('not allowed', 403);
  if (!isLive()) return no('Demo mode: nothing was saved. Connect the database to accept real sign-ups.', 400);
  const me = await getMe(); if (!me) return no('Your sign-in has ended. Sign in again, then try once more.', 401);
  let b: { id?: unknown; to?: unknown; eta?: unknown; kind?: unknown; minutes?: unknown; seen_pro?: unknown } = {};
  try { b = await req.json(); } catch { return no('bad request', 400); }
  const id = String(b.id ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return no('bad request', 400);
  const sb = await supabaseServer();
  let res: { data?: unknown; error: { message: string } | null };
  if (b.kind === 'late') {
    res = await sb.rpc('job_running_late', { b_id: id, minutes: Math.round(Number(b.minutes)) });
  } else {
    const to = String(b.to ?? '');
    if (!['on_the_way', 'in_progress', 'done'].includes(to)) return no('bad request', 400);
    const eta = to === 'on_the_way' && b.eta != null ? Math.round(Number(b.eta)) : null;
    // the technician the office's page showed: a step from a page that is out of date changes nothing (0088)
    const shown = String(b.seen_pro ?? '');
    res = await sb.rpc('set_booking_status', { b_id: id, new_status: to, seen_start: null, eta_min: eta,
      ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shown) ? { seen_pro: shown } : {}) });
  }
  revalidatePath(`/orders/${id}`); revalidatePath('/orders'); revalidatePath('/account');
  if (res.error) return no(b.kind === 'late' ? lateError(res.error.message) : jobStepError(res.error.message), 409);
  return NextResponse.json({ ok: true, eta: res.data ?? null });
}
