import 'server-only';
import { atLeast, lowestOffer, proPrice } from '@/components/ProCard';
import { openSlots, type Score } from './data';
import { covers, miles, proPoint } from './geo';
import { takesVisits } from './pro-price';
import { comesTo, type Ranked } from './rank';
import type { Sort } from './search-ui';
import type { Company, Pro } from './types';

/** One person who may do the job, with what the list needs to know about them for this client. */
export type Cand = { p: Pro; /** miles, exact and rounded */ dr: number | null; d: number | null; cov: boolean | null; slots: string[]; shown: string | null;
  /** The pro's own price for the job (without a job: their lowest, and `ownJob` is the job it is for: its id in the site's list, or the pro's own words), and the number the card shows for it (atLeast). */ own: number | null; ownJob: string | null; price: number | null; jobs: number; fav: boolean };

type Place = { lat: number; lng: number } | null;
export function candidate(p: Pro, o: { pt: Place; svc?: string; fav: boolean; pick: (slots: string[]) => string | null }): Cand {
  const slots = openSlots(p, 7); const from = o.pt ? proPoint(p) : null; const dr = o.pt && from ? miles(o.pt, from) : null;
  const low = o.svc ? null : lowestOffer(p), own = o.svc ? proPrice(p, o.svc) : low?.set ?? null;
  // Sorted by the exact distance within the rules of lib/rank; only the card rounds it.
  return { p, dr, d: dr != null ? Math.round(dr) : null, cov: covers(p, o.pt), slots, shown: o.pick(slots), own, ownJob: low ? low.id ?? low.name : null, price: o.svc ? atLeast(p, own, o.svc) : low?.price ?? null,
    jobs: o.svc ? (p.services.find((x) => x.id === o.svc)?.jobs ?? 0) : p.jobs, fav: o.fav };
}

/** A line of the list: an independent pro, or a checked company with the technicians who fit the search. The distance and
 *  the free time of a line are always one person's: a company never shows the nearness of one technician with the free
 *  day of another. Its price is the lowest one a technician set ("from $150"), the same number as on the company's page. */
export type Line = Ranked & {
  key: string; kind: 'pro' | 'co'; /** the pro; for a company only the page's own use, never shown by name */ team: Cand[]; co: Company | null;
  /** Why this technician speaks for the company: the nearest, the first free or the cheapest (null: a pro, or a company of one). */ lead: 'near' | 'soon' | 'price' | null;
  d: number | null; cov: boolean | null; slots: string[]; shown: string | null; /** the price as that pro set it (`price`: not less than their smallest job) */ own: number | null; /** without a job searched: the job of that price (an id of the site's list, or the technician's own words) */ ownJob: string | null; /** the smallest job of the one with that price */ minJob: number | null; /** the fastest reply of the team, in minutes */ reply: number | null; jobs: number; fav: boolean; online: boolean; urgent: boolean; busyUnknown: boolean;
};
/** The house preview and its matching list show individual technicians, including teammates. */
export const personKey = (p: Pro) => `p:${p.id}`;
/** In ordinary search a checked company's verified technicians share one line. */
export const lineKey = (p: Pro) => (p.company?.license && !p.unchecked ? `c:${p.company.id}` : personKey(p));
export const isCompany = (key: string) => key.startsWith('c:');
/** How many lines these people make. */
export const countLines = (c: Cand[], keyOf = lineKey) => new Set(c.map((x) => keyOf(x.p))).size;

const min = (a: (number | null)[]) => { const v = a.filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
const up = (a: number | null, b: number | null) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : a - b);
const at = (x: string | null) => (x ? Date.parse(x) : null);
/** The technician whose offer the company's line shows: in the order "Soonest" the first free, in "Lowest price" the
 *  cheapest, else the nearest; of equals, one with a price of their own. */
const leader = (team: Cand[], by: 'near' | 'soon' | 'price') => {
  const near = (a: Cand, b: Cand) => up(a.d, b.d), soon = (a: Cand, b: Cand) => up(at(a.shown), at(b.shown)), price = (a: Cand, b: Cand) => up(a.price, b.price);
  const has = (a: Cand, b: Cand) => Number(b.price != null) - Number(a.price != null);
  const steps = by === 'soon' ? [soon, near, has, price] : by === 'price' ? [price, near, soon] : [near, has, soon, price];
  return [...team].sort((a, b) => { for (const f of steps) { const x = f(a, b); if (x) return x; } return a.p.id < b.p.id ? -1 : 1; })[0];
};
export function toLines(cands: Cand[], scores: Map<string, Score>, o: { place: boolean; sort?: Sort; keyOf?: typeof lineKey }): Line[] {
  const by = new Map<string, Cand[]>();
  for (const c of cands) { const k = (o.keyOf ?? lineKey)(c.p); by.set(k, [...(by.get(k) ?? []), c]); }
  const lead = o.sort === 'soon' || o.sort === 'price' ? o.sort : 'near';
  return [...by].map(([key, all]) => {
    // A company with somebody free to take jobs is judged by those people, not by a paused colleague.
    const active = all.filter((c) => takesVisits(c.p)); const team = active.length ? active : all; const co = isCompany(key) ? team[0].p.company : null;
    const sc = co ? scores.get(co.id) : undefined;
    // One of those who come to the client; if nobody does, one of the rest.
    const goes = team.filter((c) => comesTo(c.cov, c.dr, o.place)), from = goes.length ? goes : team; const one = leader(from, lead), low = leader(from, 'price');
    const who = co ? { rating: sc?.rating ?? null, reviewCount: sc?.reviewCount ?? 0, counted: sc?.counted ?? 0, rankScore: sc?.counted ? (3 * 4.2 + (sc.rating ?? 0) * sc.counted) / (3 + sc.counted) : null }
      : { rating: one.p.rating, reviewCount: one.p.reviewCount, counted: one.p.counted, rankScore: one.p.rankScore, unchecked: Boolean(one.p.unchecked) };
    return { key, id: key, kind: co ? 'co' as const : 'pro' as const, team, co, lead: !co || team.length < 2 ? null : (lead === 'soon' && !one.shown) || (lead === 'price' && one.price == null) ? 'near' : lead, ...who, demo: team.every((c) => c.p.isDemo), open: active.length > 0, comes: goes.length > 0,
      mi: one.dr, d: one.d, cov: one.cov, slots: one.slots, shown: one.shown, soon: at(one.shown), own: low.own, ownJob: low.ownJob, price: low.price, minJob: low.p.minJob || null, busyUnknown: !one.slots.length && Boolean(one.p.busyUnknown),
      reply: min(team.map((c) => c.p.responseMin)), jobs: team.reduce((n, c) => n + c.jobs, 0), fav: team.some((c) => c.fav),
      online: team.some((c) => c.p.online), urgent: team.some((c) => c.p.urgent) };
  });
}
