import Link from 'next/link';
import { extList } from '@/lib/ext-sites';
import { marketMid, roundPrice, serviceById, TRADES, usd, tradeLabel } from '@/lib/catalog';
import { svcName } from '@/lib/i18n-core';
import type { Pro } from '@/lib/types';
import Figure from './Figure';
import { getLang } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { showStars } from '@/lib/levels';

/** The pro's own price for a job, or the Bay Area typical price when the pro has not set one. One price, no levels. */
export function priceFor(pro: Pro, serviceId: string, _tier?: unknown): number | null {
  const s = serviceById(serviceId); if (!s) return null;
  const own = pro.services.find((x) => x.id === serviceId)?.price;
  return roundPrice(own ?? marketMid(s));
}

export default async function ProCard({ pro, serviceId, saved, reasons }: { pro: Pro; serviceId?: string | null; tier?: unknown; saved?: boolean; reasons?: string[] }) {
  const lang = await getLang(); const tr = makeT(lang);
  const price = serviceId ? priceFor(pro, serviceId) : null;
  // The lowest price of the pro's jobs; an own price wins a tie. A job without the pro's own price shows the usual Bay
  // Area price, and the card says so when that is the price shown.
  let low: { v: number; own: boolean } | null = null;
  for (const x of pro.services) { const v = priceFor(pro, x.id); if (v != null && (!low || v < low.v || (v === low.v && x.price != null && !low.own))) low = { v, own: x.price != null }; }
  const from = low?.v ?? null;
  const typical = serviceId ? pro.services.find((x) => x.id === serviceId)?.price == null : low ? !low.own : false;
  const q = new URLSearchParams(); if (serviceId) q.set('svc', serviceId);
  return (
    <Link href={`/pro/${pro.slug}${q.size ? `?${q}` : ''}`} className="card pc" style={{ textDecoration: 'none', ['--acc' as string]: pro.accent }}>
      <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <h3>{pro.name}</h3>{pro.online && <span className="badge ok"><span className="dot" style={{ width: 6, height: 6 }} />{tr('Online')}</span>}{pro.urgent && <span className="badge urg">⚡ {tr('Urgent calls')}</span>}{pro.isDemo ? <span className="badge p">{tr('Demo profile')}</span> : !pro.accepting && <span className="badge n">{tr('Not taking jobs now')}</span>}
        </span>
        <span className="mu sm" style={{ display: 'block' }}>{tr(tradeLabel(pro))} · {pro.company ? pro.company.name : pro.businessName ?? tr('Independent')}{pro.area ? ` · ${pro.area}` : ''}{pro.years ? ` · ${tr('{n} yrs', { n: pro.years })}` : ''}</span>
        {pro.bio && <span lang="en" className="sm" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', marginTop: 4 }}>{pro.bio}</span>}
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
          {showStars(pro) ? <span className="badge cu">★ {pro.rating!.toFixed(1)} · {pro.reviewCount}</span> : pro.reviewCount > 0 ? <span className="badge n">{tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount })}</span> : !pro.unchecked && <span className="badge n">{tr('New')}</span>}
          {pro.unchecked && <span className="badge p">{tr('New · not checked yet')}</span>}
          {pro.license && <span className="badge ok" title={`CSLB #${pro.license}`}>CSLB #{pro.license}</span>}
          {pro.reviewCount === 0 && extList(pro.extLinks).length > 0 && <span className="badge n" title={tr('Reviews on other sites')}>{tr('Reviews on')} {extList(pro.extLinks).map((x) => x.name).join(', ')}</span>}
          {!pro.license && <span className="badge n" title={tr('Without a CSLB license: jobs under $1,000 with materials, no permit')}>{tr(pro.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : pro.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000')}</span>}
          {saved && <span className="badge cu">♥ {tr('My pro')}</span>}
          {pro.photos.length > 0 && <span className="badge n">{tr('{n} work photos', { n: pro.photos.length })}</span>}
        </span>
        {reasons && reasons.length > 0 && <span className="why xs">{reasons.map((r) => <span key={r}>{r}</span>)}</span>}
      </span>
      <span className="side">
        {price != null ? <><span className="mu xs">{svcName(serviceById(serviceId!), lang)}</span><span className="price">≈ {usd(price)}</span></>
          : from != null ? <span className="mu sm">{tr('from')} <b className="price" style={{ fontSize: 17 }}>{usd(from)}</b></span> : null}
        {typical && (price != null || from != null) && <span className="mu xs">{tr('typical in the area')}</span>}
      </span>
    </Link>
  );
}
