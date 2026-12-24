import Link from 'next/link';
import { serviceById, TRADES, usd } from '@/lib/catalog';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';
import { showStars } from '@/lib/levels';
import { slotLabel } from '@/lib/time';
import type { Company } from '@/lib/types';

/**
 * A company in a list of pros: one line for the whole team, next to independent pros. It says who it is, its license, its
 * team's rating, when somebody is free and the lowest price a technician set; the technicians themselves are on its page.
 */
export default async function CompanyCard({ co, techs, rating, reviewCount, counted, serviceId, price, minJob, next, busyUnknown, open = true, online, urgent, saved, reasons }: {
  co: Company; /** technicians who fit the search */ techs: number; rating: number | null; reviewCount: number; counted?: number; serviceId?: string | null; price: number | null; /** the smallest job of the one with that price */ minJob?: number | null;
  next?: string | null; busyUnknown?: boolean; /** somebody takes jobs now */ open?: boolean; online?: boolean; urgent?: boolean; saved?: boolean; reasons?: string[];
}) {
  const lang = await getLang(); const tr = makeT(lang); const svc = serviceId ? serviceById(serviceId) : undefined;
  return (
    <div className="card pc pc-co" style={{ ['--acc' as string]: co.accent }}>
      <span className="fig">{co.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={co.logoUrl} alt="" className="pc-logo" loading="lazy" />
        : <span className="pc-mono" aria-hidden>{co.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}</span>
      <span style={{ minWidth: 0 }}>
        <span className="pc-top"><h3><Link className="pc-link" href={`/company/${co.slug}${svc ? `?svc=${svc.id}` : ''}`}>{co.name}</Link></h3><span className="badge co">{tr('Company')}</span>
          {online && <span className="badge ok"><span className="dot" style={{ width: 6, height: 6 }} />{tr('Online')}</span>}{urgent && <span className="badge urg">⚡ {tr('Urgent calls')}</span>}{!open && <span className="badge n">{tr('Not taking jobs now')}</span>}</span>
        <span className="mu sm" style={{ display: 'block' }}>{tr(TRADES[co.trade].name)} · {techs > 0 ? svc ? nForm(techs, lang, FORMS.techsDo) : nForm(techs, lang, FORMS.techs) : tr('No technicians listed yet')}{co.city ? ` · ${co.city}` : ''}</span>
        {co.about && <span lang="en" className="sm pc-about">{co.about}</span>}
        <span className="pc-badges">
          {co.license && <span className="badge ok" title={`CSLB #${co.license}`}>CSLB #{co.license}</span>}
          {showStars({ rating, reviewCount, counted }) ? <span className="badge cu">★ {rating!.toFixed(1)} · {reviewCount}</span> : <span className="badge n">{reviewCount > 0 ? tr(reviewCount > 1 ? '{n} reviews' : '{n} review', { n: reviewCount }) : tr('New')}</span>}
          {saved && <span className="badge cu">♥ {tr('My pro')}</span>}
        </span>
        {open && techs > 0 && <span className={`pc-next xs${next ? '' : ' mu'}`}>📅 {next ? tr('Free {when}', { when: slotLabel(next, tr).join(' ') }) : tr(busyUnknown ? 'Open times could not be checked: ask the office' : 'No open time this week: ask for a time')}</span>}
        {reasons && reasons.length > 0 && <span className="why xs">{reasons.map((r) => <span key={r}>{r}</span>)}</span>}
      </span>
      <span className="side">
        {price == null ? <span className="mu sm">{tr('Price on request')}</span>
          : <span className="pc-price"><span className="mu sm">{tr('from')}</span> <span className="price">{usd(price)}</span>{svc && <> <span className="mu xs">{tr('technician’s own price')}</span></>}</span>}
        {minJob != null && minJob > (price ?? 0) && <span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(minJob) })}</span>}
      </span>
    </div>
  );
}
