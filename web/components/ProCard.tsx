import Link from 'next/link';
import { extList } from '@/lib/ext-sites';
import { canTakeJob, marketMid, perPiece, priceUnit, roundPrice, serviceById, TRADES, usd, tradeLabel } from '@/lib/catalog';
import type { Pro } from '@/lib/types';
import Figure from './Figure';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName, type Lang } from '@/lib/i18n-core';
import { showStars } from '@/lib/levels';
import { slotLabel } from '@/lib/time';
import { proPoint } from '@/lib/geo';

/** The pro's own price for a job, exactly as the pro set it ($129 stays $129), or the Bay Area typical price (an
 *  average, rounded) when the pro has not set one. One price, no levels. The database counts it the same way (0086). */
export function priceFor(pro: Pro, serviceId: string, _tier?: unknown): number | null {
  const s = serviceById(serviceId); if (!s) return null;
  const own = pro.services.find((x) => x.id === serviceId)?.price;
  return own ?? roundPrice(marketMid(s));
}
/** The least this job costs with the pro: the price above, or the pro's smallest job when that is higher. The license
 *  rule ($1,000 or more needs a CSLB license) and price comparisons use it, so a high minimum cannot slip past them. */
export function jobPrice(pro: Pro, serviceId: string): number | null {
  const v = priceFor(pro, serviceId);
  return v == null ? null : Math.max(v, pro.minJob ?? 0);
}

/** Whether the pro may take this job at their price (a CSLB license for $1,000 or more, or a permit). */
export function mayTake(pro: Pro, serviceId: string): boolean {
  const s = serviceById(serviceId);
  return Boolean(s) && canTakeJob(pro, s!, jobPrice(pro, serviceId));
}
/** The price the pro set for this job, or null when they set none. A list of pros shows only this (the owner's rule,
 *  24 Dec 2026): the usual Bay Area price is nobody's offer, it stays in the license rule above. */
export const proPrice = (pro: Pro, serviceId: string): number | null => pro.services.find((x) => x.id === serviceId)?.price ?? null;
/** The lowest price among the jobs of the site's list only. For a price of the pro use `lowestOffer`: it knows the own jobs too. */
export function lowestJob(pro: Pro): { id: string; price: number } | null {
  let low: { id: string; price: number } | null = null;
  for (const x of pro.services) if (x.price != null && (!low || x.price < low.price) && mayTake(pro, x.id)) low = { id: x.id, price: x.price };
  return low;
}
/** Whether the pro may take this job of their own now: the license rule of the list's jobs, by its price or the pro's smallest job. */
export const mayTakeOwn = (pro: Pro, c: { price: number | null }): boolean => (pro.trade !== 'handyman' && Boolean(pro.license)) || Math.max(c.price ?? 0, pro.minJob ?? 0) < 1000;
/** The pro's own jobs that they may take now, in the pro's order. */
export const ownOffered = (pro: Pro) => (pro.ownJobs ?? []).filter((c) => mayTakeOwn(pro, c));
/** The number that stands for the pro's own price `v` of this job: a $129 job from a pro whose smallest job is $300 is $300.
 *  A price per hour or per piece stays as the pro set it (`perPiece`). `serviceId`: null for a job in the pro's own words. */
export const atLeast = (pro: Pro, v: number | null, serviceId: string | null): number | null => (v == null ? null : perPiece(serviceById(serviceId ?? '')) ? v : Math.max(v, pro.minJob ?? 0));

/** The lowest price of a pro: `price` as the client sees it (never under the pro's smallest job), `set` as the pro set it,
 *  `per` for a price per hour or per piece (translate it), the job's `name` in the language asked for (an own job's name is
 *  the pro's English words). `id`: a job of the site's list (/book?svc=), `own`: one of the pro's own (/book?own=). */
export type Offer = { price: number; set: number; per: string | null; name: string; id: string | null; own: number | null };
/** The one rule for "from $…" everywhere (card, page, compare, lists): the least among the jobs of the site's list and the
 *  pro's own jobs that the pro may take now and set a price for, or null when there is none. */
export function lowestOffer(pro: Pro, lang: Lang = 'en'): Offer | null {
  const all: Offer[] = [
    ...pro.services.filter((x) => x.price != null && mayTake(pro, x.id)).map((x) => { const s = serviceById(x.id); return { price: atLeast(pro, x.price, x.id)!, set: x.price!, per: priceUnit(s), name: svcName(s, lang), id: x.id, own: null }; }),
    ...ownOffered(pro).filter((c) => c.price != null).map((c) => ({ price: atLeast(pro, c.price, null)!, set: c.price!, per: null, name: c.name, id: null, own: c.id })),
  ];
  return all.length ? all.reduce((a, b) => (b.price < a.price || (b.price === a.price && b.set < a.set) ? b : a)) : null;
}

/** `next`: the pro's first free time for this search (a day filter picks one on that day); with `showNext` the card has the next
 *  step as a small button of its own: that time, or "Ask for a time", opens the booking form. */
