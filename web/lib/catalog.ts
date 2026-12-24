// Service catalog, shared by the server and the browser. Source: data/services.json (copied by scripts/sync-catalog.mjs).
import raw from './services.json';
import esRaw from './services-es.json';
import { fixTypos, rank, rankExact } from './search';

// 'other' = a pro's own trade (its name is in pros.custom_trade); it has no catalog and is never offered as a filter.
export type Trade = 'plumbing' | 'electrical' | 'handyman' | 'construction' | 'other';
export type Tier = 'economy' | 'standard' | 'premium';

export interface Service {
  id: string; trade: Trade; group: string; groupRu: string; groupEs: string; name: string; ru: string; es: string;
  lo: number; hi: number; unit: string; permit: boolean; emergency: boolean; handymanOk: boolean;
}

type Item = [string, string, number, number, string?, string?];
interface Raw {
  meta: { tiers: Record<Tier, { name: string; ru: string; multiplier: number }> };
  trades: { id: Trade; name: string; ru: string; license: string; groups: { name: string; ru: string; items: Item[] }[] }[];
}
const CAT = raw as unknown as Raw;
const ES = esRaw as { groups: Record<string, string>; services: Record<string, string> };

// Must match scripts/gen-seed.mjs so ids line up with the database.
export const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const SERVICES: Service[] = [];
{
  const seen = new Set<string>();
  for (const t of CAT.trades) for (const g of t.groups) for (const [name, ru, lo, hi, unit, flags = ''] of g.items) {
    let id = slugify(name); if (seen.has(id)) id = `${t.id}-${id}`; seen.add(id);
    SERVICES.push({ id, trade: t.id, group: g.name, groupRu: g.ru, groupEs: ES.groups[g.name] ?? g.name, name, ru, es: ES.services[name] ?? name, lo, hi, unit: unit || 'job',
      permit: flags.includes('P'), emergency: flags.includes('E'), handymanOk: flags.includes('H') });
  }
}
export const serviceById = (id: string) => SERVICES.find((s) => s.id === id);
export const GROUPS = CAT.trades.map((t) => ({ trade: t.id, groups: t.groups.map((g) => g.name) }));

export const TIERS: Record<Tier, { name: string; multiplier: number; blurb: string }> = {
  economy: { name: 'Economy', multiplier: CAT.meta.tiers.economy.multiplier, blurb: 'Newer licensed pro, solid work, best price.' },
  standard: { name: 'Standard', multiplier: CAT.meta.tiers.standard.multiplier, blurb: 'Experienced pro, shoe covers, tidy cleanup.' },
  premium: { name: 'Premium', multiplier: CAT.meta.tiers.premium.multiplier, blurb: 'Top-rated pro, clean uniform, floor protection, full cleanup, photo report.' },
};
export const TIER_KEYS: Tier[] = ['economy', 'standard', 'premium'];

export const TRADES: Record<Trade, { name: string; license: string; icon: string; blurb: string }> = {
  plumbing: { name: 'Plumbing', license: 'C-36', icon: 'drop', blurb: 'Leaks, drains, water heaters, toilets, gas lines.' },
  electrical: { name: 'Electrical', license: 'C-10', icon: 'bolt', blurb: 'Outlets, panels, lighting, EV chargers.' },
  handyman: { name: 'Handyman', license: '', icon: 'tool', blurb: 'Mounting, assembly, drywall, doors. Jobs under $1,000.' },
  construction: { name: 'Construction', license: 'B', icon: 'build', blurb: 'Remodels, additions, ADUs, decks, foundations.' },
  other: { name: 'Other trade', license: '', icon: 'tool', blurb: 'A trade that is not in the list.' },
};
/** The four trades everyone can pick and filter by (not 'other'). */
export const TRADE_KEYS: Trade[] = ['plumbing', 'electrical', 'handyman', 'construction'];
/** The trade name to show for a pro: their own trade name, or the standard one. */
export const tradeLabel = (p: { trade: Trade; customTrade?: string | null }) => (p.trade === 'other' && p.customTrade ? p.customTrade : TRADES[p.trade]?.name ?? '');

