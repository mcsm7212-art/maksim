import { marketMid, perPiece, roundPrice, serviceById, type Service } from './catalog';

/** The number that stands for the pro's own price `v` of this job: a $129 job from a pro whose smallest job is $300 is $300.
 *  A price per hour or per piece stays as the pro set it (`perPiece`). `serviceId`: null for a job in the pro's own words.
 *  The one rule for every page and for the preview in the pro's form (it runs in the browser, so no server file here). */
export const atLeast = (pro: { minJob?: number | null }, v: number | null, serviceId: string | null): number | null => (v == null ? null : perPiece(serviceById(serviceId ?? '')) ? v : Math.max(v, pro.minJob ?? 0));
/** What this job of the site's list costs at least with the pro, for the license rule ($1,000 or more) and to compare prices: the
 *  price they set, or the usual one of the area (rounded) when they set none, and never under their smallest job, so a high
 *  minimum cannot slip past the rule. The pages and the preview in the pro's form ask the same. */
export const leastCost = (pro: { minJob?: number | null }, s: Service, set: number | null | undefined): number => Math.max(set ?? roundPrice(marketMid(s)), pro.minJob ?? 0);
/** A smallest job of $1,000 or more and no CSLB license that counts: in California there is no job this pro may take, and the
 *  database refuses every request. Such a smallest job cannot be saved without a license, but a license can run out later. */
export const minBars = (pro: { minJob?: number | null; trade: string; license?: string | null }): boolean => (pro.minJob ?? 0) >= 1000 && (pro.trade === 'handyman' || !pro.license);
/** The same in words, for the client and for the pro ({sum}: the smallest job). */
export const MIN_WHY = '{name}’s smallest job is {sum}, and in California a job of $1,000 or more needs a CSLB contractor license. {name} has no license, so they cannot be booked right now.';
export const MIN_OWN = 'Clients can write to you, but cannot book you: your smallest job is {sum}, and without a checked CSLB license every job must stay under $1,000.';
/** Whether a client can ask this pro for a visit now: they take new jobs, and there is a job they may take. */
export const takesVisits = (pro: { accepting: boolean; minJob?: number | null; trade: string; license?: string | null }): boolean => pro.accepting && !minBars(pro);
