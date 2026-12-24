import 'server-only';
import { openSlots } from './data';
import { cslbNo } from './claims';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import type { Trade } from './catalog';
import type { Pro } from './types';

export type HomeCounts = { /** pros on call right now */ urgent: number; /** pros on the site right now */ online: number;
  /** independent pros and companies with an open time today, counted as the search list shows them */ today: number;
  /** trades with at least one real pro */ trades: Trade[] };

/**
 * The numbers of the home page. It shows no pros, so it does not load their profiles: one light query for who is here,
 * and the booked times of those who work today. Real pros only, never examples.
 */
export async function homeCounts(): Promise<HomeCounts> {
  const none: HomeCounts = { urgent: 0, online: 0, today: 0, trades: [] };
  if (!isLive()) return none;
  const sb = await supabaseServer();
  const { data, error } = await sb.from('pros')
    .select('id, slug, trade, status, accepting, paused_until, hide_paused, online_until, urgent_ok, company:companies(slug, status, license_no), availability_rules(weekday, start_time, end_time)')
    .in('status', ['verified', 'pending']).eq('is_demo', false).order('id').limit(1000);
  if (error) return none;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); const now = new Date();
  const rows = ((data ?? []) as any[]).map((p) => ({
    ...p, taking: p.accepting !== false || Boolean(p.paused_until && p.paused_until <= today), online: Boolean(p.online_until && new Date(p.online_until) > now),
    // One company is one line in the search list, however many of its technicians are free.
    key: p.status === 'verified' && p.company?.status === 'verified' && cslbNo(p.company.license_no) ? `c:${p.company.slug}` : `p:${p.id}`,
  })).filter((p) => p.taking || !p.hide_paused);
  const asPro = (p: any, busy: { start: string; end: string }[]) => ({
    slug: p.slug, accepting: p.taking, busy, availability: (p.availability_rules ?? []).map((a: any) => ({ weekday: a.weekday, start: a.start_time.slice(0, 5), end: a.end_time.slice(0, 5) })),
  }) as unknown as Pro;
  const works = rows.filter((p) => openSlots(asPro(p, []), 1).length > 0);
  let free: string[] = [];
  if (works.length) {
    const { data: busy, error: e } = await sb.rpc('pros_busy_ranges', { p_ids: works.map((p) => p.id) });
    const by = new Map(((busy ?? []) as { pro_id: string; ranges: [string, string][] | null }[]).map((r) => [r.pro_id, (r.ranges ?? []).map(([start, end]) => ({ start, end }))]));
    // Booked times that could not be read promise nothing: no number is shown.
    if (!e) free = works.filter((p) => openSlots(asPro(p, by.get(p.id) ?? []), 1).length > 0).map((p) => p.key);
  }
  return { urgent: rows.filter((p) => p.online && p.taking && p.urgent_ok).length, online: rows.filter((p) => p.online).length, today: new Set(free).size, trades: [...new Set(rows.map((p) => p.trade as Trade))] };
}
