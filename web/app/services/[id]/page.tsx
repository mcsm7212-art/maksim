import { otherRole } from '@/lib/mode';
import Link from 'next/link';
import { isLive } from '@/lib/supabase/config';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import LineCard, { linesFor } from '@/components/LineCard';
import { mayTake } from '@/components/ProCard';
import { priceUnit, serviceById, SERVICES, TRADES, usd, type Service } from '@/lib/catalog';
import { askReaches } from '@/lib/ask-reach';
import { listPros } from '@/lib/data';
import { getLang } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { getLoc } from '@/lib/loc';
import { SITE } from '@/lib/seo';
import { PRICE_FACTORS, TRADE_LICENSE_NOTE } from '@/lib/service-info';
import { JOB_DANGER } from '@/lib/job-danger';
import DangerNote from '@/components/DangerNote';
import GasAlert from '@/components/GasAlert';
import { ownPros, ownSay } from '@/lib/own-pros';
import { listSaves } from '@/lib/list-saves';
import { askDay } from '@/lib/time';

type Props = { params: Promise<{ id: string }> };
/** Those who list this job and may take it (a job of $1,000+ or with a permit needs a CSLB license); and those who do it by a trade or a job in their
 *  own words, as in the search. Asked once for the description and the page. */
const ableFor = cache(async (s: Service) => (await listPros({ serviceId: s.id })).filter((p) => mayTake(p, s.id))), ownFor = cache((s: Service) => ownPros('', [s], s));

export async function generateMetadata({ params }: Props) {
  const s = serviceById((await params).id.toLowerCase()), lang = await getLang(), tr = makeT(lang), unit = priceUnit(s);
  if (!s) return { title: tr('Service not found'), robots: { index: false } };
  const somebody = (await ableFor(s)).some((p) => !p.isDemo) || (await ownFor(s)).some((x) => !x.p.isDemo);
  return {
    title: `${tr('{job} in the Bay Area: typical price {from}–{to}', { job: svcName(s, lang), from: usd(s.lo), to: usd(s.hi) })}${unit ? ` ${tr(unit)}` : ''}`,
    description: `${s.name}: typical Bay Area ${unit ? 'price' : 'total'} ${usd(s.lo)}–${usd(s.hi)}${unit ? ` ${unit}` : ''}${s.permit ? ', permit usually required' : ''}. ${somebody ? 'What changes the price, and pros who do this job. Compare pros and ask up to three; your request goes only to the ones you choose.' : 'What changes the price, and when a license is needed. No pros on the site take this job yet: get a message when one joins.'}`,
    alternates: { canonical: `${SITE}/services/${s.id}` },
  };
}

