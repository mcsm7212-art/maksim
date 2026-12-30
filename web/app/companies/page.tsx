import { getMe } from '@/lib/auth';
import Link from 'next/link';
import Ic3d from '@/components/Ic3d';
import LicenseTag from '@/components/LicenseTag';
import { TRADES } from '@/lib/catalog';
import { listCompanies } from '@/lib/data';
import { miles, placeOf } from '@/lib/geo';
import { getLang, titled } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';
import { showStars } from '@/lib/levels';
import { getLoc } from '@/lib/loc';
import { inOrder } from '@/lib/rank';
import { pacificToday } from '@/lib/time';
import type { Company } from '@/lib/types';

/** What the order of the results needs to know about a company: its team's rating and how far its city is. */
function standing(c: Company, pt: { lat: number; lng: number } | null) {
  const at = pt ? placeOf(c.city) : null; const n = c.counted ?? c.reviewCount;
  return { id: c.id, demo: false, open: true, comes: true, rating: c.rating, reviewCount: c.reviewCount, counted: c.counted, mi: pt && at ? miles(pt, at) : null,
    rankScore: n ? (3 * 4.2 + (c.rating ?? 0) * n) / (3 + n) : null, soon: null, price: null };
}

export const generateMetadata = titled('Companies');
export default async function Companies() {
  const [all, lang, loc, me] = await Promise.all([listCompanies(), getLang(), getLoc(), getMe()]); const tr = makeT(lang);
  // The order of every list of the site: a good reputation first, then the nearest to the client, never a paid place.
  const order = inOrder('best', pacificToday());
  const list = all.map((c) => ({ c, r: standing(c, loc.pt) })).sort((a, b) => order(a.r, b.r)).map((x) => x.c);
  // "Licensed companies" only while every company listed has a checked license (one without may be listed, marked).
  const allLicensed = list.length > 0 && list.every((c) => !c.isDemo && c.license);
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr(allLicensed ? 'Licensed companies' : 'Bay Area companies')}</div><h1 className="pt h-ic"><Ic3d name="company" size={54} />{tr('Companies')}</h1>
      <p className="mu">{tr('Chat with the office, pick a specific technician, or let the office assign one.')}</p>
      <div className="grid3" style={{ marginTop: 16 }}>
        {list.map((c) => (
          <Link key={c.id} href={`/company/${c.slug}`} className="card trade" style={{ ['--acc' as string]: c.accent }}>
            {c.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={c.logoUrl} alt="" width={52} height={52} loading="lazy" style={{ borderRadius: 14, objectFit: 'cover' }} />
              : <span className="cmono" style={{ width: 52, height: 52, fontSize: 20, borderRadius: 14 }}>{c.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <h2>{c.name}</h2>
            <span className="mu sm">{[tr(TRADES[c.trade].name), c.city, c.since ? tr('since {y}', { y: c.since }) : ''].filter(Boolean).join(' · ')}</span>
            {/* The license line on every card (plain text: the card is one link); the team's rating from 3 reviews. */}
            {c.isDemo ? <span className="badge p">{tr('Demo profile')}</span> : <LicenseTag license={c.license} state={c.licenseState ?? (c.license ? 'verified' : 'none')} tr={tr} plain className="lic-tag xs" />}
            {showStars(c) ? <span className="badge cu" style={{ alignSelf: 'flex-start' }}>★ {c.rating!.toFixed(1)} · {nForm(c.reviewCount, lang, FORMS.reviewsN)}</span>
              : c.reviewCount > 0 ? <span className="mu xs">{nForm(c.reviewCount, lang, FORMS.reviewsN)}</span> : null}
          </Link>
        ))}
        {!list.length && <div className="card empty">{tr('No companies yet.')} {!me && <Link href="/join/company">{tr('Run a company? Add it free')} →</Link>}</div>}
      </div>
    </div></section>
  );
}
