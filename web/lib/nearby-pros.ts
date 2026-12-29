import 'server-only';
import type { Me } from './auth';
import { canTakeJob, type Service } from './catalog';
import { covers, miles, proPoint } from './geo';
import type { OwnDoer } from './own-pros';
import { leastCost, takesVisits } from './pro-price';
import { comesTo } from './rank';
import type { Pro } from './types';

type Point = { lat: number; lng: number };

/** The house preview and the list it opens must agree on *people*, even when several work for one firm.
 * Use the same catalog and own-job sources as /search. listSaves() includes blocked people. The area's
 * outline wins over distance; only a pro with no outline falls back to the search's distance rule.
 * This is eligibility for a request, not a promise of an opening on a particular day. */
export function nearbyPros(
  svc: Service, here: Point, me: Me | null, saves: ReadonlyMap<string, string>, offered: Pro[], other: OwnDoer[],
) {
  const seen = new Set<string>();
  const eligible = (p: Pro, price: number | null | undefined) => {
    if (seen.has(p.id) || p.closed || p.isDemo || p.company?.isDemo || !takesVisits(p) || p.servicesOff?.includes(svc.id)) return false;
    if (saves.get(p.id) === 'hidden' || me?.id === p.id || me?.companies.some((c) => c.id === p.company?.id)) return false;
    if (!canTakeJob(p, svc, leastCost(p, svc, price))) return false;
    const cov = covers(p, here), from = cov == null ? proPoint(p) : null;
    if (!comesTo(cov, from && miles(here, from), true)) return false;
    seen.add(p.id);
    return true;
  };
  const catalog = offered.filter((p) => {
    const job = p.services.find((s) => s.id === svc.id);
    return job && eligible(p, job.price);
  });
  // ownPros() has already matched the actual job names. A pro listing both stands once, at the catalog price.
  const own = other.filter(({ p, job }) => eligible(p, job?.price));
  return { catalog, own, count: seen.size };
}
