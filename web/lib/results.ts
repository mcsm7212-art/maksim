import 'server-only';
import { atLeast, lowestOwn, proPrice } from '@/components/ProCard';
import { openSlots, type Score } from './data';
import { covers, miles, proPoint } from './geo';
import { comesTo, type Ranked } from './rank';
import type { Company, Pro } from './types';

/** One person who may do the job, with what the list needs to know about them for this client. */
export type Cand = { p: Pro; /** miles, exact and rounded */ dr: number | null; d: number | null; cov: boolean | null; slots: string[]; shown: string | null;
  /** The pro's own price for the job (without a job: their lowest), and what a client pays at least by it. */ own: number | null; price: number | null; jobs: number; sim: number; fav: boolean };

type Place = { lat: number; lng: number } | null;
export function candidate(p: Pro, o: { pt: Place; svc?: string; sim: number; fav: boolean; pick: (slots: string[]) => string | null }): Cand {
  const slots = openSlots(p, 7); const from = o.pt ? proPoint(p) : null; const dr = o.pt && from ? miles(o.pt, from) : null;
  const own = o.svc ? proPrice(p, o.svc) : lowestOwn(p);
  // Sorted by the exact distance within the rules of lib/rank; only the card rounds it.
  return { p, dr, d: dr != null ? Math.round(dr) : null, cov: covers(p, o.pt), slots, shown: o.pick(slots), own, price: atLeast(p, own),
    jobs: o.svc ? (p.services.find((x) => x.id === o.svc)?.jobs ?? 0) : p.jobs, sim: o.sim, fav: o.fav };
}

/** A line of the list: an independent pro, or a checked company with the technicians who fit the search. */
export type Line = Ranked & {
  key: string; kind: 'pro' | 'co'; /** the pro; for a company only the page's own use, never shown by name */ team: Cand[]; co: Company | null;
  d: number | null; cov: boolean | null; slots: string[]; shown: string | null; own: number | null; /** the smallest job of the one with that price */ minJob: number | null; fav: boolean; online: boolean; urgent: boolean; busyUnknown: boolean;
};
/** Technicians of a checked company stand as one line, the company; everybody else for themselves (a technician not
 *  checked yet, or of a company still being checked, too). */
export const lineKey = (p: Pro) => (p.company?.license && !p.unchecked ? `c:${p.company.id}` : `p:${p.id}`);
export const isCompany = (key: string) => key.startsWith('c:');
/** How many lines these people make. */
export const countLines = (c: Cand[]) => new Set(c.map((x) => lineKey(x.p))).size;

const min = (a: (number | null)[]) => { const v = a.filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
export function toLines(cands: Cand[], scores: Map<string, Score>, o: { place: boolean; pick: (slots: string[]) => string | null }): Line[] {
  const by = new Map<string, Cand[]>();
  for (const c of cands) { const k = lineKey(c.p); by.set(k, [...(by.get(k) ?? []), c]); }
  return [...by].map(([key, all]) => {
    // A company with somebody free to take jobs is judged by those people, not by a paused colleague.
    const active = all.filter((c) => c.p.accepting); const team = active.length ? active : all; const one = team[0].p; const co = isCompany(key) ? one.company : null;
    const sc = co ? scores.get(co.id) : undefined;
    const slots = team.length === 1 ? team[0].slots : [...new Set(team.flatMap((c) => c.slots))].sort(); const shown = o.pick(slots);
    const cov = team.some((c) => c.cov === true) ? true : team.some((c) => c.cov === null) ? null : false;
    // The distance of the nearest one who comes to the client; if nobody does, of the nearest one.
    const goes = team.filter((c) => comesTo(c.cov, c.dr, o.place)); const mi = min((goes.length ? goes : team).map((c) => c.dr));
    // The price a client pays least: the technician whose own price, not below their smallest job, is the lowest.
    const cheap = team.filter((c) => c.price != null).sort((a, b) => a.price! - b.price!)[0]; const least = min(team.map((c) => c.p.minJob ?? 0));
    const who = co ? { rating: sc?.rating ?? null, reviewCount: sc?.reviewCount ?? 0, counted: sc?.counted ?? 0, rankScore: sc?.counted ? (3 * 4.2 + (sc.rating ?? 0) * sc.counted) / (3 + sc.counted) : null }
      : { rating: one.rating, reviewCount: one.reviewCount, counted: one.counted, rankScore: one.rankScore, unchecked: Boolean(one.unchecked) };
    return { key, id: key, kind: co ? 'co' as const : 'pro' as const, team, co, ...who, demo: team.every((c) => c.p.isDemo), open: active.length > 0, comes: goes.length > 0,
      mi, d: mi != null ? Math.round(mi) : null, cov, slots, shown, soon: shown ? Date.parse(shown) : null, own: cheap?.own ?? null, price: cheap?.price ?? null, minJob: cheap ? cheap.p.minJob ?? null : least || null,
      reply: min(team.map((c) => c.p.responseMin)), jobs: team.reduce((n, c) => n + c.jobs, 0), similar: team.reduce((n, c) => n + c.sim, 0), fav: team.some((c) => c.fav),
      online: team.some((c) => c.p.online), urgent: team.some((c) => c.p.urgent), busyUnknown: !slots.length && team.some((c) => Boolean(c.p.busyUnknown)) };
  });
}
