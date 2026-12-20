import { JOBS_COUNTER_MIN, showStars } from '@/lib/levels';
import Link from 'next/link';
import { cookies } from 'next/headers';
import ProCard, { jobPrice, priceFor } from '@/components/ProCard';
import SearchControls from '@/components/SearchControls';
import CompareToggle, { CompareBar } from '@/components/CompareToggle';
import { saveSearch, unsaveSearch } from '@/app/social/actions';
import { getMe } from '@/lib/auth';
import { similarPicks, FILTERS, SORTS, type Sort } from '@/lib/discovery';
import { pacificParts, slotLabel } from '@/lib/time';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import SearchBox from '@/components/SearchBox';
import SearchFold from '@/components/SearchFold';
import { licenseNeeded, searchRanked, serviceById, TRADES, typoFix, usd, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listPros, openSlots, withBusy } from '@/lib/data';
import { getLoc } from '@/lib/loc';
import { covers, miles, proPoint } from '@/lib/geo';
import { mySaves } from '@/lib/social';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName, type Lang } from '@/lib/i18n-core';
import { DAY_FILTERS, FILTER_LABEL, PRICE_CAPS, SORT_LABEL, TRADE_PROS } from '@/lib/search-ui';
import { dangerOf, GAS_SERVICES, worstDanger } from '@/lib/danger';
import GasAlert from '@/components/GasAlert';
import DangerNote from '@/components/DangerNote';
import { visionEnabled } from '@/lib/vision';

type Params = Record<string, string | undefined>;
type SP = Promise<Record<string, string | string[] | undefined>>;
/** A link with a word twice (?f=lic&f=id) gives the first one, not a list the page cannot read. */
const norm = (sp: Record<string, string | string[] | undefined>): Params => Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
/** What the search is for: the job, the trade (chosen, or guessed from the words), and the words matched to jobs.
 *  "All" chosen on purpose (trade=all) shows every trade, with no guess. */
function scopeOf(sp: Params) {
  const svc = sp.svc ? serviceById(sp.svc) : undefined;
  const trade = (svc?.trade ?? (sp.trade && Object.hasOwn(TRADES, sp.trade) ? sp.trade : null)) as Trade | null;
  const exact = sp.exact === '1'; // "Search instead for" the words as typed: no typo fixing
  const matches = !svc && sp.q ? searchRanked(sp.q, trade, 4, exact).map((h) => h.s) : [];
  // Not sure which job? Show the pros of the most likely trade, not everyone.
  const guess: Trade | undefined = !trade && sp.trade !== 'all' ? matches[0]?.trade : undefined;
  return { svc, trade, exact, matches, guess };
}
/** The page heading and the tab title say what and where: "Water heater repair · San Jose". */
function headOf(sp: Params, sc: ReturnType<typeof scopeOf>, city: string | null, lang: Lang) {
  const tr = makeT(lang); const t = sc.trade ?? sc.guess;
  const what = sc.svc ? svcName(sc.svc, lang) : sp.online ? tr('Online now') : t ? tr(TRADE_PROS[t]) : tr('All pros');
  return { what, where: city };
}
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const sp = norm(await searchParams); const lang = await getLang(); const loc = await getLoc(sp.loc ?? null);
  const h = headOf(sp, scopeOf(sp), loc.city && !loc.far ? loc.city : null, lang);
  return { title: [h.what, h.where].filter(Boolean).join(' · ') };
}
// A one-word problem (from the home page) first asks where: a clogged toilet and a clogged main line are different jobs.
const ASK: Record<string, { q: string; hint?: string; opts: [string, string][] }> = {
  clog: { q: 'Where is the water not draining?', hint: 'Several drains at once usually means the main sewer line.', opts: [['Sink', 'sink-tub-or-shower-drain-clearing'], ['Shower or tub', 'sink-tub-or-shower-drain-clearing'], ['Toilet', 'clogged-toilet'], ['Several places at once', 'main-sewer-line-clearing'], ['Not sure', 'plumbing-diagnostic-visit']] },
  leak: { q: 'Where is the water coming from?', hint: 'If water is spreading fast, close the main water valve first.', opts: [['Under a sink', 'under-sink-leak-repair'], ['A pipe in a wall, ceiling or floor', 'pipe-leak-repair'], ['Around the toilet base', 'toilet-reseal-wax-ring'], ['Water heater', 'water-heater-repair'], ['Not sure where', 'leak-detection']] },
};
const DIAG: Record<string, string> = { plumbing: 'plumbing-diagnostic-visit', electrical: 'electrical-diagnostic-visit', handyman: 'small-repairs-hourly' };

