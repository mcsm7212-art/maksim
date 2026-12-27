// A trade in a pro's own words and the site's list of jobs: "Locksmith" is the door locks, "House painter" the paint, "Baby proofing" the
// childproofing. The name of the trade is read as the search reads the words of a client, so nobody keeps a list of pairs by hand.
import { searchRanked, typoFix } from './find-jobs';
import { confident } from './search';
import { nobodyFor, whoAsked } from './who-asked';

const read = new Map<string, string | null>();
/** The job of the site's list (its id) that the name of this trade surely means; null: none, or it may be several. */
export function tradeJob(trade: string | null | undefined): string | null {
  const t = (trade ?? '').trim(); if (!t) return null;
  const had = read.get(t); if (had !== undefined) return had;
  const r = searchRanked(t, null, 7), id = r.length > 0 && confident(r) && !typoFix(t, null) && !whoAsked(t) && !nobodyFor(t) ? r[0].s.id : null;
  if (read.size > 2000) read.clear();
  read.set(t, id); return id;
}
