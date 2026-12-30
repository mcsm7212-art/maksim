import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { isValidElement } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AlertAnswer from './AlertAnswer';
import CompanyCard from '@/components/CompanyCard';
import CompareToggle, { CompareBar } from '@/components/CompareToggle';
import DangerNote from '@/components/DangerNote';
import GasAlert from '@/components/GasAlert';
import ProCard, { atLeast, jobPrice } from '@/components/ProCard';
import { takesVisits } from '@/lib/pro-price';
import SearchBox from '@/components/SearchBox';
import SearchControls from '@/components/SearchControls';
import { guideEnabled, guideKey } from '@/lib/guide-context';
import { GuideReview } from '@/components/guide/GuideReview';
import { START_LIMITS, deadlineLabel, offerDifference, slotPicker, startLimit } from '@/lib/guide-offers';
import SearchFold from '@/components/SearchFold';
import NotesOff from '@/components/NotesOff';
import Press from '@/components/Press';
import { saveSearch, unsaveSearch } from '@/app/social/actions';
import { getMe } from '@/lib/auth';
import { cityOf } from '@/lib/areas';
import { canTakeJob, licenseNeeded, priceUnit, serviceById, TRADES, usd, type Service, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { searchRanked, typoFix } from '@/lib/find-jobs';
import { companyScores, getCompany, listPros, withBusy } from '@/lib/data';
import { dangerOf, GAS_SERVICES, gasDenied, gasPlanned, worstDanger } from '@/lib/danger';
import { JOB_DANGER, worst } from '@/lib/job-danger';
import { ownFit } from '@/lib/find-own';
import { holdsName, placeSaid } from '@/lib/find-typing';
import { houseSpot } from '@/lib/house';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName, type Lang } from '@/lib/i18n-core';
import { JOBS_COUNTER_MIN } from '@/lib/levels';
import { askReaches } from '@/lib/ask-reach';
import { askJob, canAsk } from '@/lib/ask-who';
import { getLoc } from '@/lib/loc';
import { nearbyPros } from '@/lib/nearby-pros';
import { findByName, type NameHit } from '@/lib/names-index';
import { notesOff } from '@/lib/notes-off';
import { ownPros } from '@/lib/own-pros';
import { comesTo, inOrder, shownStars } from '@/lib/rank';
import { read } from '@/lib/read';
import { candidate, countLines as countBy, isCompany, lineKey, personKey, toLines, type Cand, type Line } from '@/lib/results';
import { confident } from '@/lib/search';
import { askedHref, nobodyFor, placeIn, whoAsked } from '@/lib/who-asked';
import { COMMON_JOBS, DAY_FILTERS, FILTER_LABEL, FILTERS, KIND_FILTERS, lastingFilters, ORDER_SAY, PRICE_CAPS, SORTS, TRADE_PROS, type Sort } from '@/lib/search-ui';
import { listSaves, myBlocked } from '@/lib/list-saves';
import { replyTime } from '@/lib/reply-time';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { askDay, pacificToday, slotLabel } from '@/lib/time';
import { visionEnabled } from '@/lib/vision';

type Params = Record<string, string | undefined>;
type SP = Promise<Record<string, string | string[] | undefined>>;
/** A link with a word twice (?f=lic&f=id) gives the first one, not a list the page cannot read. No word is longer than the box
 *  takes (300 signs): a text of thousands in the address would keep the server busy. */
const norm = (sp: Record<string, string | string[] | undefined>): Params => Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v)?.slice(0, 300)]));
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
  const sc = scopeOf(sp), h = headOf(sp, sc, loc.city && !loc.far ? loc.city : null, lang);
  // Work that nobody here does (the page says so): the tab carries the client's own words, not a trade guessed from them.
  // The same for somebody's name, or a trade in a pro's own words: the heading of the page is what was typed.
  const risk = sp.q ? worstDanger(sp.q) : null, none = !sc.svc && !sp.ask && Boolean(sp.q) && (!risk || (risk === 'elec' && (sc.trade ?? sc.guess) !== 'electrical')) && nobodyFor(sp.q);
  const typed = makeT(lang)('“{q}”', { q: (sp.q ?? '').trim().slice(0, 60) });
  return { title: !none && await isName(sp, sc) ? typed : [none ? typed : h.what, h.where].filter(Boolean).join(' · ') };
}
/** Do the words surely name a job of the site's list (and are no name of somebody here)? */
const surely = (sp: Params, sc: ReturnType<typeof scopeOf>, hits: NameHit[]) => sc.matches.length > 0 && (sc.exact || !typoFix(sp.q!, sc.trade)) && confident(searchRanked(sp.q ?? '', sc.trade, 7, sc.exact)) && !holdsName(sp.q!, hits);
/** Names that fit the words well enough to be the answer. */
const wellNamed = (sp: Params, sc: ReturnType<typeof scopeOf>, hits: NameHit[]) => hits.filter((h) => h.fit >= 3 || (h.fit === 2 && (!sc.matches.length || Boolean(!sc.exact && typoFix(sp.q!, sc.trade)))));
/** Is the answer to these words the people of that name, or those who do it by their own words? (Then the page is headed by the words.) */
async function isName(sp: Params, sc: ReturnType<typeof scopeOf>): Promise<boolean> {
  if (!sp.q || sc.svc || sp.ask) return false;
  const hits = sp.names !== '0' ? await findByName(sp.q) : [], sure = surely(sp, sc, hits);
  if (wellNamed(sp, sc, hits).length) return !sure;
  return !sure && sc.matches.every((m) => ownFit(sp.q!.slice(0, 80), { trade: m.name, jobs: [] }) === undefined) && (await ownPros(sp.q, [], undefined)).length > 0;
}
// A one-word problem (from the home page) first asks where: a clogged toilet and a clogged main line are different jobs.
const ASK: Record<string, { q: string; hint?: string; opts: [string, string][] }> = {
  clog: { q: 'Where is the water not draining?', hint: 'Several drains at once usually means the main sewer line.', opts: [['Sink', 'sink-tub-or-shower-drain-clearing'], ['Shower or tub', 'sink-tub-or-shower-drain-clearing'], ['Toilet', 'clogged-toilet'], ['Several places at once', 'main-sewer-line-clearing'], ['Not sure', 'plumbing-diagnostic-visit']] },
  leak: { q: 'Where is the water coming from?', hint: 'If water is spreading fast, close the main water valve first.', opts: [['Under a sink', 'under-sink-leak-repair'], ['A pipe in a wall, ceiling or floor', 'pipe-leak-repair'], ['Around the toilet base', 'toilet-reseal-wax-ring'], ['Water heater', 'water-heater-repair'], ['Not sure where', 'leak-detection']] },
};
const DIAG: Record<string, string> = { plumbing: 'plumbing-diagnostic-visit', electrical: 'electrical-diagnostic-visit', handyman: 'small-repairs-hourly' };

/** A problem tapped in the house picture can carry its own warning. */
const HOUSE_DANGER: Record<string, 'gas' | 'elec' | 'flood'> = { gas: 'gas', elec: 'elec', water: 'flood' };

/** The answer to "ремонт холодильника" and the like: nobody here does it yet, and what the client can do instead. */
function NoTrade({ q, loc, area, jobs, lang, elec }: { q: string; loc: string; area: string; jobs: Service[]; lang: Lang; /** the words name a fire or shock risk */ elec: boolean }) {
  const tr = makeT(lang);
  return (
    <section className="sec pad srch"><div className="in">
      <div className="eyebrow">{tr('Find a pro')}</div>
      <h1 className="pt">{tr('“{q}”', { q: q.slice(0, 60) })}</h1>
      {elec && <DangerNote t={tr} kind="elec" />}
      <div className="search-wide" style={{ marginTop: 14 }}><SearchBox initial={q} loc={loc} vision={visionEnabled()} shown={elec ? 'elec' : null} /></div>
      <div className="card no-trade" role="status">
        <h2>{tr('No pros for this here yet.')}</h2>
        <p className="mu sm">{tr('NovaFides is for plumbing, electrical, handyman and building jobs.')}</p>
        {jobs.length > 0 && <><p className="sm">{tr('Or did you mean one of these jobs?')}</p>
          <div className="chips">{jobs.map((m) => <Link key={m.id} className="chip" href={`/search?${new URLSearchParams({ svc: m.id, ...(area ? { loc: area } : {}), ...(elec ? { q } : {}) })}`}>{svcName(m, lang)}</Link>)}</div></>}
        <p className="res-foot sm"><Link href={`/questions?${new URLSearchParams({ q: q.slice(0, 140) })}`}>{tr('Ask in Questions')} →</Link><Link href={`/search?trade=all&new=1${area ? `&loc=${encodeURIComponent(area)}` : ''}`}>{tr('All pros')} →</Link></p>
      </div>
    </div></section>
  );
}

