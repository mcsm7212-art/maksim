'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Trade } from '@/lib/catalog';
import type { Found } from '@/lib/find-typing';
import Icon from './Icon';
import { useLang, useT } from './I18n';
import { svcName } from '@/lib/i18n-base';
import { newPerson, oldWords } from '@/lib/drafts';
import { CITIES } from '@/lib/areas';
import { COMMON_JOBS, FILTER_LABEL, SORT_LABEL, TRADE_PROS } from '@/lib/search-ui';
import GasAlert from './GasAlert';
import DangerNote from './DangerNote';

// What reads the words (lib/find-box.ts) is large, so it comes after the page: when the page has settled or the box is
// touched, whichever is first. Until then the box is a plain form, and the results page reads the words the same way.
type Reader = typeof import('@/lib/find-box');
let reader: Reader | null = null, coming: Promise<Reader> | null = null;
const bring = () => (coming ??= import('@/lib/find-box').then((m) => (reader = m), (e) => { coming = null; throw e; }));

/**
 * The one search: what is wrong, or who (a pro or a company by name), + where. It is a plain form to /search too, so a tap
 * on "Find a pro" works even before the page's script has loaded on a slow phone. Suggestions follow the combobox pattern
 * (arrow keys, screen readers): jobs at once, from the phone itself; names under them when the server has answered.
 */
/** `shown`: the warning the page above already shows for these words (the box then does not repeat it). `fresh`: a new
 *  search (the home page): its results open clean, without the order and filters of the last visit. */