export const roundPrice = (n: number) => (n < 200 ? Math.round(n / 5) * 5 : n < 2000 ? Math.round(n / 10) * 10 : Math.round(n / 50) * 50);
export const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const marketMid = (s: Service) => (s.lo + s.hi) / 2;
/** What a price is for when it is not for the whole job: "$85 per hour" (words to translate), else null. */
export const priceUnit = (s?: Service): string | null => (!s || s.unit === 'job' ? null : s.unit === 'visit' ? 'per visit' : s.unit === 'per device' ? 'each' : s.unit);
/** The price is for an hour or for one piece ("$80 per hour", "$150 each"), not for the whole job. The pro's smallest job is then said
 *  beside it and never stands in its place: a smallest job of $200 does not make an hour cost $200. */
export const perPiece = (s?: Service): boolean => Boolean(s) && s!.unit !== 'job' && s!.unit !== 'visit';
/** California: a CSLB license is needed when the job (labor + materials) is $1,000 or more, or needs a permit. Uses the pro's own price; the market average if none is set. */
export const licenseNeeded = (s: Service, price?: number | null) => s.permit || (price && price > 0 ? price : marketMid(s)) >= 1000;
/** Can this pro take the job? A CSLB license in a licensed trade (not handyman) covers it; without one only jobs under $1,000 with no permit. Same rule as search. */
export const canTakeJob = (p: { trade: Trade; license?: string | null }, s: Service, price?: number | null) => (p.trade !== 'handyman' && Boolean(p.license)) || !licenseNeeded(s, price);
/** Why a work photo's job needs a CSLB license: a permit (the photo says one was pulled, or the job type always needs one),
 *  its price ($1,000+), or — when the photo has no price — the usual price of that kind of job. */
export type LicenseWhy = 'permit' | 'price' | 'usual';
export const licenseReason = (ph: { permit?: boolean | null; price?: number | null }, s?: Service | null): LicenseWhy | null =>
  ph.permit || s?.permit ? 'permit' : !photoNeedsLicense(ph, s) ? null : ph.price && ph.price > 0 ? 'price' : 'usual';
/** The license note for a client, by reason ({name} = the pro, or "This pro"). */
export const LICENSE_WHY: Record<LicenseWhy, string> = {
  permit: 'This job needs a city permit, and with a permit California requires a CSLB contractor license. This pro has no license, so it cannot be booked with them.',
  price: 'This job costs $1,000 or more (labor and materials), and in California that needs a CSLB contractor license. This pro has no license, so it cannot be booked with them.',
  usual: 'This kind of job usually costs $1,000 or more (labor and materials), and in California that needs a CSLB contractor license. This pro has no license, so it cannot be booked with them.',
};
/** A work photo shows a job that needs a CSLB license: a permit was pulled, or the job (its own price, else the typical one) is $1,000 or more. */
export const photoNeedsLicense = (ph: { permit?: boolean | null; price?: number | null }, s?: Service | null) =>
  Boolean(ph.permit) || (s ? licenseNeeded(s, ph.price) : (ph.price ?? 0) >= 1000);


export function searchServices(query: string, trade?: Trade | null, limit = 8): Service[] {
  return rank(SERVICES.filter((s) => !trade || s.trade === trade), query).slice(0, limit).map((h) => h.s);
}
/** `exact`: the words as typed, no typo fixing (the results page's "Search instead for"). */
export function searchRanked(query: string, trade?: Trade | null, limit = 8, exact = false) {
  return (exact ? rankExact : rank)(SERVICES.filter((s) => !trade || s.trade === trade), query).slice(0, limit);
}
/** The words the search used instead of a typo ("leek" → "leak"), or null: the results page says "Showing results for". */
export function typoFix(query: string, trade?: Trade | null): string | null {
  return fixTypos(SERVICES.filter((s) => !trade || s.trade === trade), query);
}