/** `loc`: the place of this search for that form, when it stands in the address of the list (a typed one is remembered). */
/** `extra`: a small control of the list on the card (Compare), above the card's own link. */
export default async function ProCard({ pro, serviceId, saved, reasons, next, showNext, loc, extra }: { pro: Pro; serviceId?: string | null; saved?: boolean; reasons?: string[]; next?: string | null; showNext?: boolean; loc?: string | null; extra?: React.ReactNode }) {
  const lang = await getLang(); const tr = makeT(lang);
  // Without a job searched the card names the job of the lowest price: "from $90 · Faucet replacement".
  const low = serviceId ? null : lowestOffer(pro, lang), own = serviceId ? proPrice(pro, serviceId) : low?.set ?? null, price = serviceId ? atLeast(pro, own, serviceId) : low?.price ?? null;
  const unit = serviceId ? priceUnit(serviceById(serviceId)) : low?.per, per = unit ? ` ${tr(unit)}` : '';
  const q = new URLSearchParams(); if (serviceId) q.set('svc', serviceId);
  // At most four marks, the ones a client decides by first: what the pro may legally take, whether NovaFides checked
  // the profile, the reviews; then the client's own mark. The pro's text (English only) and photos are on the profile.
  const badges = [
    pro.license ? <span key="lic" className="badge ok" title={`CSLB #${pro.license}`}>CSLB #{pro.license}{pro.licenseFrom === 'company' ? ` · ${tr('company license')}` : ''}</span>
      : <span key="lic" className="badge n" title={tr('Without a CSLB license: jobs under $1,000 with materials, no permit')}>{tr(pro.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : pro.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000')}</span>,
    pro.unchecked && <span key="unc" className="badge p">{tr('New · not checked yet')}</span>,
    showStars(pro) ? <span key="rev" className="badge cu">★ {pro.rating!.toFixed(1)} · {pro.reviewCount}</span> : pro.reviewCount > 0 ? <span key="rev" className="badge n">{tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount })}</span> : !pro.unchecked && <span key="rev" className="badge n">{tr('New')}</span>,
    saved && <span key="mine" className="badge cu">♥ {tr('My pro')}</span>,
    pro.reviewCount === 0 && extList(pro.extLinks).length > 0 && <span key="ext" className="badge n" title={tr('Reviews on other sites')}>{tr('Reviews on')} {extList(pro.extLinks).map((x) => x.name).join(', ')}</span>,
  ].filter(Boolean).slice(0, Math.min(4, 5 - Number(Boolean(pro.online)) - Number(Boolean(pro.urgent))));
  // When the pro is free is the fact clients choose by, and the next step: a tap opens the booking form with that time. Without
  // one the form is opened to ask for a time. A paused pro and a demo have their own label instead.
  const when = next ? tr('Free {when}', { when: slotLabel(next, tr).join(' ') }) : tr('Ask for a time');
  const go = new URLSearchParams({ pro: pro.slug, ...(serviceId ? { svc: serviceId } : {}), ...(next ? { t: next } : {}), ...(loc ? { loc } : {}) });
  const step = showNext && !pro.isDemo && pro.accepting
    ? <Link className="pc-go" href={`/book?${go}`} prefetch={false} aria-label={`${when} · ${pro.name}`} title={next ? undefined : tr(pro.busyUnknown ? 'Open times could not be checked: ask the pro' : 'No open time this week: ask for a time')}>📅 {when} <span aria-hidden>›</span></Link> : null;
  return (
    // The card opens the profile from anywhere on it, but only the name is the link: a screen reader hears
    // "Daniel Ortez, link", not the whole card read out as one link.
    <div className="card pc" style={{ ['--acc' as string]: pro.accent }}>
      <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} alt="" /></span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <h3><Link className="pc-link" href={`/pro/${pro.slug}${q.size ? `?${q}` : ''}`}>{pro.name}</Link></h3>{pro.online && <span className="badge ok"><span className="dot" style={{ width: 6, height: 6 }} />{tr('Online')}</span>}{pro.urgent && <span className="badge urg">⚡ {tr('Urgent calls')} · {pro.urgentFee ? `+${usd(pro.urgentFee)}` : tr('No extra fee')}</span>}{pro.isDemo ? <span className="badge p">{tr('Demo profile')}</span> : !pro.accepting && <span className="badge n">{tr('Not taking jobs now')}</span>}
        </span>
        {/* A technician of a company being checked is no "Independent": the card says they work in a company. */}
        <span className="mu sm" style={{ display: 'block' }}>{tr(tradeLabel(pro))} · {pro.company ? pro.company.name : pro.inCompany ? tr('Technician at a company') : pro.businessName ?? tr('Independent')}{pro.area ? ` · ${pro.area}` : proPoint(pro) ? '' : ` · ${tr('Area not listed')}`}{pro.years ? ` · ${nForm(pro.years, lang, FORMS.yrs)}` : ''}</span>
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{badges}</span>
        {step}
        {reasons && reasons.length > 0 && <span className="why xs">{reasons.map((r) => <span key={r}>{r}</span>)}</span>}
      </span>
      <span className="side">
        {price == null ? <span className="mu sm">{tr(pro.tripFee == null && !pro.isDemo ? 'Price and visit fee: ask first' : 'Price on request')}</span>
          : serviceId ? <span className="pc-price"><span className="price">{usd(price)}</span>{per} <span className="mu xs">{tr('pro’s own price')}</span></span>
          : <span className="mu sm pc-from">{tr('from')} <b className="price">{usd(price)}</b>{per}{low && <> · {low.own ? <span lang="en">{low.name}</span> : low.name}</>}</span>}
        {/* The pro's smallest job is above their price: the number is that job, and the card says why, not first the profile. */}
        {pro.minJob != null && pro.minJob > (own ?? 0) && <span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(pro.minJob) })}</span>}
        {/* The visit fee before any contact, only when the pro set one: it goes toward the job if the client hires them. */}
        {!pro.isDemo && pro.tripFee != null && <span className="mu xs">{pro.tripFee > 0 ? tr('Visit {fee} · counts toward the job', { fee: usd(pro.tripFee) }) : tr('No visit fee.')}</span>}
        {extra}
      </span>
    </div>
  );
}
