import Link from 'next/link';
import { placeForLink } from '@/lib/loc';
import { perPiece, priceUnit, serviceById, TRADES, usd } from '@/lib/catalog';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { showStars } from '@/lib/levels';
import { dayClock } from '@/lib/time';
import type { Company } from '@/lib/types';

/**
 * A company in a list of pros: one line for the whole team, next to independent pros. It says who it is, its license, its
 * team's rating, and how far one technician is and when that one is free (who is meant is said: the
 * nearest, the first free or the cheapest), and the lowest price a technician set. The technicians are on its page.
 */
const LEAD = { near: 'Nearest technician: {what}', soon: 'First free technician: {what}', price: 'Technician with the lowest price: {what}' };
export default async function CompanyCard({ co, loc, houseKey, techs, rating, reviewCount, counted, serviceId, price, priceJob, minJob, lead, d, next, busyUnknown, open = true, online, urgent, saved, reasons }: {
  co: Company; houseKey?: string; loc?: string | null; /** technicians who fit the search */ techs: number; rating: number | null; reviewCount: number; counted?: number; serviceId?: string | null; /** the lowest price a technician set */ price: number | null; /** without a job searched: the job of that price, an id of the site's list or the technician's own words */ priceJob?: string | null; /** the smallest job of that one */ minJob?: number | null;
  /** which technician the distance and the time belong to; null: the only one */ lead?: 'near' | 'soon' | 'price' | null; /** miles to them */ d?: number | null;
  next?: string | null; busyUnknown?: boolean; /** somebody takes jobs now */ open?: boolean; online?: boolean; urgent?: boolean; saved?: boolean; reasons?: string[];
}) {
  const lang = await getLang(); const tr = makeT(lang); const svc = serviceId ? serviceById(serviceId) : undefined;
  const city = placeForLink(loc);
  const q = new URLSearchParams({ ...(svc ? { svc: svc.id } : {}), ...(city ? { loc: city } : {}) });
  if (svc && houseKey) q.set('h', houseKey);
  const job = svc ?? (priceJob ? serviceById(priceJob) : undefined), unit = priceUnit(job), per = unit ? ` ${tr(unit)}` : '';
  // As on a pro's card (atLeast): not less than that technician's smallest job, except a price per hour or per piece.
  const sum = price == null ? 0 : perPiece(job) ? price : Math.max(price, minJob ?? 0);
  // ("First free technician: today 10:00 AM" says "free" already)
  const when = next ? lead === 'soon' ? dayClock(next, tr) : tr(lead ? 'free {when}' : 'Free {when}', { when: dayClock(next, tr) }) : tr(busyUnknown ? 'Open times could not be checked: ask the office' : 'No open time this week: ask for a time');
  return (
    <div className="card pc pc-co" style={{ ['--acc' as string]: co.accent }}>
      <span className="fig">{co.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={co.logoUrl} alt="" className="pc-logo" loading="lazy" />
        : <span className="pc-mono" aria-hidden>{co.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}</span>
      <span style={{ minWidth: 0 }}>
        <span className="pc-top"><h3><Link className="pc-link" href={`/company/${co.slug}${q.size ? `?${q}` : ''}`}>{co.name}</Link></h3><span className="badge co">{tr('Company')}</span>
          {online && <span className="badge ok"><span className="dot" style={{ width: 6, height: 6 }} />{tr('Online')}</span>}{urgent && <span className="badge urg">⚡ {tr('Urgent calls')}</span>}{!open && <span className="badge n">{tr('Not taking jobs now')}</span>}</span>
        <span className="mu sm" style={{ display: 'block' }}>{tr(TRADES[co.trade].name)} · {techs > 0 ? svc ? nForm(techs, lang, FORMS.techsDo) : nForm(techs, lang, FORMS.techs) : tr('No technicians listed yet')}{co.city ? ` · ${co.city}` : ''}</span>
        <span className="pc-badges">
          {co.isDemo ? <span className="badge p">{tr('Demo profile')}</span> : co.license && <span className="badge ok" title={`CSLB #${co.license}`}>CSLB #{co.license}</span>}
          {showStars({ rating, reviewCount, counted }) ? <span className="badge cu">★ {rating!.toFixed(1)} · {reviewCount}</span> : <span className="badge n">{reviewCount > 0 ? nForm(reviewCount, lang, FORMS.reviewsN) : tr('New')}</span>}
          {saved && <span className="badge cu">♥ {tr('My pro')}</span>}
        </span>
        {!co.isDemo && open && techs > 0 && <span className={`pc-next xs${next ? '' : ' mu'}`}>📅 {lead ? tr(LEAD[lead], { what: [d == null ? '' : d < 1 ? tr('<1 mi') : nForm(d, lang, FORMS.miles), when.charAt(0).toLocaleLowerCase(lang) + when.slice(1)].filter(Boolean).join(' · ') }) : when}</span>}
        {reasons && reasons.length > 0 && <span className="why xs">{reasons.map((r) => <span key={r}>{r}</span>)}</span>}
      </span>
      <span className="side">
        {price == null ? <span className="mu sm">{tr('Price on request')}</span>
          : svc ? <span className="pc-price">{lead && <span className="mu sm">{tr('from')} </span>}<span className="price">{usd(sum)}</span>{per} <span className="mu xs">{tr('technician’s own price')}</span></span>
          : <span className="mu sm pc-from">{tr('from')} <b className="price">{usd(sum)}</b>{per}{job ? ` · ${svcName(job, lang)}` : priceJob ? ` · ${priceJob}` : ''}</span>}
        {minJob != null && minJob > (price ?? 0) && <span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(minJob) })}</span>}
      </span>
    </div>
  );
}
