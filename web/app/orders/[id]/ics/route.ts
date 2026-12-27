import { getMe } from '@/lib/auth';
import { getLang } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { calendarEnd } from '@/lib/office-free';
import { agreedLength } from '@/lib/visit-length';
import { buildFeed } from '@/lib/ics';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */
// "Add to calendar" for one confirmed visit: a single event in UTC with a fixed UID, so adding it again updates it.
// Only the client and the pro (or office) of the order can read it, as they can read the order itself.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  // Pressed on a page that is out of date (signed out meanwhile, the visit cancelled or over): the person comes to the sign-in
  // or to the order itself, which says what happened, and not to a white page with two English words.
  const back = (path: string) => Response.redirect(new URL(path, req.url), 303);
  const me = await getMe(); if (!me) return back(`/login?next=/orders/${id}`);
  const sb = await supabaseServer();
  const { data: b } = await sb.from('bookings').select('id, client_id, client_name, status, starts_at, hours, address, ' + JOB_NAME_COLS + ', agreed:quotes!bookings_quote_fk(hours), records:booking_events(type, created_at), pro:pros!bookings_pro_id_fkey(display_name), company:companies(name)').eq('id', id).maybeSingle();
  const o = b as any;
  if (!o || !o.starts_at || !['confirmed', 'on_the_way', 'in_progress'].includes(o.status)) return back(`/orders/${id}`);
  const client = o.client_id === me.id; const lang = await getLang(); const tr = makeT(lang);
  const site = new URL(req.url).origin;
  const who = client ? (o.pro?.display_name ?? o.company?.name ?? '') : (o.client_name ?? '');
  const ics = buildFeed('NovaFides', [{
    uid: o.id, // the same as in the pro's subscribed calendar (api/cal): one visit is one event
    start: new Date(o.starts_at),
    end: calendarEnd(o.starts_at, client ? agreedLength(o.hours, o.agreed?.hours, o.records) : o.hours),
    summary: `NovaFides: ${jobName(o, lang, tr('Estimate visit'))}${who ? ` · ${who}` : ''}`,
    location: o.address ?? undefined,
    description: `${client ? `${tr('The pro arrives at the start time (Bay Area time).')} ` : ''}${site}/orders/${o.id}`,
    status: 'CONFIRMED',
  }]);
  return new Response(ics, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, no-store', 'content-disposition': 'attachment; filename="novafides-visit.ics"' } });
}
