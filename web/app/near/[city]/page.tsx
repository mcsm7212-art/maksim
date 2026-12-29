import Link from 'next/link';
import { isLive } from '@/lib/supabase/config';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import LineCard, { linesFor } from '@/components/LineCard';
import { CITIES, milesBetween } from '@/lib/areas';
import { worksNear } from '@/lib/geo';
import { getLoc } from '@/lib/loc';
import { canAsk } from '@/lib/ask-who';
import { getMe } from '@/lib/auth';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listPros } from '@/lib/data';
import { getLang } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { lineKey } from '@/lib/results';
import { cityBySlug, citySlug, SITE } from '@/lib/seo';
import { listSaves } from '@/lib/list-saves';
import type { Pro } from '@/lib/types';

type Props = { params: Promise<{ city: string }> };

// Trade by trade, so no trade is cut off by the others.
const KINDS: Trade[] = [...TRADE_KEYS, 'other'];
const people = cache(() => Promise.all(KINDS.map((t) => listPros({ trade: t }))));
/** Real pros (no examples) who work in or near this city. */
const anybody = (found: Pro[][], here: { lat: number; lng: number }) => found.flat().some((p) => !p.isDemo && worksNear(p, here));

export async function generateMetadata({ params }: Props) {
  const c = cityBySlug((await params).city.toLowerCase()), tr = makeT(await getLang());
  if (!c) return { title: tr('City not found'), robots: { index: false } };
  return {
    title: tr('Plumbers, electricians, handymen and builders in {city}', { city: c.name }),
    description: anybody(await people(), { lat: c.lat, lng: c.lon }) ? `Home pros who work in and near ${c.name}, CA: real photos, real work, honest reviews. What NovaFides checked is shown on every profile. Compare pros and ask up to three; your request goes only to the ones you choose. Free for clients.`
      : `NovaFides is new in ${c.name}, CA: no pros are listed here yet. See home pros in nearby cities and typical Bay Area prices, and get a message when a pro joins here. Free for clients.`,
    alternates: { canonical: `${SITE}/near/${citySlug(c.name)}` },
  };
}

/** The whole list of a trade, the pros of this city first: the number is the one that list opens with. */
const ALL: Record<Trade, string> = {
  plumbing: 'All plumbers for {city} ({n})', electrical: 'All electricians for {city} ({n})', handyman: 'All handymen for {city} ({n})', construction: 'All construction pros for {city} ({n})', other: 'All other trades for {city} ({n})',
};

/** Companies and pros who work in or near one Bay Area city, by trade. */
export default async function CityPage({ params }: Props) {
  const { city } = await params, c = cityBySlug(city.toLowerCase());
  if (!c) {
    // Some Bay Area cities can be searched but do not have a dedicated directory yet.
    const area = await getLoc(city.replace(/-/g, ' '));
    if (area.city && !area.far && citySlug(area.city) === city.toLowerCase()) {
      redirect(`/search?loc=${encodeURIComponent(area.city)}`);
    }
    notFound();
  }
  if (citySlug(c.name) !== city) redirect(`/near/${citySlug(c.name)}`); // capital letters in the address
  const lang = await getLang(); const tr = makeT(lang);
  // Pros this client hid are in no list.
  const kinds = KINDS, [found, saves, me] = await Promise.all([people(), listSaves(), getMe()]);
  const hidden = (p: Pro) => saves.get(p.id) === 'hidden'; const all = found.flat().filter((p) => !hidden(p));
  const here = { lat: c.lat, lng: c.lon };
  const isNear = (p: Pro) => worksNear(p, here), near = all.filter(isNear), somebody = anybody(found, here);
  // As in the results: a company is one line, a good reputation comes first, then the nearest to this city.
  const lines = await linesFor(near, here);
  // "Ask up to 3 at once" (/ask): when at least two of them would get the request there. The trade is asked there first.
  const askable = new Set(near.filter((p) => canAsk(p, null) && p.id !== me?.id).map(lineKey)).size > 1;
  const others = CITIES.filter((x) => x.name !== c.name).sort((a, b) => (milesBetween(c.name, a.name) ?? 99) - (milesBetween(c.name, b.name) ?? 99)).slice(0, 8);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 900 }}>
      <div className="eyebrow">{tr('Bay Area · San Francisco to San Jose')}</div>
      <h1 className="pt">{tr('Home pros in {city}', { city: c.name })}</h1>
      {somebody && <p className="mu" style={{ maxWidth: '64ch' }}>{tr('Pros who work in and near {city}: real photos, their own work and honest reviews. Each profile shows what NovaFides checked. Compare them and ask up to three; your request goes only to the ones you choose.', { city: c.name })}</p>}
      {!somebody && <div className="note" style={{ margin: '12px 0' }}>🕓 <b>{tr('Coming soon to {city}', { city: c.name })}.</b> {tr('No pros work here yet. Pros from nearby cities may still come: use the search.')} <Link href="/join">{tr('Are you a pro here? Join free')}</Link></div>}
      <div className="chips"><Link className="btn" href={`/search?loc=${encodeURIComponent(c.name)}`}>{tr('Find a pro')}</Link>{askable && <Link className="btn ghost wrapbtn" href={`/ask?loc=${encodeURIComponent(c.name)}`}>{tr('Ask up to 3 at once')}</Link>}<Link className="btn ghost" href="/services">{tr('Services and typical prices')}</Link></div>
      {kinds.map((t, i) => {
        const list = lines({ keep: (p) => p.trade === t }).slice(0, 4), n = new Set(all.filter((p) => p.trade === t).map(lineKey)).size, search = `/search?trade=${t}&loc=${encodeURIComponent(c.name)}&new=1`;
        // A trade in a pro's own words has its place only when somebody here has one.
        if (t === 'other' && !list.length) return null;
        return (
          <div key={t} style={{ marginTop: 24 }}>
            <h2 className="h3">{tr(t === 'other' ? 'Other trades' : TRADES[t].name)}</h2>
            <div className="list">{list.map((l) => <LineCard key={l.key} line={l} city={c.name} />)}
              {!list.length && <div className="card empty">{found[i].some((p) => hidden(p) && isNear(p)) ? <>{tr('No pros to show: you hid or blocked the ones who fit this search.')} <Link href="/my-pros">{tr('My pros')} →</Link></>
                : <>{tr('No pros here yet. Pros are joining now.')} {isLive() && <Link href={`${search}#alert`}>{tr('Tell me when a new pro joins here')}</Link>}</>}</div>}
              {n > list.length && <p style={{ margin: 0 }}><Link href={search}>{list.length ? tr(ALL[t], { city: c.name, n }) : tr('See pros farther away ({n})', { n })} →</Link></p>}</div>
          </div>);
      })}
      <h2 className="h3" style={{ marginTop: 26 }}>{tr('Nearby cities')}</h2>
      <div className="chips">{others.map((x) => <Link key={x.name} className="chip" href={`/near/${citySlug(x.name)}`}>{x.name}</Link>)}</div>
    </div></section>
  );
}