export default async function Search({ searchParams }: { searchParams: SP }) {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/search" />;
  const sp = norm(await searchParams); const lang = await getLang(); const tr = makeT(lang);
  // What stood in the field of the place before this search, sent when the box could not tell the place in the words by itself
  // (components/SearchBox). Without it a place in the address is settled: the words left over are not read for another one
  // ("2300 Sacramento St" of "… Sacramento St, San Francisco").
  const stood = sp.was, settled = stood === undefined && Boolean(sp.loc); delete sp.was;
  const sc = scopeOf(sp); const { svc, trade, exact, matches, guess } = sc;
  const fixed = matches.length && !exact ? typoFix(sp.q!, trade) : null; // "leek" was read as "leak": the page says so
  // A danger read with a typo fixed ("gas leek") keeps its warning, also when the words are searched as typed.
  const readAs = fixed ?? (sp.q ? typoFix(sp.q, trade) : null);
  // What the client tapped in the house picture (?h=kitchen.sink.drip), while the page still shows the job behind it.
  const spot0 = houseSpot(sp.h, lang); const spot = spot0 && (svc ? spot0.p?.s === svc.id : Boolean(sp.q)) ? spot0 : null;
  const houseKey = guideKey(svc?.id, sp.h);
  const danger = worst(JOB_DANGER[svc?.id ?? ''], worstDanger(sp.q, readAs)) ?? HOUSE_DANGER[spot?.p?.d ?? ''] ?? null;
  // Words that describe a danger stay with the chosen job, so its warning stays on the next page too.
  const keepQ = sp.q && dangerOf(sp.q) ? sp.q : readAs && dangerOf(readAs) ? readAs : null;
  const scope = trade ?? guess ?? null;
  // "Electrician", "лучший сантехник рядом": the words ask for a trade, not for a job. The answer is the list of that
  // trade, unless somebody here is called that ("names=0": they were not the one meant).
  const asked = !svc && !sp.ask ? whoAsked(sp.q) : null, at = !svc && !sp.ask && !settled ? placeIn(sp.q) : null;
  const called = (asked || at) && sp.names !== '0' ? await findByName(sp.q!) : [];
  // "Clogged toilet in San Mateo": the place goes where places stand and the words go on without it, unless it is a part of
  // somebody's name. A place typed into its own field is stronger; one that only stood there from the last visit is not.
  const said = at && placeSaid(sp.q!, called), typed = sp.loc && (settled || sp.loc.trim() !== (stood ?? '').trim()) ? sp.loc : null;
  if (asked && (said || !called.some((h) => h.fit >= 3))) redirect(askedHref({ ...asked, loc: typed ?? asked.loc }, { loc: sp.loc, today: sp.today, online: sp.online }));
  if (said?.rest) redirect(`/search?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>), q: said.rest, loc: typed ?? said.loc })}`);
  // Work with no pro on the site ("fridge not cooling"): the page says so, with no list of plumbers under it. A machine that smokes
  // ("my dryer is smoking") has the warning above that; sparks lead to the electricians, a gas smell and water to their own jobs.
  const noTrade = !svc && !sp.ask && (!danger || (danger === 'elec' && scope !== 'electrical')) && nobodyFor(sp.q);
  // As on /online, apply Online before the database's 200-person limit. An explicit job uses the same list as /services and /ask.
  const [loc, saves, blocked, me, hits, found] = await Promise.all([getLoc(sp.loc ?? null), listSaves(), myBlocked(), getMe(),
    sp.q && !svc && !sp.ask && sp.names !== '0' ? findByName(sp.q) : Promise.resolve([] as NameHit[]), noTrade ? Promise.resolve([]) : listPros({ trade: svc ? null : scope, serviceId: svc?.id, online: Boolean(sp.online) })]);
  const place = Boolean(loc.pt);
  // Freeze this tab's resolved location on links to other pages, even if a second tab changes the location cookie.
  const area = loc.city ? loc.zip ?? loc.city : '';
  const houseQuery = houseKey ? `&h=${encodeURIComponent(houseKey)}` : '';
  const where = area ? `&loc=${encodeURIComponent(area)}` : '';
  const areaQuery = area ? `?loc=${encodeURIComponent(area)}` : '';
  // Words that surely name a job read as that job. A name typed whole (or almost) stands above it; when the words are
  // no sure job, the people with that name are the answer, and no long list of strangers follows them.
  const sureJob = surely(sp, sc, hits), named = wellNamed(sp, sc, hits);
  // People and companies found by the name that was typed: full cards, in the order of how well the name fits. The choices
  // over the list do not touch them, so each says its first free time. Somebody this client hid stands here too, with a word
  // about it: hiding keeps them out of the lists, and here they were asked for by name.
  const nameCards = await namedLines(named);
  async function namedLines(list: NameHit[]) {
    const cand = (p: (typeof found)[number]) => candidate(p, { pt: loc.pt, fav: saves.get(p.id) === 'saved', pick: (slots) => slots[0] ?? null });
    const ids = list.filter((h) => h.kind === 'pro').map((h) => h.id); const people = ids.length ? await withBusy(await listPros({ ids })) : [];
    return (await Promise.all(list.map(async (h) => {
      if (h.kind === 'pro') { const p = people.find((x) => x.id === h.id); return p ? { key: h.id, pro: cand(p), hid: blocked.has(p.id) ? 'blocked' : saves.get(p.id) === 'hidden' ? 'hidden' : null } : null; }
      const co = await getCompany(h.slug); if (!co) return null; const team = await withBusy((await listPros({ companySlug: h.slug })).filter((p) => !p.unchecked && (p.accepting || !p.hidePaused)));
      return { key: h.id, co, line: toLines(team.map((p) => cand(p)), new Map([[co.id, { rating: co.rating, reviewCount: co.reviewCount, counted: co.counted ?? co.reviewCount }]]), { place })[0] ?? null };
    }))).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }
  const onlyNames = nameCards.length > 0 && !sureJob;
  const alike = !nameCards.length && !sureJob ? hits.filter((h) => !named.includes(h) && saves.get(h.id) !== 'hidden').slice(0, 3) : [];
  // A trade or a job in a pro's own words ("Roofing", "Chimney cleaning"): the site lets a pro add both, so who types it finds
  // them. With a job of the list chosen: those who do the same by their own words, when the license rule lets them.
  const ownFound = sp.ask ? [] : await ownPros(svc ? '' : sp.q ?? '', svc ? [svc] : sureJob ? matches.slice(0, 1) : [], svc);
  // A house preview counts individual people accepting requests. A normal search still groups a team as one company.
  const nearby = sp.nearby === '1' && svc && loc.pt && !loc.far && isLive() ? nearbyPros(svc, loc.pt, me, saves, found, ownFound) : null;
  const keyOf = nearby ? personKey : lineKey;
  const countLines = (rows: Cand[]) => countBy(rows, keyOf);
  const ownMatches = nearby?.own ?? ownFound.filter((x) => saves.get(x.p.id) !== 'hidden');
  // An online filter changes who can be shown, not what was searched for. Keep the way back to offline matches.
  const ownHits = sp.online ? ownMatches.filter((x) => x.p.online) : ownMatches;
  // Nothing in the site's own list for these words, or only jobs with a word like "cleaning" in common ("chimney cleaning" is
  // no gutter work): those pros are the whole answer.
  const beside = !sureJob && matches.every((m) => ownFit(sp.q!.slice(0, 80), { trade: m.name, jobs: [] }) === undefined);
  const onlyOwn = !svc && !nameCards.length && ownMatches.length > 0 && (beside || noTrade), only = onlyNames || onlyOwn;
  // No way to write a gas leak is missed: a list that begins with that job warns too, unless the words name planned gas work or say that there is no smell.
  const warn = danger ?? (!svc && !only && GAS_SERVICES.has(matches[0]?.id ?? '') && !gasPlanned(sp.q) && !gasDenied(sp.q) && !nobodyFor(sp.q) ? 'gas' : null);
  if (noTrade && !nameCards.length && !onlyOwn) return <NoTrade q={sp.q!} loc={loc.text} area={area} jobs={matches.slice(0, 3)} lang={lang} elec={danger === 'elec'} />;
  // A link can ask for Today alongside other filters ("licensed plumber"). A day picked explicitly takes priority.
  if (sp.today && !sp.f?.split(',').some((k) => DAY_FILTERS.includes(k))) sp.f = [sp.f, 'today'].filter(Boolean).join(',');
  // Sort and filters: from the address, or the visitor's last choice (remembered in a cookie). A search started from the
  // home page (new=1, or a tap in the house) always opens clean: the best first and nobody hidden.
  const until = svc ? startLimit(sp.until) : '';
  let pick = { sort: sp.sort, f: sp.f, lang: sp.lang, max: sp.max };
  let restored = false; // the filters on screen came from the last visit, not from this link: the page says so
  if (!sp.sf && !sp.sort && !sp.f && !sp.lang && !sp.max && !until && !sp.new && !spot && !nearby) {
    let raw = ''; try { raw = decodeURIComponent((await cookies()).get('nf_sf')?.value ?? ''); } catch { /* a broken cookie is no choice */ }
    const saved = new URLSearchParams(raw);
    // All three day choices expire with this search. A day from another visit would hide pros
    // without a word. A price cap belongs to the job it was set for, and "companies" to the search it was set on.
    const f = lastingFilters((saved.get('f') ?? '').split(',')).join(',');
    // Prices are compared for one job, so "Lowest price" waits for one here too.
    const s = saved.get('sort') ?? ''; const sort = s !== 'best' && (SORTS as readonly string[]).includes(s) && (s !== 'price' || svc) ? s : undefined;
    pick = { sort, f: f || undefined, lang: saved.get('lang') ?? undefined, max: undefined };
    restored = Boolean(pick.sort || pick.f || pick.lang);
  }
  const sort: Sort = (SORTS as readonly string[]).includes(pick.sort ?? '') ? (pick.sort as Sort) : 'best';
  // "Lowest price" without a job would put a $90 faucet above a $120 drain: the list stays in the best order and the
  // page asks for the job first (the links to the jobs keep the choice).
  // (Those found by one job in their own words are compared for that job.)
  const pickJob = sort === 'price' && !svc && !onlyOwn; const by: Sort = pickJob ? 'best' : sort;
  // One day at a time, and companies or independent pros: an old link with two of them keeps the first.
  const oneOf = (group: string[]) => (x: string, i: number, a: string[]) => !group.includes(x) || a.findIndex((y) => group.includes(y)) === i;
  const filters = [...new Set((pick.f ?? '').split(',').filter((x) => (FILTERS as readonly string[]).includes(x)))].filter(oneOf(DAY_FILTERS)).filter(oneOf(KIND_FILTERS));
  // Price caps are chosen for one job (the chips show only with a job), so they apply only to a job, and only the caps
  // offered as chips (an amount with no chip could not be seen or turned off).
  const max = svc && PRICE_CAPS.includes(pick.max ?? '') ? Number(pick.max) : null;
  // (Those found by their own trade or job are the whole answer: nobody else is on the page.)
  let pros = nearby?.catalog ?? (onlyOwn ? [] : sp.online ? found.filter((p) => p.online) : found);
  // Jobs of $1,000 or more (a smallest job counts) or with a permit need a CSLB license: only those who may take the job.
  if (svc && !nearby) pros = pros.filter((p) => canTakeJob(p, svc, jobPrice(p, svc.id)));
  // My pros: hidden ones are left out, and blocked ones. Pros this client hid who fit the search: an empty list then says so.
  const hiddenN = pros.filter((p) => saves.get(p.id) === 'hidden').length;
  pros = pros.filter((p) => saves.get(p.id) !== 'hidden');
  const day = pacificToday(), dayOn = filters.find(f => DAY_FILTERS.includes(f));
  const has = (f: string) => filters.includes(f);
  const choose = slotPicker(new Date());
  const pickSlot = (slots: string[]) => choose(slots, dayOn, until);
  const asCand = (p: (typeof pros)[number], id?: string) => candidate(p, { pt: loc.pt, svc: id, fav: saves.get(p.id) === 'saved', pick: pickSlot });
  const scoresOf = async (list: { company?: { id: string } | null }[]) => companyScores([...new Set(list.flatMap((p) => (p.company ? [p.company.id] : [])))]);
  // Those found by their own trade or job have the same choices, order and numbers as the rest, with the price of that job, and
  // stand once, in their own part of the page.
  const ownIn = new Map(ownHits.map((x) => [x.p.id, x]));
  // List cards carry no booked times: the free times shown, sorted and filtered on are checked against the pros'
  // bookings first (one call for the whole list). Somebody found for the chosen job by their trade only has named no price for
  // it: the price of another job of theirs says nothing here.
  const people = [...pros.filter((p) => !ownIn.has(p.id)), ...ownHits.map((x) => x.p)];
  const [busy, scores] = await Promise.all([withBusy(people), scoresOf(nearby ? [] : people)]);
  const before: Cand[] = busy.map((p) => { const own = ownIn.get(p.id), v = own?.job?.price ?? null; return own?.job ? { ...asCand(p), own: v, ownJob: own.job.name, price: atLeast(p, v, null) } : own && svc ? { ...asCand(p), own: null, ownJob: null, price: null } : asCand(p, svc?.id); });
  const isOwn = (c: Cand) => ownIn.has(c.p.id), listed = before.some((c) => !isOwn(c));
  // The stars the client sees: a company line shows its whole team's rating, so the filter goes by that one too.
  const stars = (c: Cand) => { const k = keyOf(c.p); const s = isCompany(k) ? scores.get(c.p.company!.id) : c.p; return s ? shownStars(s) : null; };
  const under = (r: Cand, cap: number) => r.price != null && Math.max(r.price, r.p.minJob ?? 0) <= cap;
  // One test per choice, so the page can also say how many each choice is hiding (the other choices stay on).
  // Time and day must match the same start, including when previewing alternative filter counts.
  const onDay = (d: string) => (r: Cand, skip?: string) => !!choose(r.slots, d, skip === 'until' ? '' : until);
  const tests: Record<string, (r: Cand, skip?: string) => boolean> = {
    today: onDay('today'), tomorrow: onDay('tomorrow'), weekend: onDay('weekend'),
    until: (r) => !!choose(r.slots, undefined, until),
    urgent: (r) => r.p.urgent, lic: (r) => r.p.verified.license, id: (r) => r.p.verified.id, ins: (r) => r.p.verified.insured,
    // A technician is in a company also while clients cannot see that company yet (it is being checked).
    solo: (r) => !r.p.company && !r.p.inCompany, co: (r) => Boolean(r.p.company || r.p.inCompany),
    // ★ 4.5+ only where the card shows the stars (from three reviews): one happy review is not a 4.5 rating.
    r45: (r) => (stars(r) ?? 0) >= 4.5, photos: (r) => r.p.photos.length > 0, area: (r) => r.cov === true, mine: (r) => r.fav,
    lang: (r) => r.p.languages.includes(pick.lang ?? ''),
    // Only a price the pro set, and their smallest job counts: "$150" from a pro who takes jobs from $500 is not under $200.
    max: (r) => under(r, max ?? Infinity),
  };
  // "Works in my area" needs a place: without one it would hide everybody, so it waits for a city or ZIP.
  const areaWaits = has('area') && !place;
  let active = [...filters.filter((f) => !(f === 'area' && areaWaits)), ...(pick.lang ? ['lang'] : []), ...(max ? ['max'] : []), ...(until ? ['until'] : [])];
  const pass = (r: Cand, skip?: string) => active.every((k) => k === skip || tests[k](r, skip));
  // The switch over the list: everybody, companies, independent pros, each with how many the other choices leave. With
  // nobody of the chosen kind the page says so and shows the others, not an empty list.
  const kindOn = filters.find((f) => KIND_FILTERS.includes(f)); const anyKind = before.filter((r) => pass(r, kindOn));
  const kinds = { all: countLines(anyKind), co: countLines(anyKind.filter(r => tests.co(r))), solo: countLines(anyKind.filter(r => tests.solo(r))) };
  const noKind = kindOn && !kinds[kindOn as 'co' | 'solo'] && kinds.all > 0 ? kindOn : null;
  if (noKind) active = active.filter((k) => k !== noKind);
  // Every number on the page counts lines of the list: a company is one line, however many of its technicians fit.
  const without = (k: string) => countLines(before.filter((r) => pass(r, k)));
  const kept = before.filter((r) => pass(r));
  // In each order a company is represented by the technician who fits it best, so every order has its own lines. A company of
  // both parts (one technician lists the job, another does it by their own words) stands in the first of them: with a job
  // chosen that is the list, after words it is "Found by trade or job". Both do the chosen job, so the nearest, the soonest
  // and the cheapest of them stand in one list; in the order "Best" those who list the job come first.
  const linesBy = (k: Sort, own: boolean, from = kept) => { const first = new Set(own === Boolean(svc) ? from.filter((c) => isOwn(c) !== own).map((c) => keyOf(c.p)) : []);
    return toLines(from.filter((c) => isOwn(c) === own && !first.has(keyOf(c.p))), scores, { place, sort: k, keyOf }).sort(inOrder(k, day)); };
  const oneList = (k: Sort) => Boolean(svc) && k !== 'best';
  const asOnPage = (k: Sort, from = kept) => { const a = [...linesBy(k, !svc, from), ...linesBy(k, Boolean(svc), from)]; return oneList(k) ? a.sort(inOrder(k, day)) : a; };
  const lines = oneList(by) ? asOnPage(by) : linesBy(by, false), ownLines = oneList(by) ? [] : linesBy(by, true), both = [...lines, ...ownLines], total = both.length;
  // Why each one is here: at most two short reasons, the distance first.
  const why = (r: Line) => {
    const far = r.d != null && r.d >= 1 ? ` · ${nForm(r.d, lang, FORMS.miles)}` : '';
    // Several technicians: the card says how far one of them is, beside that one's free time and price.
    const near = r.lead ? (r.cov ? tr('📍 Works in your area') : r.cov === false ? tr('🚗 Outside their usual area: ask if they travel to you') : null) : r.cov ? tr('📍 Works in your area') + far : r.cov === false ? tr('🚗 Outside their usual area: ask if they travel to you') + far : r.d != null && r.d <= 30 ? (r.d < 1 ? tr('📍 In your city') : nForm(r.d, lang, FORMS.mi)) : null;
    const fast = r.reply ? tr('⏱ Usually replies in ~{t}', { t: replyTime(r.reply, tr, lang) }) : null;
    // "Such jobs" only of those who list the job: of the others all their jobs are counted.
    const jobs = r.jobs > 0 && r.team.some((c) => c.p.jobs >= JOBS_COUNTER_MIN) ? nForm(r.jobs, lang, svc && r.team.some((c) => c.p.services.some((x) => x.id === svc.id)) ? FORMS.suchJobs : FORMS.jobs) : null;
    // The free time has its own line on the card, so it is not one of the reasons.
    return [near, jobs, fast].filter((x): x is string => Boolean(x)).slice(0, 2);
  };
  // Languages of all the pros here (not only those left after the filters), and always the one chosen, so it can be
  // turned off again.
  const langs = [...new Set([...before.flatMap((r) => r.p.languages), ...(pick.lang ? [pick.lang] : [])])].sort((a, b) => tr(a).localeCompare(tr(b), lang));
  const head = headOf(sp, sc, loc.city && !loc.far ? loc.city : null, lang);
  // Ways out of an empty list: each choice the client could drop, with those it would bring back.
  const drops = total ? [] : active.map((k) => ({ k, n: without(k) })).filter((x) => x.n > 0);
  const dropLink = (k: string) => (k === 'until' ? link({ ...cur, until: null, sf: '1' }) : k === 'lang' ? link({ ...cur, lang: null, sf: '1' }) : k === 'max' ? link({ ...cur, max: null, sf: '1' })
    : link({ ...cur, f: filters.filter((f) => f !== k).join(',') || null, today: null, sf: '1' }));
  const dropName = (k: string) => (k === 'until' ? deadlineLabel(until, lang) : k === 'lang' ? tr(pick.lang!) : k === 'max' ? tr('Price up to') + ` $${max!.toLocaleString('en-US')}` : tr(FILTER_LABEL[k] ?? k));
  // How many lines each choice would leave (the other choices stay on): shown on the filter chips, and a choice that
  // would leave nobody is greyed out instead of leading to an empty page.
  const counts: Record<string, number> = {};
  // A day chip replaces the day that is on (one day at a time), so its number leaves that day out.
  // A pro whose booked times could not be read may be free on any day: no day is promised or ruled out for them.
  const calUnknown = (r: Cand) => Boolean(r.p.busyUnknown) && takesVisits(r.p) && !r.p.isDemo;
  // With such a pro among the candidates, a day chip's number, and every number while a day is on, could be a false 0
  // that greys a chip out: those numbers are not shown (the chips stay usable).
  const dayDoubt = before.some(calUnknown);
  const timeDoubt = dayDoubt && !!(dayOn || until);
  const timeCounts: Record<string, number> = svc && !dayDoubt
    ? Object.fromEntries(START_LIMITS.map(h => [h, countLines(before.filter(r => pass(r, 'until') && choose(r.slots, dayOn, h)))])) : {};
  for (const k of Object.keys(tests)) if (k !== 'lang' && k !== 'max' && k !== 'until' && !KIND_FILTERS.includes(k) && !active.includes(k) && !(k === 'area' && !place) && !(timeDoubt || (dayDoubt && DAY_FILTERS.includes(k)))) counts[k] = countLines(before.filter((r) => pass(r, DAY_FILTERS.includes(k) ? dayOn : undefined) && tests[k](r)));
  const langCounts: Record<string, number> = timeDoubt ? {} : Object.fromEntries(langs.map((l) => [l, countLines(before.filter((r) => pass(r, 'lang') && r.p.languages.includes(l)))]));
  const priceCounts: Record<string, number> = svc && !timeDoubt ? Object.fromEntries(PRICE_CAPS.map((m) => [m, countLines(before.filter((r) => pass(r, 'max') && under(r, Number(m))))])) : {};
  // Each of the four orders says what it puts first, before the tap: the rating, the distance, the day, the price.
  const says: Record<string, string> = {}; const unit = priceUnit(svc);
  const leaders: Partial<Record<Sort, Line>> = {};
  for (const k of SORTS) {
    if (k === 'price' && !svc && !onlyOwn) { if (before.some((c) => c.price != null)) says.price = tr('pick a job'); continue; }
    const top = asOnPage(k).find((l) => !l.demo && l.open && l.comes); if (!top) continue;
    leaders[k] = top;
    const s = shownStars(top);
    const v = k === 'best' ? (s != null ? `★ ${s.toFixed(1)}` : '') : k === 'near' ? (!place || top.d == null ? '' : top.d < 1 ? tr('<1 mi') : nForm(top.d, lang, FORMS.miles))
      : k === 'soon' ? (top.shown ? slotLabel(top.shown, tr).join(' ') : '') : top.price != null ? [usd(top.price), unit && tr(unit)].filter(Boolean).join(' ') : '';
    if (v) says[k] = v;
  }
  // The two actual list leaders, not an estimate or an unrelated job. A new order can never change the pair.
  const difference = guideEnabled && place && !loc.far && svc && !spot?.p?.e && !has('urgent')
    && ![leaders.price, leaders.soon].some(line => line?.team.some(isOwn))
    ? offerDifference(svc, leaders.price, leaders.soon, lang) : undefined;
  // Nobody free today: pros on urgent call right now, with the other choices kept.
  const urgentNow = !total && has('today') ? countLines(before.filter((r) => r.p.urgent && pass(r, 'today'))) : 0;
  // …and those who are online now: no free time in their calendar today, but they said that they can come soon. (`onlineHere`: one of
  // them works where the client is; else the line does not promise that they come sooner.)
  const online = !total && has('today') && !sp.online ? before.filter((r) => r.p.online && takesVisits(r.p) && !r.p.isDemo && pass(r, 'today')) : [];
  const onlineNow = countLines(online), onlineHere = online.some((r) => comesTo(r.cov, r.dr, place));
  // Saved search ("tell me about new pros") for this trade and city, among this person's alerts (ten at most).
  const alerts = me && isLive() ? (read(await (await supabaseServer()).from('saved_searches').select('trade, city').eq('user_id', me.id).order('created_at').limit(20)) ?? []) as { trade: Trade | null; city: string | null }[] : [];
  const watching = alerts.some((a) => a.trade === scope && a.city === loc.city);
  const link = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !['edit', 'alert', 'again'].includes(k)) as [string, string][]);
    Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    return `/search?${p}`;
  };
  // Another job or trade: the place in the house picture and the price cap belonged to the old one.
  const toJob = (patch: Record<string, string | null>) => link({ h: null, nearby: null, names: null, max: null, until: null, ...patch });
  // The choices on screen, also those brought back from the last visit (they are not in the address): a link that
  // changes one choice keeps the others ("sf=1" then stops the page bringing the old ones back).
  const cur = { sort: sort === 'best' ? null : sort, f: filters.join(',') || null, lang: pick.lang ?? null, max: max ? String(max) : null, until: until || null };
  // Which empty-list message shows: the day that empties the list, else the area, else the general one.
  const emptyDay = !total && dayOn != null && without(dayOn) > 0;
  const emptyArea = !total && !emptyDay && has('area') && !areaWaits && without('area') > 0;
  // Booked times that could not be read are not "no openings"; and "the next available time" only when there is one.
  const dayUnknown = emptyDay && before.some((r) => pass(r, dayOn) && calUnknown(r));
  // Nobody on the chosen day: the same pros with their first free time of the week, the soonest first, stand under the
  // message (after "Urgent" in the evening the page is never empty). `soonest`: the one the message itself offers.
  const anyDay = (c: Cand): Cand => ({ ...c, shown: choose(c.slots, undefined, until) });
  const later = emptyDay ? asOnPage('soon', before.filter((r) => pass(r, dayOn)).map(anyDay)).sort(inOrder('soon', day)) : [];
  // Those with a free time first, also one farther away (the message then says so); after them the ones to ask for a time.
  const timed = later.filter((l) => l.shown && l.open && !l.demo).slice(0, 5), untimed = later.filter((l) => !timed.includes(l)).slice(0, 5 - timed.length), soonest = timed[0] ?? null;
  const noDay = filters.filter((f) => !DAY_FILTERS.includes(f)).join(',') || null;
  // What the search is for, named in the empty messages ("Plumbers: no pros are online right now").
  const what = svc ? svcName(svc, lang) : scope && !onlyOwn ? tr(TRADE_PROS[scope]) : null;
  // Few left (1 to 3): the choices hiding the most others of this search, each with how many it brings back.
  const more = total > 0 && total <= 3 ? active.map((k) => ({ k, n: without(k) - total })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3) : [];
  // Fewer than three ready to come for this job, and no filter to blame: others who may take it but do not list it (the
  // same trade, and handymen for the small jobs a handyman may do). They are asked, never shown as doing it. Nobody for the
  // job and nobody of these comes to the client: those farther away then, the nearest first (`far`).
  const ready = both.filter((l) => l.open && l.comes && !l.demo).length;
  let others: Line[] = [], far: Line[] = [], reaches = false, barred = false;
  if (svc && !nearby && !sp.online && !until && (!listed || (!active.length && ready < 3))) {
    const taken = new Set(before.map((c) => lineKey(c.p)));
    const near = await Promise.all((svc.handymanOk && svc.trade !== 'handyman' ? [svc.trade, 'handyman' as const] : [svc.trade]).map((t) => listPros({ trade: t })));
    const rest = near.flat().filter((p) => !p.isDemo && p.accepting && saves.get(p.id) !== 'hidden' && !taken.has(lineKey(p)) && !p.services.some((x) => x.id === svc.id) && !p.servicesOff?.includes(svc.id) && canTakeJob(p, svc, jobPrice(p, svc.id)));
    const [free, sc2] = await Promise.all([withBusy(rest), scoresOf(rest)]);
    const all = toLines(free.map((p) => anyDay(asCand(p))), sc2, { place }).sort(inOrder('best', day));
    others = all.filter((l) => l.comes).slice(0, 5);
    if (!listed && !others.length) far = all.sort(inOrder('near', day));
    // "Describe your job" (/ask) is offered only when somebody there would get it, by the rule of that page.
    reaches = !listed && await askReaches(svcName(svc, lang), svc.trade, near.flat());
    // Nobody of the trade may take it by the law, also none who is paused or hidden by this client.
    barred = licenseNeeded(svc) && !near.flat().some((p) => !p.isDemo && canTakeJob(p, svc, jobPrice(p, svc.id)));
  }
  // Those found by their own trade or job: the card names that job and its price in place of their lowest one (of a company
  // the cheapest, as in its line); with no price set the job stands among the reasons.
  const ownOf = (l: Line) => l.team.flatMap((c) => ownIn.get(c.p.id) ?? []).sort((a, b) => (a.job?.price ?? 1e9) - (b.job?.price ?? 1e9)), ownWhy = (l: Line) => ownOf(l).slice(0, 1).flatMap((x) => (x.job && x.job.price == null ? [x.job.name] : []));
  // Where those farther away work: "1 pro in Belmont, 32 mi".
  const townsOf = (ls: Line[]) => {
    const m = new Map<string, { n: number; d: number }>();
    for (const l of ls) { const c = l.co?.city ?? cityOf(l.team[0].p.onlineArea) ?? cityOf(l.team[0].p.area), was = m.get(c ?? ''); if (c && l.d != null) m.set(c, { n: (was?.n ?? 0) + 1, d: Math.min(was?.d ?? Infinity, l.d) }); }
    return [...m].sort((a, b) => a[1].d - b[1].d).slice(0, 4).map(([city, x]) => tr('{pros} in {city}, {miles}', { pros: nForm(x.n, lang, FORMS.pros), city, miles: x.d < 1 ? tr('<1 mi') : nForm(x.d, lang, FORMS.miles) }));
  };
  const card = (l: Line, job?: string, extra?: React.ReactNode, first: string[] = []) => (l.co
    ? <CompanyCard houseKey={job === svc?.id ? houseKey : undefined} loc={area} co={l.co} techs={l.team.length} rating={l.rating} reviewCount={l.reviewCount} counted={l.counted} serviceId={job} price={l.own} priceJob={l.ownJob} minJob={l.minJob} lead={l.lead} d={l.d} next={l.shown} busyUnknown={l.busyUnknown} open={l.open} online={l.online} urgent={l.urgent} saved={l.fav} reasons={[...first, ...why(l)]} />
    : <ProCard pro={l.team[0].p} houseKey={job === svc?.id ? houseKey : undefined} serviceId={job} own={ownOf(l)[0]?.job} saved={l.fav} reasons={[...first, ...why(l)]} next={l.shown} showNext loc={area} extra={extra} />);
  // Twenty cards at a time: a long list stays quick on a phone.
  // With custom jobs mixed in, a sorted list can exceed the 200 catalog entries. Never offer a link to the same slice.
  const show = Math.min(Math.max(lines.length, ownLines.length), Math.max(20, Math.floor(Number(sp.n)) || 20)); const shown = lines.slice(0, show);
  // The client's own pros keep their place in the order (reputation, then distance); if that is below the first three, a
  // line over the list leads to them.
  const mineBelow = lines.slice(3).filter((l) => l.fav && l.open).slice(0, 3);
  // The list in parts, each with its own heading: those who come to the client, those farther away, those who list no area,
  // those not taking jobs now. In the order "Lowest price" those who set no price have one too.
  const rowsOf = (ls: Line[], k: Sort) => {
    const main = ls.filter((l) => l.open && l.comes), away = ls.filter((l) => l.open && !l.comes), unpriced = k === 'price' && main.some((l) => l.price != null) ? main.filter((l) => l.price == null) : [];
    return [{ k: 'in', h: null, l: main.filter((l) => !unpriced.includes(l)) }, { k: 'ask', h: tr('No price set: ask'), l: unpriced }, { k: 'out', h: tr('Farther away: ask if they come to you'), l: away.filter((l) => l.d != null) },
      { k: 'where', h: tr('No area listed: ask if they come to you'), l: away.filter((l) => l.d == null) }, { k: 'off', h: tr('Not taking new jobs right now'), l: ls.filter((l) => !l.open) }].filter((x) => x.l.length)
      .map((part) => [part.h && <h3 key={`${part.k}-h`} className="res-part">{part.h}</h3>, ...part.l.map((l) => { const own = ownOf(l)[0]; return (
        <div key={l.key} className="pc-wrap" data-kind={l.kind}>
          {own?.job ? card(l, undefined, undefined, ownWhy(l)) : card(l, svc?.id, !own && !l.co && !l.demo && <CompareToggle slug={l.team[0].p.slug} name={l.team[0].p.name} />)}
          {!l.co && own?.job && <Link className="btn ghost sm wrapbtn ask-one" href={`/book?${new URLSearchParams({ pro: l.team[0].p.slug, own: own.job.name, ...(area ? { loc: area } : {}) })}`}>{tr('Ask about this job')} →</Link>}
        </div>); })]);
  };
  const moreLines = (n: number) => n > show && <Link className="btn ghost wrapbtn more-lines" scroll={false} href={link({ n: String(show + 20) })}>{tr('Show {n} more', { n: Math.min(20, n - show) })}</Link>;
  // "Ask up to 3 at once" (/ask), once on the page: after the third card (or the last), when at least two of the list would get the
  // request there. It goes on with what this page knows: the trade, the job, the words and the place.
  const askLaw = svc ?? (sp.q ? askJob(sp.q, !scope || scope === 'other' ? 'handyman' : scope) : null), askWords = sp.q || (svc ? svcName(svc, lang) : '');
  const askable = scope === 'other' || (sp.q && !matches.length && !svc) ? 0 : new Set(lines.filter((l) => l.team.some((c) => canAsk(c.p, askLaw) && c.p.id !== me?.id)).map((l) => lineKey(l.team[0].p))).size;
  const askTo = new URLSearchParams({ ...(houseKey ? { h: houseKey } : {}), ...(scope ? { trade: scope } : {}), ...(svc ? { svc: svc.id } : {}), ...(askWords ? { q: askWords } : {}), ...(area ? { loc: area } : {}) });
  const withAsk = (rows: React.ReactNode[]) => {
    if (askable < 2) return rows; let n = 0; const third = rows.findIndex((x) => isValidElement(x) && x.type === 'div' && ++n === 3), at = third < 0 ? rows.length : third + 1;
    return [...rows.slice(0, at), <div key="ask-many" className="card ask-many"><span className="sm">{tr('Hard to choose? Describe the job once: only the pros you tick get it, each in a chat of their own.')}</span>
      <Link className="btn sm wrapbtn" href={`/ask${askTo.size ? `?${askTo}` : ''}`}>{tr('Ask up to 3 at once')}</Link></div>, ...rows.slice(at)];
  };
  // One or two reviews are no star rating yet ("1 review" on the card), so the line speaks of ratings, not of reviews.
  const rated = both.some((l) => shownStars(l) != null), checked = both.some((l) => l.open && l.comes && !l.unchecked);
  const order = pickJob ? tr('To compare prices, pick a job first.') : by === 'best' ? tr(rated ? (place ? 'Good reviews first, then the nearest.' : 'Good reviews first. Add your city to see the nearest.')
    : place ? (checked ? 'No star ratings here yet: the nearest checked pros first.' : 'No star ratings here yet: the nearest first.') : 'No star ratings here yet. Add your city to see the nearest.')
    : by === 'near' ? tr(place ? 'The nearest come first.' : 'Add your city or ZIP to see who is nearest.') : tr(ORDER_SAY[by]);
  const rule = lines.length > 1 || ownLines.length > 1 || (svc && total > 1) ? `${order} ${tr('Places in the list are never sold.')}` : undefined;
  // The list of a whole trade offers its common jobs, only those somebody here does: with a job the list shows the prices
  // for it, and only those who may take it. Fewer than six of the usual ones: others that somebody offers.
  const offered = new Map<string, number>(); if (scope && !svc && !sp.q && !sp.ask) for (const c of before) for (const x of c.p.services) if (canTakeJob(c.p, serviceById(x.id)!, jobPrice(c.p, x.id))) offered.set(x.id, (offered.get(x.id) ?? 0) + 1);
  const usual = ((scope && COMMON_JOBS[scope]) || []).filter((id) => offered.has(id));
  const jobRow = [...usual, ...[...offered].filter(([id]) => !usual.includes(id) && serviceById(id)?.trade === scope).sort((a, b) => b[1] - a[1]).map(([id]) => id)].slice(0, 6).map((id) => serviceById(id)!);
  // The job behind the client's own words. Where the catalog has no such job the page says it is only the closest one:
  // a dripping faucet opens "faucet replacement", and the pro may well repair it.
  const jobName = svc ? svcName(svc, lang).toLocaleLowerCase(lang) : '';
  const jobLine = !spot?.p || !svc || spot.p.n.toLocaleLowerCase(lang) === jobName ? null
    : spot.p.e === 1 ? tr('Closest job: {job}. The pro will look and say if it can be repaired.', { job: jobName })
    : spot.p.e === 2 ? tr('Closest job on the list: {job}. Say exactly what you need in your request.', { job: jobName })
    : `${tr(TRADES[svc.trade].name)}: ${jobName}`;
  const sewer = spot?.p?.d === 'sewer' || svc?.id === 'main-sewer-line-clearing';
  const everyone = `/search?trade=${scope ?? 'all'}&new=1${where}`;
  // Nobody at all for this search: not the filters, not a day, nobody hidden. The message then begins with what helps: the alert.
  const nobody = !before.length && !hiddenN && !sp.online;
  // The alert for this trade and place: whether it is on, and the answer to the last press (?alert=, app/social/actions).
  // Once on the page: in the message of an empty list, else under the list. A trade in a pro's own words has no alerts.
  const alertFor = [scope ? tr(TRADES[scope].name) : tr('All trades'), loc.city].filter(Boolean).join(' · ');
  const mute = watching && await notesOff(me!.id, 'newpros');
  const alertSaid = sp.alert === 'on' && watching ? tr(mute ? 'The alert is on: {what}.' : 'The alert is on: {what}. You get a message when a new checked pro joins.', { what: alertFor }) : sp.alert === 'off' && !watching ? tr('The alert is off: {what}.', { what: alertFor }) : sp.alert === 'other' ? tr('There are no alerts for this trade.')
    : sp.alert === 'full' && !watching ? tr('You already have 10 alerts, the most you can have. Open one of them to turn it off:') : null;
  const alertBox = (first = false) => isLive() && (scope !== 'other' || alertSaid) && (
    <div id="alert" className="alert-box">
      {alertSaid && <p className={`sm ${sp.alert === 'on' || sp.alert === 'off' ? 'okmsg' : 'err'}`} role="status">{alertSaid}</p>}{sp.alert && <AlertAnswer say={sp.alert} />}
      {mute && <p className="sm mu"><NotesOff tr={tr} /></p>}
      {sp.alert === 'full' && !watching && <div className="chips">{alerts.map((a, i) => <Link key={i} className="chip" href={`/search?${new URLSearchParams({ trade: a.trade ?? 'all', loc: a.city ?? '', new: '1' })}#alert`}>{[a.trade ? tr(TRADES[a.trade].name) : tr('All trades'), a.city].filter(Boolean).join(' · ')}</Link>)}</div>}
      {scope !== 'other' && <Press key={watching ? 'off' : 'on'} action={watching ? unsaveSearch : saveSearch} nav className="savesearch">
        <input type="hidden" name="trade" value={scope ?? ''} /><input type="hidden" name="city" value={loc.city ?? ''} /><input type="hidden" name="back" value={link({})} />
        {watching && !alertSaid && <span className="sm">🔔 {tr('The alert is on: {what}.', { what: alertFor })}</span>}
        <button data-again="alert" className={`btn ${first && !watching ? '' : 'ghost '}sm wrapbtn`}>{watching ? `🔕 ${tr('Stop alerts about new pros')}` : `🔔 ${tr('Tell me when a new pro joins here')}`}</button>
        {!watching && <span className="mu xs">{alertFor}</span>}
      </Press>}
    </div>);
  const ownPart = ownLines.length > 0 && (
    <section className="named" aria-labelledby="own-h">
      <h2 id="own-h">{tr('Found by trade or job')}</h2>
      <div className="list">{rowsOf(ownLines.slice(0, show), by)}{moreLines(ownLines.length)}</div>
      {onlyOwn && matches.length > 0 && <><p className="sm">{tr('Or did you mean one of these jobs?')}</p>
        <div className="chips">{matches.slice(0, 3).map((m) => <Link key={m.id} className="chip" href={toJob({ svc: m.id, q: keepQ, trade: null })}>{svcName(m, lang)}</Link>)}</div></>}
      {onlyOwn && <p className="mu sm">{tr('Not what you need?')} <Link href={`/search?trade=all&new=1${area ? `&loc=${encodeURIComponent(area)}` : ''}`}>{tr('See all pros')} →</Link></p>}
    </section>);
  // The way to ask the one who is free first: at that very time, or the office of a company (it answers for a day, not an hour).
  const askAt = (l: Line) => `/book?${new URLSearchParams({ ...(houseKey && !ownOf(l)[0]?.job ? { h: houseKey } : {}), ...(l.co ? { company: l.co.slug } : { pro: l.team[0].p.slug }), ...(ownOf(l)[0]?.job ? (l.co ? {} : { own: ownOf(l)[0].job!.name }) : svc ? { svc: svc.id } : {}), ...(l.co ? { day: askDay(l.shown!) ?? '' } : { t: l.shown! }), ...(area ? { loc: area } : {}) })}`;
  const inText = (s: string) => (lang === 'en' ? s : s.charAt(0).toLocaleLowerCase(lang) + s.slice(1));
  const dayNone: Record<string, [string, string]> = what
    ? { today: ['{what}: no openings today.', '{what}: no openings today with these filters.'], tomorrow: ['{what}: no openings tomorrow.', '{what}: no openings tomorrow with these filters.'], weekend: ['{what}: no openings this weekend.', '{what}: no openings this weekend with these filters.'] }
    : { today: ['Nobody is free today.', 'Nobody is free today with these filters.'], tomorrow: ['Nobody is free tomorrow.', 'Nobody is free tomorrow with these filters.'], weekend: ['Nobody is free this weekend.', 'Nobody is free this weekend with these filters.'] };
  const houseLoc = spot && loc.city ? `&loc=${encodeURIComponent(loc.zip ?? loc.city)}` : '';
  return (
    <section className="sec pad srch"><div className="in">
      {/* Where the client came from, with one tap back to the same thing in the picture; else the name of the page. */}
      {spot ? <p className="from-house sm"><Link href={`/?h=${spot.at}${houseLoc}#house`}>← {spot.room.n}: {spot.thing.n.toLocaleLowerCase(lang)}</Link>{spot.thing.g && <Link href={`/?h=${spot.at}&g=${spot.thing.g}${houseLoc}#house`}>{tr('How to shut it off')}</Link>}</p>
        : <div className="eyebrow">{tr('Find a pro')}</div>}
      {/* The box searches the chosen trade only when the client chose it: words typed over a job's name ("outlet" on a
          plumbing job) search every trade. */}
      {/* On a phone the box folds into "Change" once a search is made (a job, words, a trade, a day or a filter), so the
          first pros show on the first screen; the bare search page keeps the full box. */}
      <SearchFold key={[svc ? svc.id : sp.q ?? '', sp.trade ?? '', loc.text ?? '', svc || sp.q || sp.trade || sp.today || sp.online || sp.f || sp.sort || sp.ask || sp.lang ? 'f' : 'o', sp.edit ?? ''].join('|')} folded={!sp.edit && Boolean(svc || sp.q || sp.trade || sp.today || sp.online || sp.f || sp.sort || sp.ask || sp.lang)} href={link({ edit: '1' })} summary={(svc ? svcName(svc, lang) : sp.q) ? [svc ? svcName(svc, lang) : sp.q, loc.text].filter(Boolean).join(' · ') : tr('Search by job, symptom or trade')}
        head={<h1 className="pt">{only ? tr('“{q}”', { q: sp.q!.slice(0, 60) }) : spot?.p?.n ?? head.what}{head.where && !only && <span className="pt-where"> · {head.where}</span>}</h1>}
        between={<>{jobLine && <p className="mu sm job-line">{jobLine}</p>}
          {warn === 'gas' && <GasAlert t={tr} more />}
          {(warn === 'elec' || warn === 'flood') && <DangerNote t={tr} kind={warn} />}
          {sewer && <p className="note sm" role="note" style={{ marginTop: 8 }}>{tr('Do not run water or flush until it is cleared.')}</p>}
          {spot?.p?.h && !warn && !sewer && <p className="note xs" style={{ marginTop: 8 }}>{spot.p.h}</p>}</>}>
        <div className="search-wide"><SearchBox initial={svc ? svcName(svc, lang) : sp.q ?? ''} trade={svc ? null : trade} loc={loc.text} vision={visionEnabled()} shown={warn} /></div>
      </SearchFold>
      {loc.far && <p className="note xs" role="status" style={{ marginTop: 8 }}>📍 {tr('NovaFides works only in the Bay Area for now, from San Francisco to San Jose. {city} is outside it, so these pros may not travel there.', { city: loc.city ?? loc.text })}</p>}
      {fixed && !only && <p className="mu xs" style={{ marginTop: 8 }}>{tr('Showing results for “{q}”.', { q: fixed })} <Link href={link({ exact: '1' })}>{tr('Search instead for “{q}”', { q: sp.q! })}</Link></p>}
      {loc.text && !loc.city && <p className="mu xs" style={{ marginTop: 8 }}>📍 {tr('We could not find “{loc}”. Try a Bay Area city or a ZIP code.', { loc: loc.text })}</p>}

      {/* People and companies with the name that was typed, above everything the words may also mean. */}
      {nameCards.length > 0 && <section className="named" aria-labelledby="named-h">
        <h2 id="named-h">{tr('Found by name')}</h2>
        <div className="list">{nameCards.map((x) => <div key={x.key} className="pc-wrap">{'pro' in x && x.pro
          ? <><ProCard pro={x.pro.p} saved={x.pro.fav} next={x.pro.shown} showNext={x.hid !== 'blocked'} loc={area}
              extra={!x.hid && !x.pro.p.isDemo && <CompareToggle slug={x.pro.p.slug} name={x.pro.p.name} />} />{x.hid && <p className="mu xs hid-line">{tr(x.hid === 'blocked' ? 'You blocked this pro: they do not show in your lists.' : 'You hid this pro: they do not show in your lists.')} <Link href={x.hid === 'blocked' ? '/account/contact#blocked' : '/my-pros'}>{tr(x.hid === 'blocked' ? 'Blocked people' : 'My pros')} →</Link></p>}</>
          : 'co' in x && x.co ? <CompanyCard loc={area} co={x.co} techs={x.line?.team.length ?? 0} rating={x.co.rating} reviewCount={x.co.reviewCount} counted={x.co.counted} price={x.line?.own ?? null} priceJob={x.line?.ownJob} minJob={x.line?.minJob} lead={x.line?.lead} d={x.line?.d} next={x.line?.shown} busyUnknown={x.line?.busyUnknown} open={x.line ? x.line.open : true} online={x.line?.online} urgent={x.line?.urgent} /> : null}</div>)}</div>
        {onlyNames && <p className="mu sm">{tr('Not who you meant?')} <Link href={link({ names: '0', was: loc.text })}>{matches.length ? tr('Search jobs for “{q}”', { q: sp.q! }) : tr('See all pros')} →</Link></p>}
      </section>}
      {alike.length > 0 && <p className="mu sm alike">{tr('Did you mean')} {alike.map((h, i) => <span key={h.id}>{i > 0 && ', '}<Link href={h.kind === 'co' ? `/company/${h.slug}${areaQuery}` : `/pro/${h.slug}${areaQuery}`}>{h.name}</Link></span>)}?</p>}

      {!only && <>
        {/* The trade shown is marked, also when it was guessed from the words; "All" then really shows every trade. With a
            job chosen the trades are only in the way (the list of the whole trade is one tap away under it). */}
        {(!svc || sp.online) && <nav className="chips trade-row" style={{ marginTop: 16 }} aria-label={tr(jobRow.length ? 'Common jobs' : 'Trades')}>
          {!svc && !jobRow.length && <Link className="chip" aria-current={!trade && !guess ? 'true' : undefined} href={toJob({ trade: sp.q ? 'all' : null, svc: null })}>{tr('All')}</Link>}
          {!svc && !jobRow.length && TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={scope === t ? 'true' : undefined} href={toJob({ trade: t, svc: null })}>{tr(TRADES[t].name)}</Link>)}
          {jobRow.map((s) => <Link key={s.id} className="chip" href={toJob({ svc: s.id, trade: null })}>{svcName(s, lang)}</Link>)}
          {/* "Online now" is a switch beside the jobs and trades, not one of them: marked as on, never as the current one. */}
          <Link className={`chip${sp.online ? ' is-on' : ''}`} href={link({ online: sp.online ? null : '1' })}>● {tr('Online now')}{sp.online && <span className="sr-only"> ({tr('turned on')})</span>}</Link>
        </nav>}

        {!svc && sp.ask && Object.hasOwn(ASK, sp.ask) && <div className="card askwhere" style={{ marginTop: 18, padding: 16 }}>
          <b>{tr(ASK[sp.ask].q)}</b>
          <div className="chips" style={{ marginTop: 10 }}>{ASK[sp.ask].opts.filter(([, id]) => serviceById(id)).map(([l, id]) => <Link key={l} className="chip" href={toJob({ svc: id, ask: null, q: keepQ, trade: null })}>{tr(l)}</Link>)}</div>
          {ASK[sp.ask].hint && <p className="mu xs" style={{ margin: '10px 0 0' }}>{tr(ASK[sp.ask].hint!)}</p>}
        </div>}
        {matches.length > 0 && <div className="card" style={{ marginTop: 18, padding: 16 }}>
          <b>{tr('What needs doing?')}</b>
          <div className="chips jobs-row" style={{ marginTop: 10 }}>{matches.map((m) => <Link key={m.id} className="chip" href={toJob({ svc: m.id, q: keepQ, trade: null })}>{svcName(m, lang)}</Link>)}
            {DIAG[matches[0].trade] && <Link className="chip" href={toJob({ svc: DIAG[matches[0].trade], q: keepQ, trade: null })}>{tr('Not sure yet: diagnostic visit')}</Link>}</div>
          {guess && <p className="mu xs" style={{ margin: '10px 0 0' }}>{tr('Showing below: {pros}.', { pros: tr(TRADE_PROS[guess]).toLowerCase() })}</p>}
        </div>}
        {sp.q && !matches.length && !svc && <div className="card" style={{ marginTop: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <b>{tr('We found no job and no name for “{q}”.', { q: sp.q.slice(0, 60) })}</b>
          <span className="mu sm">{tr('Try other words, pick a trade above, or describe the problem with a photo: pros will tell you what it is.')}</span>
          <div className="chips"><Link className="btn sm" href={`/ask?${new URLSearchParams({ ...(trade ? { trade } : {}), q: sp.q })}`}>{tr('Describe the problem')}</Link><Link className="btn ghost sm" href={`/questions?${new URLSearchParams({ ask: '1', ...(trade ? { trade } : {}), q: sp.q.slice(0, 140) })}`}>{tr('Ask in Questions')}</Link></div>
        </div>}

        {/* Words that match no job: the list below is everybody, under its own heading, not a list of matches. */}
        {sp.q && !matches.length && !svc && lines.length > 0 && <h2 className="allpros">{trade ? tr(TRADE_PROS[trade]) : tr('All pros on NovaFides')}</h2>}
      </>}
      {!onlyNames && <>
        {onlyOwn && sp.online && <div className="chips trade-row"><Link className="chip is-on" href={link({ online: null })}>● {tr('Online now')}<span className="sr-only"> ({tr('turned on')})</span></Link></div>}
        {nearby && <p className="sm res-foot"><span>{tr('Near you')}</span> <Link href={link({ nearby: null, n: null, new: '1' })}>{tr('See all pros for this job')} →</Link></p>}
        {svc && houseKey && <GuideReview svc={svc.id} houseKey={houseKey} lang={lang} />}
        <SearchControls job={!!svc} empty={total === 0} difference={difference} until={until} timeCounts={timeCounts} dayDoubt={dayDoubt} sort={sort} filters={filters} langs={langs} lang={pick.lang ?? ''} max={max ? String(max) : ''} hasPrice={Boolean(svc) && (Boolean(max) || before.some((c) => c.price != null))} few={svc ? total < 2 : lines.length < 2 && ownLines.length < 2} restored={restored} counts={counts} langCounts={langCounts} priceCounts={priceCounts}
          kinds={kinds} says={says} place={place} loc={loc.text} noPrice={!both.some((l) => l.price != null)} rule={rule} online={Boolean(svc || onlyOwn) && !sp.online} />
        {filters.includes('today') && total > 0 && <p className="mu xs">{tr('Showing pros with open hours today by their schedule. The pro confirms the exact time.')}</p>}
        {areaWaits && <p className="mu xs">📍 {tr('Add your city or ZIP above to use “Works in my area”.')}</p>}
        {/* How many the choices leave, said again (to screen readers too) after every change. */}
        <p className={`mu sm res-count${total > 1 ? ' dup' : ''}`} role="status">{nForm(total, lang, both.some((l) => l.co) ? FORMS.lines : FORMS.found)}</p>
        {/* A heading over the list for screen readers (the names below are its sub-headings), unless another one says it. */}
        {lines.length > 0 && !(sp.q && !matches.length && !svc) && (svc || !ownPart) && <h2 className="sr-only">{tr('Pros for this search')}</h2>}
        {noKind && <p className="note sm" role="status">{tr(noKind === 'co' ? 'No companies for this yet. Independent pros are below.' : 'No independent pros for this yet. Companies are below.')}</p>}
        {mineBelow.length > 0 && <p className="sm mine-line">♥ {tr('Your pros here:')} {mineBelow.map((l, i) => <span key={l.key}>{i > 0 && ', '}<Link href={l.co ? `/company/${l.co.slug}${svc ? `?svc=${svc.id}${where}${houseQuery}` : areaQuery}` : `/pro/${l.team[0].p.slug}${svc ? `?svc=${svc.id}${where}${houseQuery}` : areaQuery}`}>{l.co?.name ?? l.team[0].p.name}</Link></span>)}</p>}
        {/* Found by the client's words: the best answer, first. The list of the trade follows under its own name. */}
        {!svc && ownPart}
        {!svc && ownPart && lines.length > 0 && <h2 className="allpros">{scope ? tr(TRADE_PROS[scope]) : tr('All pros on NovaFides')}</h2>}
        <div className="list" style={{ marginTop: 8 }}>
          {withAsk(rowsOf(shown, by).flat())}
          {moreLines(lines.length)}
          {more.length > 0 && <div className="card few-more"><h2>{tr('More pros for this search')}</h2>
            <span className="chips">{more.map((d) => <Link key={d.k} className="chip" href={dropLink(d.k)}>✕ {dropName(d.k)} · {nForm(d.n, lang, FORMS.more)}</Link>)}</span></div>}
          {/* Empty list: say which choice empties it, and offer only ways out that bring pros back (the others stay on). */}
          {emptyDay && <div className="card empty">
            <b>{dayUnknown ? tr('We could not check the pros’ open times just now. Try again in a few minutes.') : tr(dayNone[dayOn!][active.length > 1 ? 1 : 0], what ? { what } : undefined)}</b>
            {urgentNow > 0 && <p style={{ margin: 0 }}>⚡ <Link href={link({ ...cur, f: [...filters.filter((f) => !DAY_FILTERS.includes(f)), 'urgent'].join(','), today: null, sf: '1' })}>{tr('Urgent calls')}: {nForm(urgentNow, lang, FORMS.found)} →</Link></p>}
            {onlineNow > 0 && <p style={{ margin: 0 }}><i className="dot-live" aria-hidden /> <Link href={link({ ...cur, f: noDay, today: null, online: '1', sf: '1' })}>{tr('Online now')}: {nForm(onlineNow, lang, FORMS.found)} →</Link><br /><span className="mu sm">{onlineHere ? tr('They can often come sooner than their calendar says: write to them.') : `${tr('Farther away: ask if they come to you')}.`}</span></p>}
            {soonest ? <><p>{tr('The nearest time: {when}, {name}.', { when: inText(slotLabel(soonest.shown!, tr).join(' ')), name: soonest.co?.name ?? soonest.team[0].p.name })}</p>
              {!soonest.comes && <p>{tr(soonest.d == null ? 'No area listed: ask if they come to you' : 'Farther away: ask if they come to you')}.</p>}
              <Link className="btn wrapbtn" href={askAt(soonest)}>{tr(soonest.co ? 'Request a visit' : 'Ask for this time')}</Link></>
              : !dayUnknown && <p>{tr('No open time this week: ask for a time')}.</p>}
            {/* Other filters on too: the same one-tap ways out as the plain empty list. */}
            {active.length > 1 && <>{!dayUnknown && drops.some((d) => d.k !== dayOn) && <span className="chips">{drops.filter((d) => d.k !== dayOn).map((d) => <Link key={d.k} className="chip" href={dropLink(d.k)}>✕ {dropName(d.k)} · {nForm(d.n, lang, FORMS.found)}</Link>)}</span>}
              <span><Link href={link({ sort: cur.sort, f: null, lang: null, max: null, until: null, today: null, sf: '1' })}>{tr('Clear filters')}</Link></span></>}
            {scope === 'plumbing' && <span className="xs">{tr('Water spreading? Close the main water valve now; it stops the damage while you wait for a pro.')}</span>}</div>}
          {timed.length > 0 && <><h2 className="res-part">{tr('The next free times')}</h2>{rowsOf(timed, 'soon')}</>}
          {untimed.length > 0 && <><h2 className="res-part">{tr('You can ask these pros for a time')}</h2>{rowsOf(untimed, 'soon')}</>}
          {later.length > 5 && <Link className="btn ghost wrapbtn more-lines" href={link({ ...cur, f: noDay, today: null, sort: 'soon', sf: '1' })}>{tr('Show {n} more', { n: later.length - 5 })}</Link>}
          {emptyArea && <div className="card empty">
            <b>{tr(active.length > 1 ? 'With these filters, no pro lists your area in their service area yet.' : 'No pro lists your area in their service area yet.')}</b>
            {!onlyOwn && alertBox()}
            <p>{nForm(without('area'), lang, FORMS.travel)} {townsOf(toLines(before.filter((r) => pass(r, 'area')), scores, { place, keyOf })).join(' · ')}</p>
            <Link className="btn sm" href={link({ ...cur, f: filters.filter((f) => f !== 'area').join(',') || null, today: null, sf: '1' })}>{tr('Show them')} →</Link></div>}
          {/* Nobody for the job or the trade. In this order: tell me when one joins, those farther away, then the request to
              several pros, only when it would reach somebody (else it led to "nobody may take it" and back here). */}
          {nobody && <div className="card empty">
            <b>{!svc ? (what ? tr('{what}: no pros are available on the site right now.', { what }) : tr('No pros are available on the site right now.'))
              : others.length || far.length ? tr('Nobody offers “{what}” here yet. The pros below may take it: ask them.', { what: what! })
              : barred ? tr('Nobody here may take “{job}” yet: in California it needs a contractor license.', { job: what! }) : tr('Nobody offers “{what}” here yet.', { what: what! })}</b>
            {alertBox(true)}
            {(far.length > 0 || reaches) && <div className="chips">{townsOf(far).map((x) => <a key={x} className="chip" href="#res-ask">{x}</a>)}
              {reaches && <Link className="btn ghost sm" href={`/ask?${new URLSearchParams({ trade: svc!.trade, q: what!, ...(houseKey ? { svc: svc!.id, h: houseKey } : {}), ...(area ? { loc: area } : {}) })}`}>{tr('Describe your job')}</Link>}</div>}
            {!others.length && !far.length && !reaches && <p>{tr('You can also ask in Questions: it is public and free, and pros answer when they see it.')} <Link href={`/questions?${new URLSearchParams({ ask: '1', ...(scope ? { trade: scope } : {}), ...(sp.q || svc ? { q: (sp.q || what!).slice(0, 140) } : {}) })}`}>{tr('Ask in Questions')} →</Link></p>}</div>}
          {!total && !emptyDay && !emptyArea && !nobody && <div className="card empty">{hiddenN > 0 && !before.length ? <p>{tr('No pros to show: you hid or blocked the ones who fit this search.')} <Link href="/my-pros">{tr('My pros')} →</Link></p>
            : sp.online && !before.length ? <p>{what ? tr('{what}: no pros are online right now.', { what }) : tr('No pros are online right now.')} <Link href={link({ online: null })}>{tr('All pros')} →</Link></p>
            : <><b>{tr('No pros match these filters.')}</b>
              {drops.length > 0 && <span className="chips">{drops.map((d) => <Link key={d.k} className="chip" href={dropLink(d.k)}>✕ {dropName(d.k)} · {nForm(d.n, lang, FORMS.lines)}</Link>)}</span>}
              <span><Link href={link({ sort: cur.sort, f: null, lang: null, max: null, until: null, today: null, sf: '1' })}>{tr('Clear filters')}</Link></span></>}</div>}
        </div>
        {svc && ownPart}
        {/* Others of the trade who do not list the job: the client can ask, the page does not claim they do it. */}
        {svc && (others.length > 0 || far.length > 0) && <section className="res-ask" id="res-ask" aria-labelledby="res-ask-h">
          <h2 id="res-ask-h">{tr(far.length ? (far.some((l) => l.d == null) ? 'Farther away, or no area listed: ask if they come to you' : 'Farther away: ask if they come to you') : total ? 'You can ask these pros too' : 'You can ask these pros')}</h2>
          <p className="mu sm">{tr('They do not list this job, but they may take it: ask.')}</p>
          <div className="list">{(others.length ? others : far.slice(0, 5)).map((l) => <div key={l.key} className="pc-wrap" data-kind={l.kind}>{card(l)}
            <Link className="btn ghost sm wrapbtn ask-one" href={l.co ? `/company/${l.co.slug}?svc=${svc.id}${where}${houseQuery}` : `/book?${new URLSearchParams({ pro: l.team[0].p.slug, svc: svc.id, ...(houseKey ? { h: houseKey } : {}), estimate: '1', ...(area ? { loc: area } : {}) })}`}>{tr('Ask about this job')} →</Link></div>)}</div>
        </section>}
        {svc && <p className="res-foot sm"><Link href={everyone}>{tr(TRADE_PROS[svc.trade])} →</Link></p>}
        <p className="mu xs" style={{ marginTop: 14 }}>🤝 {tr('Your request is never sold or passed to anyone you did not choose. Pros do not pay us for your contact.')}</p>
        {!nobody && !emptyArea && !onlyOwn && alertBox()}
      </>}
      <CompareBar label={tr('Compare')} houseKey={houseKey} svc={svc?.id} loc={area} />
    </div></section>
  );
}