/** One service: typical Bay Area price, what changes it, license rules, and the pros who do it. */
export default async function ServicePage({ params }: Props) {
  const { id } = await params, s = serviceById(id.toLowerCase()); if (!s) notFound();
  if (s.id !== id) redirect(`/services/${s.id}`); // capital letters in the address
  const lang = await getLang(); const tr = makeT(lang), risk = JOB_DANGER[s.id]; // an emergency: what to do first comes before any price
  const hiring = !(await otherRole('client'));
  const [able, loc, saves] = await Promise.all([hiring ? ableFor(s) : [], getLoc(), hiring ? listSaves() : new Map()]);
  // The order and the lines (one per company) are those of the results page, whose first lines these are. Pros this client hid are left out, as there.
  const seen = able.filter((p) => saves.get(p.id) !== 'hidden');
  const lines = hiring ? (await linesFor(seen, loc.pt))({ svc: s.id }).slice(0, 6) : [];
  // After them those who do it by a trade or a job in their own words.
  const own = hiring && lines.length < 6 ? (await ownFor(s)).filter((x) => saves.get(x.p.id) !== 'hidden') : [], ownLines = own.length ? (await linesFor(own.map((x) => x.p), loc.pt))().slice(0, 6 - lines.length) : [];
  // Nobody does it yet: "Describe your job" (/ask) is offered only when somebody of the trade would get it there.
  const reaches = hiring && !lines.length && !ownLines.length && await askReaches(svcName(s, lang), s.trade, await listPros({ trade: s.trade }));
  // "Same-day possible" stands here while one of them has a free time today or takes urgent calls now.
  const sameDay = [...lines, ...ownLines].some((l) => !l.demo && l.open && ((l.shown && askDay(l.shown) === 'today') || l.team.some((c) => c.p.urgent)));
  const related = SERVICES.filter((x) => x.group === s.group && x.trade === s.trade && x.id !== s.id).slice(0, 8);
  // The site publishes the page; the work is done by independent pros, so NovaFides is the publisher, not the provider.
  // Offers are listed only when real pros on the page take this job, priced from their own prices (never the usual Bay
  // Area price of the job, nor a demo or paused pro); a smallest job above the price counts. A company: the price on its card.
  const prices = lines.flatMap((l) => (!l.demo && l.open && l.price != null ? [l.price] : []));
  const ld = { '@context': 'https://schema.org', '@type': 'WebPage', name: `${s.name} in the Bay Area`, url: `${SITE}/services/${s.id}`,
    publisher: { '@type': 'Organization', name: 'NovaFides Marketplace', url: SITE },
    about: { '@type': 'Service', name: s.name, serviceType: TRADES[s.trade].name, areaServed: 'San Francisco Bay Area',
      ...(prices.length ? { offers: { '@type': 'AggregateOffer', priceCurrency: 'USD', lowPrice: Math.min(...prices), highPrice: Math.max(...prices), offerCount: prices.length } } : {}) } };
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 900 }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="eyebrow"><Link href="/services">{tr('Services and typical prices')}</Link> · {tr(TRADES[s.trade].name)}</div>
      <h1 className="pt">{svcName(s, lang)}</h1>
      {risk && (risk === 'gas' ? <GasAlert t={tr} more /> : <DangerNote t={tr} kind={risk} />)}
      <div className="card svc-price">
        <div><span className="mu sm">{tr(priceUnit(s) ? 'Typical price in the Bay Area' : 'Typical total in the Bay Area')}</span><br /><b className="num" style={{ fontSize: 'clamp(30px,6vw,44px)' }}>{usd(s.lo)}–{usd(s.hi)}</b>{priceUnit(s) && <span className="mu"> {tr(priceUnit(s)!)}</span>}</div>
        <div className="chips">
          {s.permit && <span className="badge p">{tr('Permit usually required')}</span>}
          {s.emergency && sameDay && <span className="badge urg">⚡ {tr('Same-day possible')}</span>}
          {s.handymanOk && !s.permit && s.hi < 1000 && <span className="badge n">{tr('A handyman can do it')}</span>}
        </div>
        {hiring && <div className="chips"><Link className="btn" href={`/search?svc=${s.id}`}>{tr('Find a pro')}</Link><Link className="btn ghost" href={`/questions?ask=1&trade=${s.trade}`}>{tr('Ask in Questions')}</Link></div>}
      </div>
      <p className="mu xs">{tr('Labor and standard parts. You agree on the price in a quote before work starts.')}</p>

      <h2 className="h3">{tr('What changes the price')}</h2>
      <ul className="mu" style={{ lineHeight: 1.7 }}>{PRICE_FACTORS[s.trade].map((f) => <li key={f}>{tr(f)}</li>)}</ul>
      <p className="note sm">⚖ {tr(TRADE_LICENSE_NOTE[s.trade])}</p>

      {hiring && <><h2 className="h3" style={{ marginTop: 24 }}>{tr('Pros who do this job')}</h2>
      <div className="list">
        {lines.map((l) => <LineCard key={l.key} line={l} serviceId={s.id} />)}
        {ownLines.map((l) => { const mine = own.filter((x) => l.team.some((c) => c.p.id === x.p.id)), job = l.co ? null : mine[0]?.job; // found by the trade only: the card is about this job, with no price
          return <LineCard key={l.key} line={l} own={job} serviceId={l.co ? undefined : s.id} say={l.co ? mine.filter((x) => x.job?.name !== l.ownJob).flatMap(ownSay).slice(0, 1) : job && job.price == null ? [job.name] : []} />; })}
        {!lines.length && !ownLines.length && <div className="card empty">{able.length ? <>{tr('No pros to show: you hid or blocked the ones who fit this search.')} <Link href="/my-pros">{tr('My pros')} →</Link></>
          : <>{tr('No pros on the site take this job yet.')} 
            {(isLive() || reaches) && <span className="chips" style={{ justifyContent: 'center', marginTop: 10 }}>{isLive() && <Link className="chip" href={`/search?svc=${s.id}#alert`}>🔔 {tr('Tell me when a new pro joins here')}</Link>}{reaches && <Link className="chip" href={`/ask?trade=${s.trade}&q=${encodeURIComponent(svcName(s, lang))}`}>{tr('Describe your job')}</Link>}</span>}</>}</div>}
      </div>
      {lines.length + ownLines.length > 0 && <p><Link href={`/search?svc=${s.id}`}>{tr('See all pros for this job')} →</Link></p>}</>}

      {related.length > 0 && <><h2 className="h3" style={{ marginTop: 24 }}>{tr('Related jobs')}</h2>
        <div className="chips">{related.map((r) => <Link key={r.id} className="chip" href={`/services/${r.id}`}>{svcName(r, lang)} · {usd(r.lo)}–{usd(r.hi)}{priceUnit(r) ? ` ${tr(priceUnit(r)!)}` : ''}</Link>)}</div></>}
    </div></section>
  );
}
