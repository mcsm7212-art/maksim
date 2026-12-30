import { otherRole } from '@/lib/mode';
import Link from 'next/link';
import { GROUPS, priceUnit, SERVICES, TRADES, usd, type Trade } from '@/lib/catalog';
import { CITIES } from '@/lib/areas';
import { citySlug } from '@/lib/seo';
import { listPros } from '@/lib/data';
import { worksNear } from '@/lib/geo';
import { getLang, titled } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';

export const generateMetadata = titled('Home services and typical Bay Area prices', { description: 'Typical Bay Area prices for plumbing, electrical, handyman and building jobs, and local pros who do them. What NovaFides checked is shown on every profile.' });

/** All services with typical Bay Area price ranges, grouped by trade. */
export default async function Services() {
  const hiring = !(await otherRole('client'));
  const real = hiring ? (await listPros()).filter((p) => !p.isDemo) : []; // cities with no real pro yet are marked "soon"
  const lang = await getLang(); const tr = makeT(lang);
  const gname = (t: Trade, g: string) => { const s = SERVICES.find((x) => x.trade === t && x.group === g); return lang === 'ru' ? s?.groupRu ?? g : lang === 'es' ? s?.groupEs ?? g : g; };
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr('Bay Area · San Francisco to San Jose')}</div>
      <h1 className="pt">{tr('Services and typical prices')}</h1>
      <p className="mu" style={{ maxWidth: '64ch' }}>{tr('Typical totals for the Bay Area (labor and standard parts). You agree on the price in a quote before work starts.')}</p>
      {GROUPS.map(({ trade, groups }) => (
        <div key={trade} style={{ marginTop: 26 }}>
          <h2 className="h3" id={trade}>{tr(TRADES[trade].name)}</h2>
          <div className="svc-groups">
            {groups.map((g) => (
              <div key={g} className="card svc-group"><b>{gname(trade, g)}</b>
                <ul>{SERVICES.filter((s) => s.trade === trade && s.group === g).map((s) => (
                  <li key={s.id}><Link href={`/services/${s.id}`}>{svcName(s, lang)}</Link> <span className="mu xs">{usd(s.lo)}–{usd(s.hi)}{priceUnit(s) ? ` ${tr(priceUnit(s)!)}` : ''}</span></li>))}</ul>
              </div>))}
          </div>
        </div>))}
      {hiring && <><h2 className="h3" style={{ marginTop: 30 }}>{tr('Pros by city')}</h2>
      <div className="chips">{CITIES.map((c) => { const has = real.some((p) => worksNear(p, { lat: c.lat, lng: c.lon }));
        return <Link key={c.name} className="chip" href={`/near/${citySlug(c.name)}`} style={has ? undefined : { opacity: 0.6 }}>{c.name}{!has && <span className="mu xs"> · {tr('soon')}</span>}</Link>; })}</div></>}
    </div></section>
  );
}