export default function SearchBox({ initial = '', trade, loc: loc0 = '', vision = false, shown = null, fresh = false }: { initial?: string; trade?: Trade | null; loc?: string; vision?: boolean; shown?: 'gas' | 'elec' | 'flood' | null; fresh?: boolean }) {
  const t = useT(); const lang = useLang(); const id = useId();
  const [q, setQ] = useState(initial);
  const [loc, setLoc] = useState(loc0);
  // Back or forward to another search keeps this box on the page: it shows that search's words and place again.
  useEffect(() => { setQ(initial); }, [initial]);
  useEffect(() => { setLoc(loc0); }, [loc0]);
  const [open, setOpen] = useState(false);
  const [R, setR] = useState<Reader | null>(null);
  const load = () => { if (!R) bring().then(setR, () => { /* no connection: asked for again at the next touch */ }); };
  useEffect(() => {
    if (reader) return setR(reader);
    const idle = window.requestIdleCallback as typeof window.requestIdleCallback | undefined; // Safari has none
    const id = idle ? idle(load, { timeout: 4000 }) : window.setTimeout(load, 1500);
    return () => (idle ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Typed before the page's script was ready (a slow phone): the words and the place stay, and the words get their suggestions.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const field = (n: string) => form.current?.elements.namedItem(n) as HTMLInputElement | null; const w = field('q'), l = field('loc');
    if (w && w.value !== initial) { setQ(w.value); setOpen(document.activeElement === w); load(); }
    if (l && l.value !== loc0) setLoc(l.value);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [pick, setPick] = useState<string | null>(null); // the suggestion picked with the arrow keys
  const router = useRouter();
  // "Clogged toilet in San Mateo": the jobs are read from the words without the place. Another place typed into its own
  // field is stronger; one that only stood there from the last visit is not.
  const byHand = loc.trim() !== '' && loc.trim() !== loc0.trim();
  const said = useMemo(() => R?.placeSaid(q)?.rest || q, [R, q]);
  const ranked = useMemo(() => R?.searchRanked(said, trade, 7) ?? [], [R, said, trade]);
  // Words read with a typo fixed ("plumer" as "plumber"): Enter opens the results with the words as typed, where the page
  // says how it read them and offers "Search instead for" the typed words. A picked suggestion still opens its job.
  const fixedQ = useMemo(() => (R && said.trim() ? R.typoFix(said, trade) : null), [R, said, trade]);
  const typoed = fixedQ !== null;
  // A danger read with a typo fixed ("gas leek") shows its warning too.
  const danger = useMemo(() => R?.worstDanger(q, fixedQ) ?? null, [R, q, fixedQ]);
  // Pros and companies by name: asked after a short pause, and only for words that can be a name (askWords). Everybody
  // found so far stays known while the box is on the page, so a name does not blink out between two letters.
  const words = !R || danger === 'gas' ? null : R.askWords(q);
  const [got, setGot] = useState<{ asked: Record<string, number>; names: Found[] }>({ asked: {}, names: [] });
  const names = useMemo(() => (!R || danger === 'gas' ? [] : R.namesFor(q, got.names)), [R, q, got.names, danger]);
  const waiting = words !== null && got.asked[words] === undefined;
  useEffect(() => {
    // Words that found somebody are not asked again. Nobody may also be a failed answer: asked again when they come back.
    if (!open || !words || got.asked[words]) return;
    const stop = new AbortController(); let left = false;
    const pause = setTimeout(async () => {
      const late = setTimeout(() => stop.abort(), 8000); let found: Found[] = [];
      try { const r = await fetch(`/api/find?q=${encodeURIComponent(words)}`, { signal: stop.signal }); if (r.ok) found = (await r.json()).names ?? []; } catch { /* no connection, or too slow: the jobs are there */ }
      clearTimeout(late); if (left) return;
      setGot((g) => ({ asked: { ...g.asked, [words]: found.length }, names: [...g.names, ...found.filter((n) => !g.names.some((x) => x.kind === n.kind && x.slug === n.slug))] }));
    }, 200);
    return () => { left = true; clearTimeout(pause); stop.abort(); };
  }, [open, words]); // eslint-disable-line react-hooks/exhaustive-deps
  // The place that is no part of a name ("San Mateo Plumbing"), and the words without it.
  const place = useMemo(() => R?.placeSaid(q, waiting && !byHand ? null : names) ?? null, [R, q, names, waiting, byHand]);
  // "Plumber", "лучший электрик рядом": the words ask for a trade, so its list is the first row, with the choices they make,
  // and its most common jobs follow.
  const asked = useMemo(() => { const a = !R || danger === 'gas' ? null : R.whoAsked(q); return a?.loc && byHand ? { ...a, loc: loc.trim().slice(0, 40) } : a; }, [R, q, danger, byHand, loc]);
  // Seven jobs; five while names may still come under them, so nothing moves under a finger when they do. Jobs for words
  // read with a typo fixed are a guess: two then, so "Walter" is not lost under a screen of water heaters.
  const jobs = asked ? (asked.trade ? (COMMON_JOBS[asked.trade] ?? []).slice(0, 4).map((id) => R!.serviceById(id)!) : [])
    : ranked.slice(0, waiting || names.length ? (typoed ? 2 : 5) : 7).map((h) => h.s);
  const rows = [...(asked ? ['list'] : []), ...jobs.map((s) => s.id), ...names.map((n) => `${n.kind}/${n.slug}`)]; // one list for the arrow keys
  const j0 = asked ? 1 : 0, n0 = j0 + jobs.length; // where the jobs and the names begin in it
  const at = pick === null ? -1 : rows.indexOf(pick);
  // A gas leak is not a job to pick: the warning replaces the suggestions. Sparks or a flood keep them (the job is real).
  const list = open && danger !== 'gas' && rows.length > 0;
  useEffect(() => { setPick(null); }, [q]);
  // The picked suggestion stays in sight in a short list (a small screen, the keyboard open), and not under the warning
  // pinned on top of the list (it can take two or three lines). The list moves, not the page: the typed words stay in sight.
  useEffect(() => {
    const o = at >= 0 ? document.getElementById(`${id}-o${at}`) : null; const box = o?.closest('.sugg'); if (!o || !box) return;
    const warn = box.querySelector<HTMLElement>('.sugg-warn')?.offsetHeight ?? 0; const b = box.getBoundingClientRect(), r = o.getBoundingClientRect();
    const by = Math.min(0, r.top - b.top - warn) || Math.max(0, r.bottom - b.bottom); box.scrollTop += by;
    if (r.bottom - by > window.innerHeight || r.top - by < 0) o.scrollIntoView({ block: 'nearest' }); // a window too low even for the list
  }, [at, id]);
  const closing = useRef<number | undefined>(undefined); // closes the list a moment after the box loses focus (a tap on a suggestion lands first)
  const remember = (v: string) => { const l = v.trim().slice(0, 40); if (l && l.length < 3) return; try { document.cookie = l ? `nf_loc=${encodeURIComponent(l)}; path=/; max-age=31536000; samesite=lax` : 'nf_loc=; path=/; max-age=0'; } catch { /* cookies off */ } };
  // A ZIP checked in either house preview is also the ZIP for the main search.
  useEffect(() => {
    if (!fresh) return;
    const checked = (e: Event) => {
      const zip = (e as CustomEvent<string>).detail;
      if (/^\d{5}$/.test(zip)) { setLoc(zip); remember(zip); }
    };
    window.addEventListener('nf-house-zip', checked);
    return () => window.removeEventListener('nf-house-zip', checked);
  }, [fresh]);
  // Includes a location cleared when another person signed in on this browser.
  useEffect(() => { if (fresh) window.dispatchEvent(new Event('nf-search-place')); }, [fresh, loc]);
  // A place that came in a link (/search?loc=94566) is remembered too, so the pro's estimate form opens with it. Not the street in the address of a list that somebody searched
  // who has signed out here since: "Back" opens it for the next person, whose home page showed it from then on.
  useEffect(() => {
    if (newPerson() && !new URLSearchParams(location.search).get('loc')) { setLoc(''); return; }
    if (loc0.trim() && !oldWords()) remember(loc0);
  }, [loc0]); // eslint-disable-line react-hooks/exhaustive-deps
  // The page opens without a link click: tell the top progress bar (not for the search already shown, which opens nothing).
  const openPage = (to: string) => {
    if (`${location.pathname}?${new URLSearchParams(location.search)}` !== to) window.dispatchEvent(new Event('nf-nav'));
    router.push(to); setOpen(false);
  };
  const go = (svc?: string) => {
    const p = new URLSearchParams(), to = svc ? R?.placeSaid(q) : place; if (svc) p.set('svc', svc);
    // Sparks, water or gas in the words: they go along with the chosen job, so the results page keeps the warning.
    const typed = to?.rest ?? (svc || !R ? q.trim() : R.pageWords(q, names));
    if (typed && (!svc || danger)) p.set('q', typed.slice(0, 300));
    if (trade) p.set('trade', trade);
    const l = (to && !byHand ? to.loc : loc).trim().slice(0, 40);
    remember(l);
    if (l) p.set('loc', l);
    // The place in the words is not settled here (no script yet, or it may belong to a name): the results page reads them then,
    // and it must know a place typed by hand from the one that stood here.
    if (!R || (!svc && !to && R.placeIn(q))) p.set('was', loc0.trim());
    if (fresh) p.set('new', '1');
    openPage(`/search?${p}`);
  };
  /** The list of the trade the words ask for. */
  const goAsked = () => { const l = loc.trim().slice(0, 40); remember(l); openPage(R!.askedHref(asked!, { loc: l })); };
  // A name leads straight to its page, with no list between.
  const visit = (n: Found) => openPage(`/${n.kind === 'co' ? 'company' : 'pro'}/${n.slug}`);
  // Enter or "Find a pro": the row picked with the arrows, or what the words mean.
  const submit = () => {
    if (list && at >= 0) { if (at < j0) goAsked(); else if (at < n0) go(jobs[at - j0].id); else visit(names[at - n0]); return; }
    // Nobody here is called "Best Plumber": the trade's list, with no page between. Not known yet: the results page asks.
    if (asked && words && !waiting && (place || !names.some((n) => n.fit >= 3))) return goAsked();
    const to = R?.onEnter(q, trade, names, place); if (to && typeof to === 'object') visit(to); else go(to ?? undefined);
  };
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && !list && rows.length) { e.preventDefault(); setOpen(true); setPick(rows[0]); return; }
    if (!list) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setPick(rows[(at + 1) % rows.length]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPick(rows[at <= 0 ? rows.length - 1 : at - 1]); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); setPick(null); }
  };
  // What every row of the list has, numbered through both groups. The box keeps the keyboard (a tap does not take it).
  const row = (i: number) => ({ type: 'button' as const, role: 'option', tabIndex: -1, id: `${id}-o${i}`, 'aria-selected': i === at, 'aria-posinset': i + 1, 'aria-setsize': rows.length, onMouseDown: (e: React.MouseEvent) => e.preventDefault() });
  // Phones: the keyboard covers half the screen. The box moves up under the header, so the suggestions fit above it.
  const lift = (el: HTMLElement) => {
    if (!matchMedia('(max-width: 760px)').matches) return;
    setTimeout(() => el.closest('form')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 300);
  };
  // Photo recognition off: the camera adds a photo to a request the pros look at, and keeps what was typed.
  const photo = vision ? '/photo' : `/ask?${new URLSearchParams({ photo: '1', ...(trade ? { trade } : {}), ...(q.trim() ? { q: q.trim().slice(0, 300) } : {}) })}`;
  const photoLabel = vision ? t('Search by photo') : t('Add a photo to your request');
  return (
    <>
    <form ref={form} className="sbox" role="search" action="/search" method="get" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Icon name="search" />
      <span className="sbox-q">
        <input className="inp" name="q" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={(e) => { load(); clearTimeout(closing.current); setOpen(true); lift(e.currentTarget); }} onBlur={() => { closing.current = window.setTimeout(() => setOpen(false), 150); }} onKeyDown={keys}
          placeholder={t('Problem, pro or company')} aria-label={t('Problem, or the name of a pro or company')} autoComplete="off" enterKeyHint="search" maxLength={300}
          role="combobox" aria-expanded={list} aria-controls={list ? `${id}-list` : undefined} aria-autocomplete="list" aria-activedescendant={list && at >= 0 ? `${id}-o${at}` : undefined} />
        {list && (
          <span className="sugg" role="listbox" id={`${id}-list`} aria-label={t('Suggestions')}>
            {/* The open list covers what is under the form: the first step of the warning stays in sight on top of it
                (screen readers get the full warning under the form, so this copy is hidden from them). */}
            {(danger === 'elec' || danger === 'flood') && <span className="sugg-warn" aria-hidden="true">⚠ {t(danger === 'elec' ? 'Smoke or flames? Leave the house and call 911.' : 'Close the main water valve now.')}</span>}
            {asked && <span className="sugg-g" role="group" aria-label={t('Pros and companies')}>
              <button {...row(0)} className="sugg-all" onClick={goAsked}>
                <b>{t(asked.trade ? TRADE_PROS[asked.trade] : 'All pros')}{asked.loc ? ` · ${asked.loc}` : ''}</b>
                <span className="mu xs">{[...asked.f.map((k) => t(FILTER_LABEL[k] ?? k)), asked.lang ? t(asked.lang) : '', asked.sort ? t(SORT_LABEL[asked.sort]) : ''].filter(Boolean).join(' · ') || t('Pros and companies')} →</span>
              </button></span>}
            {jobs.length > 0 && <span className="sugg-g" role="group" aria-label={t('Suggested jobs')}>{jobs.map((s, i) => (
              <button key={s.id} {...row(j0 + i)} onClick={() => go(s.id)}>
                <span>{svcName(s, lang)}</span><span className="mu xs">{t(R!.TRADES[s.trade].name)}</span>
              </button>
            ))}</span>}
            {names.length > 0 && <span className="sugg-g" role="group" aria-labelledby={`${id}-who`}>
              <span className="sugg-h" role="presentation" id={`${id}-who`}>{t('Pros and companies')}</span>
              {names.map((n, i) => (
                <button key={rows[n0 + i]} {...row(n0 + i)} className="sugg-n" onClick={() => visit(n)}>
                  <b>{n.name}</b>
                  <span className="sugg-who"><span className="mu xs">{[t(R!.tradeLabel({ trade: n.trade, customTrade: n.custom })), n.kind === 'co' ? t('Company') : n.firm || n.area].filter(Boolean).join(' · ')}</span>
                    {n.fresh && <span className="badge p">{t('New · not checked yet')}</span>}{n.paused && <span className="badge n">{t('Not taking jobs now')}</span>}</span>
                </button>
              ))}</span>}
          </span>
        )}
      </span>
      {trade && <input type="hidden" name="trade" value={trade} />}
      {fresh && <input type="hidden" name="new" value="1" />}
      <input type="hidden" name="was" value={loc0} />
      <label className="sbox-loc" title={t('City or ZIP')}>
        <Icon name="pin" size={16} />
        <input name="loc" value={loc} onChange={(e) => { setLoc(e.target.value); remember(e.target.value); }} onFocus={(e) => lift(e.currentTarget)} list="nf-cities" placeholder={t('City or ZIP')} aria-label={t('City or ZIP')} autoComplete="postal-code" maxLength={40} enterKeyHint="search" />
        <datalist id="nf-cities">{CITIES.map((c) => <option key={c.name} value={c.name} />)}</datalist>
      </label>
      <button className="btn sbox-go">{t('Find')}</button>
      <a href={photo} className="sbox-cam" title={photoLabel} aria-label={photoLabel}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
        <span>{t('Photo')}</span>
      </a>
    </form>
    {danger === 'gas' && danger !== shown && <GasAlert t={t} compact />}
    {(danger === 'elec' || danger === 'flood') && danger !== shown && <DangerNote t={t} kind={danger} compact />}
    </>
  );
}
