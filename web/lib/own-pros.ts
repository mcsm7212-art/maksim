import 'server-only';
import { atLeast, jobPrice, ownOffered } from '@/components/ProCard';
import { canTakeJob, usd, type Service } from './catalog';
import { listPros } from './data';
import { justTrade, ownDoes, ownFit } from './find-own';
import { ownIds } from './names-index';
import { tradeJob } from './trade-job';
import { nobodyFor } from './who-asked';
import type { OwnJob, Pro } from './types';

/** A pro found by the trade or by a job in their own words; `job`: that own job, null when only the trade fits. */
export type OwnDoer = { p: Pro; job: OwnJob | null };
/** Pros whose own trade or own job the typed words name, or one of these jobs of the site's list. `svc`: the client chose this
 *  job; then only those who do not list it already (they are in its list) and may take it by the license rule. Pros the client
 *  hid are for the page to leave out. */
export async function ownPros(typed: string, jobs: Service[], svc?: Service): Promise<OwnDoer[]> {
  const ids = await ownIds(typed, jobs); if (!ids.length) return [];
  const other = nobodyFor(typed); // (work that is not in the list at all: the job its words resemble says nothing about them)
  return (await listPros({ ids })).flatMap((p) => {
    const mine = ownOffered(p), own = { trade: p.trade === 'other' ? p.customTrade : null, jobs: mine.map((c) => c.name) }, means = tradeJob(own.trade);
    // The words surely name a job of the list, and it has nothing to do with this trade: one word had another meaning
    // («ventilador de techo» is a ceiling fan, no work for a roofer). Not when they name this trade and nothing else: "plaster repair" is a drywall job in the
    // list, and a plasterer's work all the same.
    const said = typed.trim() ? ownFit(typed.slice(0, 80), own) : undefined, stray = said === null && jobs.length > 0 && !other && !justTrade(typed.slice(0, 80), own.trade) && jobs.every((j) => j.id !== means && ownFit(j.name, own) === undefined);
    const hit = [stray ? undefined : said, ...jobs.map((j) => { const d = ownDoes(j.name, own); return d === undefined && j.id === means ? null : d; })].find((x) => x !== undefined); if (hit === undefined) return [];
    const job = mine.find((c) => c.name === hit) ?? null;
    if (svc && (p.services.some((x) => x.id === svc.id) || !canTakeJob(p, svc, atLeast(p, job?.price ?? null, null) ?? jobPrice(p, svc.id)))) return [];
    return [{ p, job }];
  });
}
/** Why a company is there, first on its card: the technician's own job and its price ("Chimney cleaning · $180"). */
export function ownSay({ p, job }: OwnDoer): string[] {
  if (!job) return [];
  const v = atLeast(p, job.price, null); return [v != null ? `${job.name} · ${usd(v)}` : job.name];
}
