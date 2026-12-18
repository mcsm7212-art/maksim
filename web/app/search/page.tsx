import { JOBS_COUNTER_MIN } from '@/lib/levels';
import Link from 'next/link';
import { cookies } from 'next/headers';
import ProCard, { priceFor } from '@/components/ProCard';
import SearchControls from '@/components/SearchControls';
import CompareToggle, { CompareBar } from '@/components/CompareToggle';
import { saveSearch, unsaveSearch } from '@/app/social/actions';
import { getMe } from '@/lib/auth';
import { similarPicks, FILTERS, SORTS, type Sort } from '@/lib/discovery';
import { pacificParts, slotLabel } from '@/lib/time';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import SearchBox from '@/components/SearchBox';
import { licenseNeeded, searchRanked, serviceById, TRADES, typoFix, usd, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listPros, openSlots, withBusy } from '@/lib/data';
import { getLoc } from '@/lib/loc';
import { covers, miles, proPoint } from '@/lib/geo';
import { mySaves } from '@/lib/social';
import { getLang } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { dangerOf, GAS_SERVICES } from '@/lib/danger';
import GasAlert from '@/components/GasAlert';
import DangerNote from '@/components/DangerNote';
import { visionEnabled } from '@/lib/vision';

export async function generateMetadata() { return { title: makeT(await getLang())('Find a pro') }; }
// A one-word problem (from the home page) first asks where: a clogged toilet and a clogged main line are different jobs.
const ASK: Record<string, { q: string; hint?: string; opts: [string, string][] }> = {
  clog: { q: 'Where is the water not draining?', hint: 'Several drains at once usually means the main sewer line.', opts: [['Sink', 'sink-tub-or-shower-drain-clearing'], ['Shower or tub', 'sink-tub-or-shower-drain-clearing'], ['Toilet', 'clogged-toilet'], ['Several places at once', 'main-sewer-line-clearing'], ['Not sure', 'plumbing-diagnostic-visit']] },
  leak: { q: 'Where is the water coming from?', hint: 'If water is spreading fast, close the main water valve first.', opts: [['Under a sink', 'under-sink-leak-repair'], ['A pipe in a wall, ceiling or floor', 'pipe-leak-repair'], ['Around the toilet base', 'toilet-reseal-wax-ring'], ['Water heater', 'water-heater-repair'], ['Not sure where', 'leak-detection']] },
};
const DIAG: Record<string, string> = { plumbing: 'plumbing-diagnostic-visit', electrical: 'electrical-diagnostic-visit', handyman: 'small-repairs-hourly' };
type SP = Promise<Record<string, string | undefined>>;

