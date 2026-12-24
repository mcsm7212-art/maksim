// The note a client sees when they ask the pro they already found for one more job this pro may not take: found for a
// toilet (under $1,000, no permit), then "and change the water heater too". It never blocks anything: the words are only
// a guess ("Looks like …"), and the hard stop is the booking rule (migration 0078).
import { canTakeJob, SERVICES, type Service, type Trade } from './catalog';
import { asksNew, rank } from './search';

/** `prices`: the pro's own prices by job id (the smallest job counted), as the license rule reads them. */
export type Asked = { trade: Trade; license?: string | null; minJob?: number | null; prices?: Record<string, number> };

/** The license rule of the search list for this pro and job: own price or else the usual one, never under the smallest job. */
export const proMayTake = (p: Asked, s: Service) => canTakeJob(p, s, p.prices?.[s.id] ?? null) && ((p.minJob ?? 0) < 1000 || (p.trade !== 'handyman' && Boolean(p.license)));

// One wish at a time: "fix the toilet and change the water heater" is read in two parts.
const PARTS = /[.!?;,\n]+|\s+(?:and|also|plus|then|и|а|ещё|еще|также|заодно|плюс|y|e|además|ademas|también|tambien)\s+/iu;
// "I shut off the water at the meter" names a thing and asks for nothing.
const DONE = /(shut|turned|switched)\s+(it\s+)?off|\bclosed\b|выключил|перекры|закры|отключил|\b(cerr[eé]|apagu[eé]|cort[eé])\b/iu;

/** The job these words clearly ask for when this pro may not take it, else null. */
export function askedBeyond(words: string, pro: Asked): Service | null {
  if (pro.license && pro.trade !== 'handyman') return null;
  for (const part of words.slice(0, 2000).split(PARTS)) {
    if (part.trim().length < 4) continue;
    const hits = rank(SERVICES, part).slice(0, 6); const top = hits[0];
    if (!top || top.score < 6 || proMayTake(pro, top.s)) continue;
    const wants = asksNew(part); if (!wants && DONE.test(part)) continue;
    // Another job just as likely, which this pro may take ("water heater": repair or replace?): no note unless the words
    // ask for a new one.
    if (hits.some((h) => h !== top && h.score >= (wants ? 1 : 0.7) * top.score && proMayTake(pro, h.s))) continue;
    return top.s;
  }
  return null;
}
