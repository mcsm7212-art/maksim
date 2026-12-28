import { companyScores, withBusy } from '@/lib/data';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';
import { inOrder } from '@/lib/rank';
import { candidate, toLines, type Cand, type Line } from '@/lib/results';
import { pacificToday } from '@/lib/time';
import type { OwnJob, Pro } from '@/lib/types';
import CompanyCard from './CompanyCard';
import ProCard from './ProCard';

type Place = { lat: number; lng: number } | null;
const firstFree = (slots: string[]) => slots[0] ?? null;
/** The free times and the companies' ratings that the cards of these pros need, read once for the whole page. */
async function ready(pros: Pro[]) {
  return Promise.all([withBusy(pros), companyScores([...new Set(pros.flatMap((p) => (p.company ? [p.company.id] : [])))])]);
}

/**
 * The lists of pros outside the search (a job's page, a city's page, a photo's jobs), put together as the results page
 * does it: a company is one line for its whole team, a good reputation comes first, then the nearest to `pt`. Returns a
 * function, so a page with several lists (the trades of a city) reads the free times and the ratings only once.
 */
export async function linesFor(pros: Pro[], pt: Place): Promise<(o?: { svc?: string; keep?: (p: Pro) => boolean }) => Line[]> {
  const [free, scores] = await ready(pros); const order = inOrder('best', pacificToday());
  return ({ svc, keep = () => true } = {}) => toLines(free.filter(keep).map((p): Cand => candidate(p, { pt, svc, fav: false, pick: firstFree })), scores, { place: Boolean(pt) }).sort(order);
}

/** People one by one in the same order, each technician for themselves: a company's own team, or who is online now. */
export function inTurn(pros: Pro[], pt: Place): Pro[] {
  const by = new Map(pros.map((p) => [p.id, p]));
  // Without the company a technician is a line of their own, judged by their own rating.
  return toLines(pros.map((p) => candidate({ ...p, company: null }, { pt, fav: false, pick: () => null })), new Map(), { place: Boolean(pt) })
    .sort(inOrder('best', pacificToday())).map((l) => by.get(l.team[0].p.id)!);
}

/** One line of such a list: the card of a company (with the offer of its nearest technician) or of an independent pro, with
 *  the distance as in the results. `city`: the page of one city: its distances are from that city, not from the client ("3 mi
 *  from you"), so the cards say none; a request from there opens with that city. `say`: why the line is here, first on the card. `own`: the job of the pro's own
 *  that brought them here: the card and its next step are about it. */
export default async function LineCard({ line: l, serviceId, city, say = [], own }: { line: Line; serviceId?: string; city?: string; say?: string[]; own?: OwnJob | null }) {
  const lang = await getLang(); const d = city ? null : l.d;
  // A company of several says the distance beside that technician's free time.
  const near = l.lead || d == null || d > 30 ? [] : [d < 1 ? makeT(lang)('📍 In your city') : nForm(d, lang, FORMS.mi)];
  return l.co
    ? <CompanyCard co={l.co} loc={city} techs={l.team.length} rating={l.rating} reviewCount={l.reviewCount} counted={l.counted} serviceId={serviceId} price={l.own} priceJob={l.ownJob} minJob={l.minJob} lead={l.lead} d={d} next={l.shown} busyUnknown={l.busyUnknown} open={l.open} online={l.online} urgent={l.urgent} reasons={[...say, ...near]} />
    : <ProCard pro={l.team[0].p} serviceId={own ? undefined : serviceId} own={own} reasons={[...say, ...near]} next={l.shown} showNext loc={city} />;
}