export default async function Search({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang);
  const svc = sp.svc ? serviceById(sp.svc) : undefined;
  const trade = (svc?.trade ?? (sp.trade && sp.trade in TRADES ? sp.trade : null)) as Trade | null;
  const exact = sp.exact === '1'; // "Search instead for" the words as typed: no typo fixing
  const matches = !svc && sp.q ? searchRanked(sp.q, trade, 4, exact).map((h) => h.s) : [];
  const fixed = matches.length && !exact ? typoFix(sp.q!, trade) : null; // "leek" was read as "leak": the page says so
  const danger = svc && GAS_SERVICES.has(svc.id) ? 'gas' : dangerOf(sp.q ?? '');
  // Words that describe a danger stay with the chosen job, so its warning stays on the next page too.
  const keepQ = sp.q && dangerOf(sp.q) ? sp.q : null;
  // Not sure which job? Show the pros of the most likely trade, not everyone.
  const guess = (!trade && matches[0]?.trade) as Trade | undefined;
  let pros = await listPros({ trade: trade ?? guess ?? null, serviceId: svc?.id });
  if (sp.online) pros = pros.filter((p) => p.online);
  if (sp.today && !sp.f) sp.f = 'today';
  const loc = await getLoc(sp.loc ?? null);
  // Sort and filters: from the address, or the visitor's last choice (remembered in a cookie).
  let pick = { sort: sp.sort, f: sp.f, lang: sp.lang, max: sp.max };
  let restored = false; // the filters on screen came from the last visit, not from this link: the page says so
  if (!sp.sf && !sp.sort && !sp.f && !sp.lang && !sp.max) {
    const saved = new URLSearchParams(decodeURIComponent((await cookies()).get('nf_sf')?.value ?? ''));
    pick = { sort: saved.get('sort') ?? undefined, f: saved.get('f') ?? undefined, lang: saved.get('lang') ?? undefined, max: saved.get('max') ?? undefined };
    restored = Boolean(pick.sort || pick.f || pick.lang || pick.max);
  }
  const sort: Sort = (SORTS as readonly string[]).includes(pick.sort ?? '') ? (pick.sort as Sort) : 'best';
  const filters = (pick.f ?? '').split(',').filter((x) => (FILTERS as readonly string[]).includes(x));
  const max = Number(pick.max) > 0 ? Number(pick.max) : null;
  // Handymen cannot take permit jobs or jobs over $1,000.
  if (svc) pros = pros.filter((p) => (p.trade !== 'handyman' && Boolean(p.license)) || !licenseNeeded(svc, priceFor(p, svc.id))); // jobs over $1,000 or with a permit need a CSLB license
  // My pros: hidden ones are left out, saved ones come first.
  const saves = await mySaves();
  pros = pros.filter((p) => saves.get(p.id) !== 'hidden');
  const me = await getMe();
  const sim = me ? await similarPicks(trade ?? guess ?? null, 24) : new Map<string, number>();
  const today = pacificParts(new Date());
  const dayOff = (iso: string) => { const p = pacificParts(new Date(iso)); return Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(today.y, today.m - 1, today.d)) / 864e5); };
  // List cards carry no booked times: the free times shown, sorted and filtered on are checked against the pros'
  // bookings first (one call for the whole list).
  pros = await withBusy(pros);
  type Row = { p: (typeof pros)[number]; d: number | null; cov: boolean | null; next: string | null; slots: string[]; price: number | null; jobs: number; sim: number; fav: number };
  const fromPrice = (p: (typeof pros)[number]) => { const v = p.services.map((x) => priceFor(p, x.id) ?? 1e9); return v.length ? Math.min(...v) : null; };
  let rows: Row[] = pros.map((p) => {
    const slots = openSlots(p, 7);
    const pp = loc.pt ? proPoint(p) : null;
    return { p, slots, next: slots[0] ?? null, d: loc.pt && pp ? Math.round(miles(loc.pt, pp)) : null, cov: covers(p, loc.pt),
      price: svc ? priceFor(p, svc.id) : fromPrice(p), jobs: svc ? (p.services.find((x) => x.id === svc.id)?.jobs ?? 0) : p.jobs,
      sim: sim.get(p.id) ?? 0, fav: Number(saves.get(p.id) === 'saved') };
  });
  const has = (f: string) => filters.includes(f);
  const before = rows;
  rows = rows.filter((r) => { const { p, slots, price, fav } = r; return (
    (!has('today') || slots.some((x) => dayOff(x) === 0)) && (!has('tomorrow') || slots.some((x) => dayOff(x) === 1)) &&
    (!has('weekend') || slots.some((x) => [0, 6].includes(pacificParts(new Date(x)).weekday))) && (!has('urgent') || p.urgent) &&
    (!has('lic') || p.verified.license) && (!has('id') || p.verified.id) && (!has('ins') || p.verified.insured) &&
    (!has('solo') || !p.company) && (!has('co') || Boolean(p.company)) && (!has('r45') || (p.reviewCount > 0 && (p.rating ?? 0) >= 4.5)) &&
    (!has('photos') || p.photos.length > 0) && (!has('area') || r.cov === true) && (!has('mine') || fav === 1) && (!pick.lang || p.languages.includes(pick.lang)) && (!max || (price != null && price <= max))); });
  const by = (f: (r: Row) => number | null, asc = true) => (a: Row, b: Row) => {
    const x = f(a), y = f(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return asc ? x - y : y - x;
  };
  const score = (r: Row) => (r.cov === true ? 15 : r.cov === false ? -10 : 0) + r.fav * 100 + Number(r.p.accepting) * 20 + Math.min(r.sim, 10) * 2 + ((r.p.rankScore ?? 4.2) - 4.2) * 15
    + (r.d != null ? Math.max(0, 10 - r.d / 3) : 0) + (r.next && dayOff(r.next) <= 1 ? 5 : 0) + Number(r.p.online) * 3;
  const order: Record<Sort, (a: Row, b: Row) => number> = {
    best: by(score, false), rating: by((r) => r.p.rankScore ?? r.p.rating, false), near: by((r) => r.d), similar: (a, b) => b.sim - a.sim || by(score, false)(a, b),
    soon: by((r) => (r.next ? Date.parse(r.next) : null)), price: by((r) => r.price), fast: by((r) => r.p.responseMin), jobs: by((r) => r.jobs, false),
  };
  rows = [...rows].sort((a, b) => b.fav - a.fav || Number(b.p.accepting) - Number(a.p.accepting) || order[sort](a, b));
  if (sort !== 'best') rows = [...rows].sort((a, b) => Number(b.p.accepting) - Number(a.p.accepting) || order[sort](a, b));
  // Why each pro is here: two short reasons, the chosen order first.
  const why = (r: Row) => {
    const out: string[] = [];
    const near = r.cov ? tr('📍 Works in your area') : r.cov === false ? tr('🚗 Outside their usual area: ask if they travel to you') : r.d != null && r.d <= 30 ? (r.d < 1 ? tr('📍 In your city') : tr('📍 {n} mi from you', { n: r.d })) : null;
    const simT = r.sim ? tr('👥 Liked by {n} clients with picks like yours', { n: r.sim }) : null;
    const soon = r.next ? `📅 ${tr('Free')} ${slotLabel(r.next, tr).join(' ')}` : null;
    const fast = r.p.responseMin ? tr('⏱ Usually replies in ~{n} min', { n: r.p.responseMin }) : null;
    const jobs = r.p.jobs >= JOBS_COUNTER_MIN && r.jobs > 0 ? tr(svc ? '🔧 {n} such jobs on NovaFides' : '🔧 {n} jobs on NovaFides', { n: r.jobs }) : null;
    const first = { near, similar: simT, soon, fast, jobs, best: null, rating: null, price: null }[sort];
    for (const x of [first, simT, near, soon, jobs, fast]) if (x && !out.includes(x) && out.length < 2) out.push(x);
    return out;
  };
  pros = rows.map((r) => r.p);
  const langs = [...new Set(rows.length ? pros.flatMap((p) => p.languages) : [])].sort();
  // Saved search ("tell me about new pros") for this trade and city.
  let watching = false;
  if (me && isLive()) {
    let q = (await supabaseServer()).from('saved_searches').select('id').eq('user_id', me.id);
    const wt = trade ?? guess ?? null; q = wt ? q.eq('trade', wt) : q.is('trade', null); q = loc.city ? q.eq('city', loc.city) : q.is('city', null);
    watching = Boolean((await q.limit(1)).data?.length);
  }
  const link = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    return `/search?${p}`;
  };
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{trade ? tr(TRADES[trade].name) : tr('All trades')}</div>
      <h2>{svc ? svcName(svc, lang) : sp.online ? tr('Online now') : tr('Find a pro')}</h2>
      {danger === 'gas' && <GasAlert t={tr} more />}
      {(danger === 'elec' || danger === 'flood') && <DangerNote t={tr} kind={danger} />}
      <div className="search-wide"><SearchBox initial={svc ? svcName(svc, lang) : sp.q ?? ''} trade={trade} loc={loc.text} vision={visionEnabled()} shown={danger} /></div>
      {loc.city && !loc.far && <p className="mu xs" style={{ marginTop: 8 }}>📍 {tr('Pros near {city} come first', { city: loc.city })}</p>}
      {loc.far && <p className="note xs" role="status" style={{ marginTop: 8 }}>📍 {tr('NovaFides works only in the Bay Area for now, from San Francisco to San Jose. {city} is outside it, so these pros may not travel there.', { city: loc.city ?? loc.text })}</p>}
      {fixed && <p className="mu xs" style={{ marginTop: 8 }}>{tr('Showing results for “{q}”.', { q: fixed })} <Link href={link({ exact: '1' })}>{tr('Search instead for “{q}”', { q: sp.q! })}</Link></p>}
      {loc.text && !loc.city && <p className="mu xs" style={{ marginTop: 8 }}>📍 {tr('We could not find “{loc}”. Try a Bay Area city or a ZIP code.', { loc: loc.text })}</p>}
      {filters.includes('today') && <p className="mu xs">{tr('Showing pros with open hours today by their schedule. The pro confirms the exact time.')}</p>}

      <div className="chips" style={{ marginTop: 16 }}>
        <Link className="chip" aria-pressed={!trade} href={link({ trade: null, svc: null })}>{tr('All')}</Link>
        {TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-pressed={trade === t} href={link({ trade: t, svc: null })}>{tr(TRADES[t].name)}</Link>)}
        <Link className="chip" aria-pressed={Boolean(sp.online)} href={link({ online: sp.online ? null : '1' })}>● {tr('Online now')}</Link>
      </div>
      {svc && <p className="mu sm" style={{ marginTop: 12 }}>{tr('Bay Area typical price: {lo}–{hi}.', { lo: usd(svc.lo), hi: usd(svc.hi) })} {svc.permit && tr('Permit usually required.')} <Link href={`/services/${svc.id}`}>{tr('What changes the price')} →</Link></p>}

      {!svc && sp.ask && ASK[sp.ask] && <div className="card askwhere" style={{ marginTop: 18, padding: 16 }}>
        <b>{tr(ASK[sp.ask].q)}</b>
        <div className="chips" style={{ marginTop: 10 }}>{ASK[sp.ask].opts.filter(([, id]) => serviceById(id)).map(([l, id]) => <Link key={l} className="chip" href={link({ svc: id, ask: null, q: keepQ, trade: null })}>{tr(l)}</Link>)}</div>
        {ASK[sp.ask].hint && <p className="mu xs" style={{ margin: '10px 0 0' }}>{tr(ASK[sp.ask].hint!)}</p>}
      </div>}
      {matches.length > 0 && <div className="card" style={{ marginTop: 18, padding: 16 }}>
        <b>{tr('What needs doing?')}</b>
        <div className="chips" style={{ marginTop: 10 }}>{matches.map((m) => <Link key={m.id} className="chip" href={link({ svc: m.id, q: keepQ, trade: null })}>{svcName(m, lang)}</Link>)}
          {DIAG[matches[0].trade] && <Link className="chip" href={link({ svc: DIAG[matches[0].trade], q: keepQ, trade: null })}>{tr('Not sure yet: diagnostic visit')}</Link>}</div>
        {guess && <p className="mu xs" style={{ margin: '10px 0 0' }}>{tr('Showing {trade} pros below.', { trade: tr(TRADES[guess].name).toLowerCase() })}</p>}
      </div>}
      {sp.q && !matches.length && !svc && <div className="card" style={{ marginTop: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <b>{tr('We did not find this exact job.')}</b>
        <span className="mu sm">{tr('Try other words, pick a trade above, or describe the problem with a photo: pros will tell you what it is.')}</span>
        <div className="chips"><Link className="btn sm" href={`/ask?${new URLSearchParams({ ...(trade ? { trade } : {}), q: sp.q })}`}>{tr('Describe the problem')}</Link><Link className="btn ghost sm" href="/questions">{tr('Ask the pros')}</Link></div>
      </div>}

      {/* Words that match no job: the list below is everybody, under its own heading, not a list of matches. */}
      {sp.q && !matches.length && !svc && rows.length > 0 && <h3 className="allpros">{tr('All pros on NovaFides')}</h3>}
      <SearchControls sort={sort} filters={filters} langs={langs} lang={pick.lang ?? ''} max={pick.max ?? ''} hasPrice={Boolean(svc)} few={rows.length < 2} restored={restored} />
      <div className="list" style={{ marginTop: 14 }}>
        {rows.map((r) => (
          <div key={r.p.id} className="pc-wrap">
            <ProCard pro={r.p} serviceId={svc?.id} saved={r.fav === 1} reasons={why(r)} />
            {!r.p.isDemo && rows.length > 1 && <CompareToggle slug={r.p.slug} name={r.p.name} />}
          </div>))}
        {!rows.length && before.length > 0 && (has('today') || has('tomorrow')) && <div className="card empty">{tr(has('today') ? 'No openings today.' : 'No openings tomorrow.')} <Link href={link({ f: filters.filter((f) => f !== 'today' && f !== 'tomorrow').join(',') || null, today: null, sort: 'soon', sf: '1' })}>{tr('See the next available time')} →</Link>{svc?.trade === 'plumbing' || trade === 'plumbing' ? <span className="mu xs" style={{ display: 'block', marginTop: 6 }}>{tr('Water spreading? Close the main water valve now; it stops the damage while you wait for a pro.')}</span> : null}</div>}
        {!rows.length && before.length > 0 && has('area') && !has('today') && !has('tomorrow') && <div className="card empty">{tr('No pro lists your area in their service area yet. {n} pros nearby may still travel to you: ask them.', { n: before.length })} <Link href={link({ f: filters.filter((f) => f !== 'area').join(',') || null, sf: '1' })}>{tr('Show them')} →</Link></div>}
        {!rows.length && !(before.length > 0 && (has('today') || has('tomorrow') || has('area'))) && <div className="card empty">{filters.length || pick.lang || max ? <>{tr('No pros match these filters.')} <Link href={link({ f: null, lang: null, max: null, today: null, sf: '1' })}>{tr('Clear filters')}</Link></> : (svc ? <>{tr('No pros on the site take this job yet.')} <Link href={`/ask?${new URLSearchParams({ ...((trade ?? guess) ? { trade: (trade ?? guess) as string } : {}), q: svcName(svc, lang) })}`}>{tr('Describe your job')}</Link> {tr('to the pros of this trade, or turn on an alert below for when one joins.')}</>
          : <>{tr('No pros of this trade are on the site yet.')} <Link href={`/questions?${new URLSearchParams({ ...((trade ?? guess) ? { trade: (trade ?? guess) as string } : {}), ...(sp.q ? { q: sp.q.slice(0, 140) } : {}) })}`}>{tr('Ask in Questions')}</Link>: {tr('verified pros answer there in public. Or turn on an alert below for when one joins.')}</>)}</div>}
      </div>
      <p className="mu xs" style={{ marginTop: 14 }}>🤝 {tr('Pros never pay for a place in this list. The order depends only on what you choose above.')}</p>
      {isLive() && <form action={watching ? unsaveSearch : saveSearch} className="savesearch">
        <input type="hidden" name="trade" value={trade ?? guess ?? ''} /><input type="hidden" name="city" value={loc.city ?? ''} /><input type="hidden" name="back" value={link({})} />
        <button className="btn ghost sm wrapbtn">{watching ? `🔕 ${tr('Stop alerts about new pros')}` : `🔔 ${tr('Tell me when a new pro joins here')}`}</button>
        <span className="mu xs">{[(trade ?? guess) ? tr(TRADES[(trade ?? guess) as Trade].name) : tr('All trades'), loc.city].filter(Boolean).join(' · ')}</span>
      </form>}
      <CompareBar label={tr('Compare')} />
    </div></section>
  );
}
