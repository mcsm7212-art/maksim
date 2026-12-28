import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { listPros } from '@/lib/data';
import { listSaves } from '@/lib/list-saves';
import { getLoc } from '@/lib/loc';
import { nearbyPros } from '@/lib/nearby-pros';
import { ownPros } from '@/lib/own-pros';
import { isLive } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

type Reason = 'ok' | 'location' | 'outside' | 'demo' | 'unavailable';

/** A private preview, specific to this visitor's area, hidden profiles and company membership.
 * Skip calendars, reviews of the whole company, and rendering search results until the visitor asks. */
export async function GET(req: Request) {
  let location: string | null = null, loc: string | null = null;
  const answer = (reason: Reason, count: number | null = null, status = 200) =>
    Response.json({ count, location, loc, reason }, { status, headers: { 'Cache-Control': 'private, no-store' } });
  try {
    const q = new URL(req.url).searchParams;
    const svc = serviceById(q.get('svc') ?? '');
    if (!svc) return answer('unavailable', null, 400);
    const point = await getLoc(q.get('loc'));
    if (point.pt && point.city) {
      location = point.city;
      loc = point.zip ?? point.city;
    }
    if (!isLive()) return answer('demo');
    if (!point.pt || !loc) return answer('location');
    if (point.far) return answer('outside');
    const [me, saves, offered, own] = await Promise.all([
      getMe(), listSaves(), listPros({ serviceId: svc.id }), ownPros('', [svc], svc),
    ]);
    return answer('ok', nearbyPros(svc, point.pt, me, saves, offered, own).count);
  } catch {
    // A failed database read is not evidence that nobody works here.
    return answer('unavailable', null, 503);
  }
}