export default async function Search({ searchParams }: { searchParams: SP }) {
  const sp = norm(await searchParams); const lang = await getLang(); const tr = makeT(lang);
  const sc = scopeOf(sp); const { svc, trade, exact, matches, guess } = sc;
  const fixed = matches.length && !exact ? typoFix(sp.q!, trade) : null; // "leek" was read as "leak": the page says so
  // A danger read with a typo fixed ("gas leek") keeps its warning, also when the words are searched as typed.
  const readAs = fixed ?? (sp.q ? typoFix(sp.q, trade) : null);
  const danger = svc && GAS_SERVICES.has(svc.id) ? 'gas' : worstDanger(sp.q, readAs);
  // Words that describe a danger stay with the chosen job, so its warning stays on the next page too.
  const keepQ = sp.q && dangerOf(sp.q) ? sp.q : readAs && dangerOf(readAs) ? readAs : null;
  let pros = await listPros({ trade: trade ?? guess ?? null, serviceId: svc?.id });
  if (sp.online) pros = pros.filter((p) => p.online);
  if (sp.today && !sp.f) sp.f = 'today';
  const loc = await getLoc(sp.loc ?? null);
  // Sort and filters: from the address, or the visitor's last choice (remembered in a cookie).
  let pick = { sort: sp.sort, f: sp.f, lang: sp.lang, max: sp.max };
  let restored = false; // the filters on screen came from the last visit, not from this link: the page says so
  if (!sp.sf && !sp.sort && !sp.f && !sp.lang && !sp.max) {
    let raw = ''; try { raw = decodeURIComponent((await cookies()).get('nf_sf')?.value ?? ''); } catch { /* a broken cookie is no choice */ }
    const saved = new URLSearchParams(raw);
    // Today and Tomorrow are days, not habits: a choice made on another day is not brought back (it would hide pros
    // without a word). A price cap belongs to the job it was set for, so it is not brought back either.
    const f = (saved.get('f') ?? '').split(',').filter((x) => x !== 'today' && x !== 'tomorrow').join(',');
    pick = { sort: saved.get('sort') ?? undefined, f: f || undefined, lang: saved.get('lang') ?? undefined, max: undefined };
    restored = Boolean(pick.sort || pick.f || pick.lang);
  }
  const sort: Sort = (SORTS as readonly string[]).includes(pick.sort ?? '') ? (pick.sort as Sort) : 'best';
  // One day at a time: an old link with Today and Tomorrow keeps the first.
  const filters = [...new Set((pick.f ?? '').split(',').filter((x) => (FILTERS as readonly string[]).includes(x)))]
    .filter((x, i, a) => !DAY_FILTERS.includes(x) || a.findIndex((y) => DAY_FILTERS.includes(y)) === i);
  // Price caps are chosen for one job (the chips show only with a job), so they apply only to a job, and only the caps
  // offered as chips (an amount with no chip could not be seen or turned off).
  const max = svc && PRICE_CAPS.includes(pick.max ?? '') ? Number(pick.max) : null;
  // Handymen cannot take permit jobs or jobs over $1,000.
  if (svc) pros = pros.filter((p) => (p.trade !== 'handyman' && Boolean(p.license)) || !licenseNeeded(svc, jobPrice(p, svc.id))); // jobs of $1,000 or more (a smallest job counts) or with a permit need a CSLB license
  // My pros: hidden ones are left out, saved ones come first.
  const saves = await mySaves();
  // Pros this client hid who fit the search: an empty list then says so instead of "no pros on the site".
  const hiddenN = pros.filter((p) => saves.get(p.id) === 'hidden').length;
  pros = pros.filter((p) => saves.get(p.id) !== 'hidden');
  const me = await getMe();
  const sim = me ? await similarPicks(trade ?? guess ?? null, 24) : new Map<string, number>();
  const today = pacificParts(new Date());
  const dayOff = (iso: string) => { const p = pacificParts(new Date(iso)); return Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(today.y, today.m - 1, today.d)) / 864e5); };
  // List cards carry no booked times: the free times shown, sorted and filtered on are checked against the pros'
  // bookings first (one call for the whole list).
  pros = await withBusy(pros);
  type Row = { p: (typeof pros)[number]; d: number | null; dr: number | null; cov: boolean | null; next: string | null; shown: string | null; slots: string[]; price: number | null; jobs: number; sim: number; fav: number };
  const has = (f: string) => filters.includes(f);
  // "Weekend" is the coming Saturday and Sunday (on a Sunday, today only), never part of the weekend after it.
  const wkDays = today.weekday === 0 ? [0] : [6 - today.weekday, 7 - today.weekday];
  const weekend = (iso: string) => wkDays.includes(dayOff(iso));
  // The free time a card shows, and "Available soonest" sorts by: the first one on the chosen day, else the first one.
  const pickSlot = (slots: string[]) => (has('today') ? slots.find((x) => dayOff(x) === 0) : has('tomorrow') ? slots.find((x) => dayOff(x) === 1) : has('weekend') ? slots.find(weekend) : slots[0]) ?? null;
  const fromPrice = (p: (typeof pros)[number]) => { const v = p.services.map((x) => priceFor(p, x.id) ?? 1e9); return v.length ? Math.min(...v) : null; };
  let rows: Row[] = pros.map((p) => {
    const slots = openSlots(p, 7);
    const pp = loc.pt ? proPoint(p) : null;
    // Sorted by the exact distance; only the card rounds it (1.49 mi never comes before 0.51 mi).
    const dr = loc.pt && pp ? miles(loc.pt, pp) : null;
    return { p, slots, next: slots[0] ?? null, shown: pickSlot(slots), d: dr != null ? Math.round(dr) : null, dr, cov: covers(p, loc.pt),
      price: svc ? priceFor(p, svc.id) : fromPrice(p), jobs: svc ? (p.services.find((x) => x.id === svc.id)?.jobs ?? 0) : p.jobs,
      sim: sim.get(p.id) ?? 0, fav: Number(saves.get(p.id) === 'saved') };
  });
  const before = rows;
  // One test per choice, so the page can also say how many pros each choice is hiding (the other choices stay on).
  const tests: Record<string, (r: Row) => boolean> = {
    today: (r) => r.slots.some((x) => dayOff(x) === 0), tomorrow: (r) => r.slots.some((x) => dayOff(x) === 1), weekend: (r) => r.slots.some(weekend),
    urgent: (r) => r.p.urgent, lic: (r) => r.p.verified.license, id: (r) => r.p.verified.id, ins: (r) => r.p.verified.insured,
    // A technician is in a company also while clients cannot see that company yet (it is being checked).
    solo: (r) => !r.p.company && !r.p.inCompany, co: (r) => Boolean(r.p.company || r.p.inCompany),
    // ★ 4.5+ only where the card shows the stars (from three reviews): one happy review is not a 4.5 rating.
    r45: (r) => showStars(r.p) && (r.p.rating ?? 0) >= 4.5, photos: (r) => r.p.photos.length > 0, area: (r) => r.cov === true, mine: (r) => r.fav === 1,
    lang: (r) => r.p.languages.includes(pick.lang ?? ''),
    // A pro's smallest job counts too: "$150" from a pro who takes jobs from $500 is not under $200.
    max: (r) => r.price != null && Math.max(r.price, r.p.minJob ?? 0) <= (max ?? Infinity),
  };
  // "Works in my area" needs a place: without one it would hide everybody, so it waits for a city or ZIP.
  const areaWaits = has('area') && !loc.pt;
  const active = [...filters.filter((f) => !(f === 'area' && areaWaits)), ...(pick.lang ? ['lang'] : []), ...(max ? ['max'] : [])];
  const pass = (r: Row, skip?: string) => active.every((k) => k === skip || tests[k](r));
  rows = before.filter((r) => pass(r));
  const without = (k: string) => before.filter((r) => pass(r, k)).length;
  const by = (f: (r: Row) => number | null, asc = true) => (a: Row, b: Row) => {
    const x = f(a), y = f(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return asc ? x - y : y - x;
  };
  const score = (r: Row) => (r.cov === true ? 15 : r.cov === false ? -10 : 0) + r.fav * 100 + Number(r.p.accepting) * 20 + Math.min(r.sim, 10) * 2 + ((r.p.rankScore ?? 4.2) - 4.2) * 15
    + (r.dr != null ? Math.max(0, 10 - r.dr / 3) : 0) + (r.next && dayOff(r.next) <= 1 ? 5 : 0) + Number(r.p.online) * 3;
  const order: Record<Sort, (a: Row, b: Row) => number> = {
    best: by(score, false),
    // Top rated: pros whose stars show (three reviews or more) first, so a pro with no reviews never tops rated pros.
    rating: (a, b) => Number(showStars(b.p)) - Number(showStars(a.p)) || by((r) => r.p.rankScore ?? r.p.rating, false)(a, b),
    near: by((r) => r.dr), similar: (a, b) => b.sim - a.sim || by(score, false)(a, b),
    soon: by((r) => (r.shown ? Date.parse(r.shown) : null)), price: by((r) => (r.price != null ? Math.max(r.price, r.p.minJob ?? 0) : null)), fast: by((r) => r.p.responseMin), jobs: by((r) => r.jobs, false),
  };
  // Real pros before demo profiles, and pros taking jobs before paused ones, in every order; then "Best for you"
  // puts the client's saved pros first.
  rows = [...rows].sort((a, b) => Number(a.p.isDemo) - Number(b.p.isDemo) || Number(b.p.accepting) - Number(a.p.accepting) || (sort === 'best' ? b.fav - a.fav : 0) || order[sort](a, b));
  // Why each pro is here: two short reasons, the chosen order first.
  const why = (r: Row) => {
    const out: string[] = [];
    const near = r.cov ? tr('📍 Works in your area') : r.cov === false ? tr('🚗 Outside their usual area: ask if they travel to you') : r.d != null && r.d <= 30 ? (r.d < 1 ? tr('📍 In your city') : nForm(r.d, lang, FORMS.mi)) : null;
    const simT = r.sim ? nForm(r.sim, lang, FORMS.liked) : null;
    const fast = r.p.responseMin ? tr('⏱ Usually replies in ~{n} min', { n: r.p.responseMin }) : sort === 'fast' ? tr('⏱ No reply time yet') : null;
    const jobs = r.p.jobs >= JOBS_COUNTER_MIN && r.jobs > 0 ? nForm(r.jobs, lang, svc ? FORMS.suchJobs : FORMS.jobs) : null;
    // The free time has its own line on the card (shownSlot below), so it is not one of the reasons.
    const first = { near, similar: simT, soon: null, fast, jobs, best: null, rating: null, price: null }[sort];
    for (const x of [first, simT, near, jobs, fast]) if (x && !out.includes(x) && out.length < 2) out.push(x);
    return out;
  };
  pros = rows.map((r) => r.p);
  // Languages of all the pros here (not only those left after the filters), and always the one chosen, so it can be
  // turned off again.
  const langs = [...new Set([...before.flatMap((r) => r.p.languages), ...(pick.lang ? [pick.lang] : [])])].sort();
  const head = headOf(sp, sc, loc.city && !loc.far ? loc.city : null, lang);
  // Ways out of an empty list: each choice the client could drop, with the pros it would bring back.
  const drops = rows.length ? [] : active.map((k) => ({ k, n: without(k) })).filter((x) => x.n > 0);
  const dropLink = (k: string) => (k === 'lang' ? link({ ...cur, lang: null, sf: '1' }) : k === 'max' ? link({ ...cur, max: null, sf: '1' })
    : link({ ...cur, f: filters.filter((f) => f !== k).join(',') || null, today: null, sf: '1' }));
  const dropName = (k: string) => (k === 'lang' ? pick.lang! : k === 'max' ? tr('Price up to') + ` $${max!.toLocaleString('en-US')}` : tr(FILTER_LABEL[k] ?? k));
  // How many pros each choice would leave (the other choices stay on): shown on the filter chips, and a choice that
  // would leave nobody is greyed out instead of leading to an empty page.
  const counts: Record<string, number> = {};
  // A day chip replaces the day that is on (one day at a time), so its number leaves that day out.
  const dayOn = filters.find((f) => DAY_FILTERS.includes(f));
  // A pro whose booked times could not be read may be free on any day: no day is promised or ruled out for them.
  const calUnknown = (r: Row) => Boolean(r.p.busyUnknown) && r.p.accepting && !r.p.isDemo;
  // With such a pro among the candidates, a day chip's number, and every number while a day is on, could be a false 0
  // that greys a chip out: those numbers are not shown (the chips stay usable).
  const dayDoubt = before.some(calUnknown);
  for (const k of Object.keys(tests)) if (k !== 'lang' && k !== 'max' && !active.includes(k) && !(k === 'area' && !loc.pt) && !(dayDoubt && (dayOn || DAY_FILTERS.includes(k)))) counts[k] = before.filter((r) => pass(r, DAY_FILTERS.includes(k) ? dayOn : undefined) && tests[k](r)).length;
  const langCounts: Record<string, number> = dayDoubt && dayOn ? {} : Object.fromEntries(langs.map((l) => [l, before.filter((r) => pass(r, 'lang') && r.p.languages.includes(l)).length]));
  const priceCounts: Record<string, number> = svc && !(dayDoubt && dayOn) ? Object.fromEntries(PRICE_CAPS.map((m) => [m, before.filter((r) => pass(r, 'max') && r.price != null && Math.max(r.price, r.p.minJob ?? 0) <= Number(m)).length])) : {};
  // Nobody free today: pros on urgent call right now, with the other choices kept.
  const urgentNow = !rows.length && has('today') ? before.filter((r) => r.p.urgent && pass(r, 'today')).length : 0;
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
  // The choices on screen, also those brought back from the last visit (they are not in the address): a link that
  // changes one choice keeps the others ("sf=1" then stops the page bringing the old ones back).
  const cur = { sort: sort === 'best' ? null : sort, f: filters.join(',') || null, lang: pick.lang ?? null, max: max ? String(max) : null };
  // Which empty-list message shows: the day that empties the list, else the area, else the general one.
  const emptyDay = !rows.length && dayOn != null && without(dayOn) > 0;
  const emptyArea = !rows.length && !emptyDay && has('area') && !areaWaits && without('area') > 0;
  // Booked times that could not be read are not "no openings"; and "the next available time" only when there is one.
  const dayUnknown = emptyDay && before.some((r) => pass(r, dayOn) && calUnknown(r));
  const laterFree = emptyDay && before.some((r) => pass(r, dayOn) && r.slots.length > 0);
  const noDay = filters.filter((f) => !DAY_FILTERS.includes(f)).join(',') || null;
  // What the search is for, named in the empty messages ("Plumbers: no pros are online right now").
  const what = svc ? svcName(svc, lang) : (trade ?? guess) ? tr(TRADE_PROS[(trade ?? guess) as Trade]) : null;
  // Few pros left (1 to 3): the choices hiding the most other pros of this search, each with how many it brings back.
  const more = rows.length > 0 && rows.length <= 3 ? active.map((k) => ({ k, n: without(k) - rows.length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3) : [];
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr('Find a pro')}</div>
      <h1 className="pt">{head.what}{head.where && <span className="pt-where"> · {head.where}</span>}</h1>
      {danger === 'gas' && <GasAlert t={tr} more />}
      {(danger === 'elec' || danger === 'flood') && <DangerNote t={tr} kind={danger} />}
      {/* The box searches the chosen trade only when the client chose it: words typed over a job's name ("outlet" on a
          plumbing job) search every trade. */}
      {/* On a phone the box folds into one line once a search is made (a job, words, a trade, a day or a filter), so the
          first pros show on the first screen; the bare search page keeps the full box. */}
      <SearchFold key={[svc ? svc.id : sp.q ?? '', sp.trade ?? '', loc.text ?? '', svc || sp.q || sp.trade || sp.today || sp.online || sp.f || sp.sort || sp.ask || sp.lang ? 'f' : 'o'].join('|')} folded={Boolean(svc || sp.q || sp.trade || sp.today || sp.online || sp.f || sp.sort || sp.ask || sp.lang)} summary={(svc ? svcName(svc, lang) : sp.q) ? [svc ? svcName(svc, lang) : sp.q, loc.text].filter(Boolean).join(' · ') : tr('Search by job, symptom or trade')}>
        <div className="search-wide"><SearchBox initial={svc ? svcName(svc, lang) : sp.q ?? ''} trade={svc ? null : trade} loc={loc.text} vision={visionEnabled()} shown={danger} /></div>
      </SearchFold>
      {/* Only "Nearest" puts the nearest first; "Best for you" weighs the area with the client's saved pros and the rest
          (explained under "How is this order chosen?"). */}
      {loc.city && !loc.far && (sort === 'near' ? <p className="mu xs" style={{ marginTop: 8 }}>📍 {tr('Pros near {city} come first', { city: loc.city })}</p>
        : <p className="mu xs" style={{ marginTop: 8 }}>📍 {tr('Searching near {city}', { city: loc.city })} · <Link href={link({ ...cur, sort: 'near', sf: '1' })}>{tr('Nearest first')}</Link></p>)}
      {loc.far && <p className="note xs" role="status" style={{ marginTop: 8 }}>📍 {tr('NovaFides works only in the Bay Area for now, from San Francisco to San Jose. {city} is outside it, so these pros may not travel there.', { city: loc.city ?? loc.text })}</p>}
      {fixed && <p className="mu xs" style={{ marginTop: 8 }}>{tr('Showing results for “{q}”.', { q: fixed })} <Link href={link({ exact: '1' })}>{tr('Search instead for “{q}”', { q: sp.q! })}</Link></p>}
      {loc.text && !loc.city && <p className="mu xs" style={{ marginTop: 8 }}>📍 {tr('We could not find “{loc}”. Try a Bay Area city or a ZIP code.', { loc: loc.text })}</p>}
      {filters.includes('today') && <p className="mu xs">{tr('Showing pros with open hours today by their schedule. The pro confirms the exact time.')}</p>}
      {areaWaits && <p className="mu xs">📍 {tr('Add your city or ZIP above to use “Works in my area”.')}</p>}

      {/* The trade shown is marked, also when it was guessed from the words; "All" then really shows every trade. */}
      <nav className="chips trade-row" style={{ marginTop: 16 }} aria-label={tr('Trades')}>
        <Link className="chip" aria-current={!trade && !guess ? 'true' : undefined} href={link({ trade: sp.q ? 'all' : null, svc: null, max: null })}>{tr('All')}</Link>
        {TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={(trade ?? guess) === t ? 'true' : undefined} href={link({ trade: t, svc: null, max: null })}>{tr(TRADES[t].name)}</Link>)}
        {/* "Online now" is a switch beside the trades, not a trade: marked as on, never as the current trade. */}
        <Link className={`chip${sp.online ? ' is-on' : ''}`} href={link({ online: sp.online ? null : '1' })}>● {tr('Online now')}{sp.online && <span className="sr-only"> ({tr('turned on')})</span>}</Link>
      </nav>
      {svc && <p className="mu sm" style={{ marginTop: 12 }}>{tr('Bay Area typical price: {lo}–{hi}.', { lo: usd(svc.lo), hi: usd(svc.hi) })} {svc.permit && tr('Permit usually required.')} <Link href={`/services/${svc.id}`}>{tr('What changes the price')} →</Link></p>}

      {!svc && sp.ask && Object.hasOwn(ASK, sp.ask) && <div className="card askwhere" style={{ marginTop: 18, padding: 16 }}>
        <b>{tr(ASK[sp.ask].q)}</b>
        <div className="chips" style={{ marginTop: 10 }}>{ASK[sp.ask].opts.filter(([, id]) => serviceById(id)).map(([l, id]) => <Link key={l} className="chip" href={link({ svc: id, ask: null, q: keepQ, trade: null, max: null })}>{tr(l)}</Link>)}</div>
        {ASK[sp.ask].hint && <p className="mu xs" style={{ margin: '10px 0 0' }}>{tr(ASK[sp.ask].hint!)}</p>}
      </div>}
      {matches.length > 0 && <div className="card" style={{ marginTop: 18, padding: 16 }}>
        <b>{tr('What needs doing?')}</b>
        <div className="chips jobs-row" style={{ marginTop: 10 }}>{matches.map((m) => <Link key={m.id} className="chip" href={link({ svc: m.id, q: keepQ, trade: null, max: null })}>{svcName(m, lang)}</Link>)}
          {DIAG[matches[0].trade] && <Link className="chip" href={link({ svc: DIAG[matches[0].trade], q: keepQ, trade: null, max: null })}>{tr('Not sure yet: diagnostic visit')}</Link>}</div>
        {guess && <p className="mu xs" style={{ margin: '10px 0 0' }}>{tr('Showing {trade} pros below.', { trade: tr(TRADES[guess].name).toLowerCase() })}</p>}
      </div>}
      {sp.q && !matches.length && !svc && <div className="card" style={{ marginTop: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <b>{tr('We did not find this exact job.')}</b>
        <span className="mu sm">{tr('Try other words, pick a trade above, or describe the problem with a photo: pros will tell you what it is.')}</span>
        <div className="chips"><Link className="btn sm" href={`/ask?${new URLSearchParams({ ...(trade ? { trade } : {}), q: sp.q })}`}>{tr('Describe the problem')}</Link><Link className="btn ghost sm" href="/questions">{tr('Ask the pros')}</Link></div>
      </div>}

      {/* Words that match no job: the list below is everybody, under its own heading, not a list of matches. */}
      {sp.q && !matches.length && !svc && rows.length > 0 && <h2 className="allpros">{trade ? tr('All pros: {trade}', { trade: tr(TRADES[trade].name) }) : tr('All pros on NovaFides')}</h2>}
      <SearchControls sort={sort} filters={filters} langs={langs} lang={pick.lang ?? ''} max={max ? String(max) : ''} hasPrice={Boolean(svc)} few={rows.length < 2} restored={restored} counts={counts} langCounts={langCounts} priceCounts={priceCounts} />
      {/* How many pros the choices leave, said again (to screen readers too) after every change; beside it, how the order
          is made, one tap away. */}
      <div className="res-head">
        <p className="mu sm res-count" role="status">{nForm(rows.length, lang, FORMS.found)}</p>
        {rows.length > 1 && <details className="mu xs sctl-why"><summary>{tr('How is this order chosen?')}</summary>{tr('“{label}” puts first: pros who work in your area, your saved pros, pros with open time soon, a steady rating, and pros chosen by clients with picks like yours. Places in the list are never sold.', { label: tr(SORT_LABEL.best) })}</details>}
      </div>
      {/* A heading over the list for screen readers (the pro names below are its sub-headings), unless "All pros" says it. */}
      {rows.length > 0 && !(sp.q && !matches.length && !svc) && <h2 className="sr-only">{tr('Pros for this search')}</h2>}
      <div className="list" style={{ marginTop: 8 }}>
        {rows.map((r) => (
          <div key={r.p.id} className="pc-wrap">
            <ProCard pro={r.p} serviceId={svc?.id} saved={r.fav === 1} reasons={why(r)} next={r.shown} showNext />
            {!r.p.isDemo && rows.length > 1 && <CompareToggle slug={r.p.slug} name={r.p.name} />}
          </div>))}
        {more.length > 0 && <div className="card few-more"><h2>{tr('More pros for this search')}</h2>
          <span className="chips">{more.map((d) => <Link key={d.k} className="chip" href={dropLink(d.k)}>✕ {dropName(d.k)} · {nForm(d.n, lang, FORMS.more)}</Link>)}</span></div>}
        {/* Empty list: say which choice empties it, and offer only ways out that bring pros back (the others stay on). */}
        {emptyDay && <div className="card empty">{dayUnknown ? tr('We could not check the pros’ open times just now. Try again in a few minutes.') : (() => { const [one, more] = ((what
          ? { today: ['{what}: no openings today.', '{what}: no openings today with these filters.'], tomorrow: ['{what}: no openings tomorrow.', '{what}: no openings tomorrow with these filters.'], weekend: ['{what}: no openings this weekend.', '{what}: no openings this weekend with these filters.'] }
          : { today: ['No openings today.', 'No openings today with these filters.'], tomorrow: ['No openings tomorrow.', 'No openings tomorrow with these filters.'], weekend: ['No openings this weekend.', 'No openings this weekend with these filters.'] }) as Record<string, [string, string]>)[dayOn!];
          return tr(active.length > 1 ? more : one, what ? { what } : undefined); })()} {laterFree && !dayUnknown
          ? <Link href={link({ ...cur, f: noDay, today: null, sort: 'soon', sf: '1' })}>{tr('See the next available time')} · {nForm(without(dayOn!), lang, FORMS.pros)} →</Link>
          : <>{!dayUnknown && <>{tr('No open time this week: ask for a time')}. </>}<Link href={link({ ...cur, f: noDay, today: null, sf: '1' })}>{tr('Show them')} · {nForm(without(dayOn!), lang, FORMS.pros)} →</Link></>}
          {/* Other filters on too: the same one-tap ways out as the plain empty list (the day itself is the link above). */}
          {active.length > 1 && <>{!dayUnknown && drops.some((d) => d.k !== dayOn) && <span className="chips" style={{ marginTop: 8 }}>{drops.filter((d) => d.k !== dayOn).map((d) => <Link key={d.k} className="chip" href={dropLink(d.k)}>✕ {dropName(d.k)} · {nForm(d.n, lang, FORMS.found)}</Link>)}</span>}
            <span style={{ display: 'block', marginTop: 6 }}><Link href={link({ sort: cur.sort, f: null, lang: null, max: null, today: null, sf: '1' })}>{tr('Clear filters')}</Link></span></>}
          {urgentNow > 0 && <span style={{ display: 'block', marginTop: 6 }}>⚡ <Link href={link({ ...cur, f: [...filters.filter((f) => !DAY_FILTERS.includes(f)), 'urgent'].join(','), today: null, sf: '1' })}>{tr('Urgent calls')}: {nForm(urgentNow, lang, FORMS.found)} →</Link></span>}
          {svc?.trade === 'plumbing' || (trade ?? guess) === 'plumbing' ? <span className="mu xs" style={{ display: 'block', marginTop: 6 }}>{tr('Water spreading? Close the main water valve now; it stops the damage while you wait for a pro.')}</span> : null}</div>}
        {emptyArea && <div className="card empty">{tr(active.length > 1 ? 'With these filters, no pro lists your area in their service area yet.' : 'No pro lists your area in their service area yet.')} {nForm(without('area'), lang, FORMS.travel)} <Link href={link({ ...cur, f: filters.filter((f) => f !== 'area').join(',') || null, today: null, sf: '1' })}>{tr('Show them')} →</Link></div>}
        {!rows.length && !emptyDay && !emptyArea && <div className="card empty">{active.length ? <>{tr('No pros match these filters.')}
          {drops.length > 0 && <span className="chips" style={{ marginTop: 8 }}>{drops.map((d) => <Link key={d.k} className="chip" href={dropLink(d.k)}>✕ {dropName(d.k)} · {nForm(d.n, lang, FORMS.found)}</Link>)}</span>}
          <span style={{ display: 'block', marginTop: 6 }}><Link href={link({ sort: cur.sort, f: null, lang: null, max: null, today: null, sf: '1' })}>{tr('Clear filters')}</Link></span></>
          : hiddenN > 0 ? <>{tr('No pros to show: you hid the ones who fit this search.')} <Link href="/my-pros">{tr('My pros')} →</Link></>
          : sp.online ? <>{what ? tr('{what}: no pros are online right now.', { what }) : tr('No pros are online right now.')} <Link href={link({ online: null })}>{tr('All pros')} →</Link></>
          : (svc ? <>{tr('{what}: no pros are available on the site right now.', { what: what! })} <Link href={`/ask?${new URLSearchParams({ ...((trade ?? guess) ? { trade: (trade ?? guess) as string } : {}), q: svcName(svc, lang) })}`}>{tr('Describe your job')}</Link> {tr('to the pros of this trade, or turn on an alert below for when one joins.')}</>
          : <>{what ? tr('{what}: no pros are available on the site right now.', { what }) : tr('No pros are available on the site right now.')} <Link href={`/questions?${new URLSearchParams({ ...((trade ?? guess) ? { trade: (trade ?? guess) as string } : {}), ...(sp.q ? { q: sp.q.slice(0, 140) } : {}) })}`}>{tr('Ask in Questions')}</Link>: {tr('verified pros answer there in public. Or turn on an alert below for when one joins.')}</>)}</div>}
      </div>
      <p className="mu xs" style={{ marginTop: 14 }}>🤝 {tr('Pros never pay for a place in this list. The order comes from your choices above, your saved pros and each pro’s record.')} {tr('Your request is never sold or passed to anyone you did not choose. Pros do not pay us for your contact.')}</p>
      {isLive() && <form action={watching ? unsaveSearch : saveSearch} className="savesearch">
        <input type="hidden" name="trade" value={trade ?? guess ?? ''} /><input type="hidden" name="city" value={loc.city ?? ''} /><input type="hidden" name="back" value={link({})} />
        <button className="btn ghost sm wrapbtn">{watching ? `🔕 ${tr('Stop alerts about new pros')}` : `🔔 ${tr('Tell me when a new pro joins here')}`}</button>
        <span className="mu xs">{[(trade ?? guess) ? tr(TRADES[(trade ?? guess) as Trade].name) : tr('All trades'), loc.city].filter(Boolean).join(' · ')}</span>
      </form>}
      <CompareBar label={tr('Compare')} svc={svc?.id} />
    </div></section>
  );
}
