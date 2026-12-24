/**
 * The order of a list of companies and pros. The owner's rule (24 Dec 2026): a good reputation first, then the nearest;
 * the client can put the nearest, the soonest or the cheapest first instead. Places are never sold: nothing here knows
 * who pays, who is online or who joined earlier. Pure and shared by the page and the tests.
 */
import { showStars } from './levels';
import type { Sort } from './discovery';

export type Standing = { rating: number | null; reviewCount: number; counted?: number; /** the careful rating (0077): few reviews pull it to 4.2 */ rankScore?: number | null;
  /** The profile is new and NovaFides has not checked it yet. */ unchecked?: boolean };
/** The average as the card shows it (4.46 is "4.5"), or null while there are too few reviews to show stars. */
export const shownStars = (s: Standing): number | null => (showStars(s) ? Number(s.rating!.toFixed(1)) : null);
/** The reputation, in four steps. 3: well rated (stars are shown, 4.5 or more). 2: checked, with no reviews yet or an
 *  average rating. 1: not checked by NovaFides yet, whatever the reviews say. 0: badly rated (under 4.0, or the very first
 *  reviews are bad). So a new checked pro stands above a badly rated one and below a proven one. */
export function step(s: Standing): 0 | 1 | 2 | 3 {
  const a = shownStars(s); const bad = a != null ? a < 4 : (s.rankScore ?? 4.2) < 3.8;
  return bad ? 0 : s.unchecked ? 1 : a != null && a >= 4.5 ? 3 : 2;
}

export type Ranked = Standing & {
  id: string; demo: boolean; /** taking jobs now */ open: boolean;
  /** Comes to the client's place: the pro's area covers it, or is not drawn and the pro is within 25 miles, or no place was given. */ comes: boolean;
  mi: number | null; /** the first free time shown (ms) */ soon: number | null;
  /** The pro's own price for the job, not below their smallest job; null when the pro set none. */ price: number | null;
  reply: number | null; jobs: number; similar: number;
};
/** The pro's area covers the place (true), does not (false), or is not drawn (null). */
export const comesTo = (cov: boolean | null, mi: number | null, place: boolean) => !place || cov === true || (cov === null && (mi == null || mi <= 25));

type Cmp = (a: Ranked, b: Ranked) => number;
/** Smaller first; an unknown number goes last. */
const up = (f: (r: Ranked) => number | null): Cmp => (a, b) => { const x = f(a), y = f(b); return x === y ? 0 : x == null ? 1 : y == null ? -1 : x - y; };
const mile = (r: Ranked) => (r.mi == null ? null : Math.round(r.mi));
const careful = (r: Ranked) => r.rankScore ?? 4.2;
/** Equal in everything: the turn changes every day, so nobody is first for good. */
const turn = (id: string, day: string) => { let h = 2166136261; for (const c of `${day}:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

const FIRST: Record<Sort, Cmp> = {
  best: () => 0, near: up(mile), soon: up((r) => r.soon), price: up((r) => r.price),
  // Pros whose stars show come first, so a pro with one happy review never tops rated ones.
  rating: (a, b) => Number(showStars(b)) - Number(showStars(a)) || careful(b) - careful(a),
  fast: up((r) => r.reply), jobs: (a, b) => b.jobs - a.jobs, similar: (a, b) => b.similar - a.similar,
};
/** In every order: real pros before demo profiles, those taking jobs before paused ones, those who come to the client's
 *  place before the rest; then the client's choice; then the reputation, the distance and the exact rating. */
export function inOrder(sort: Sort, day: string): Cmp {
  const first = FIRST[sort];
  return (a, b) => Number(a.demo) - Number(b.demo) || Number(b.open) - Number(a.open) || Number(b.comes) - Number(a.comes) || first(a, b)
    || step(b) - step(a) || up(mile)(a, b) || careful(b) - careful(a) || up((r) => r.soon)(a, b) || turn(a.id, day) - turn(b.id, day);
}
