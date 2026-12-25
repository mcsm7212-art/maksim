// The search over the catalog: which jobs the words mean (the reading itself: lib/search.ts, the jobs: lib/catalog.ts).
// Apart from the catalog on purpose: the word tables are large, and a page that only needs the name or the price of a job
// must not carry them to the phone. In the browser: import() only, see components/SearchBox.tsx.
import { SERVICES, type Trade } from './catalog';
import { fixTypos, rank, rankExact } from './search';

const jobsOf = (trade?: Trade | null) => (trade ? SERVICES.filter((s) => s.trade === trade) : SERVICES);
/** `exact`: the words as typed, no typo fixing (the results page's "Search instead for"). */
export function searchRanked(query: string, trade?: Trade | null, limit = 8, exact = false) {
  return (exact ? rankExact : rank)(jobsOf(trade), query).slice(0, limit);
}
/** The words the search used instead of a typo ("leek" → "leak"), or null: the results page says "Showing results for". */
export function typoFix(query: string, trade?: Trade | null): string | null {
  return fixTypos(jobsOf(trade), query);
}
