'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { searchRanked, TRADES, typoFix, type Trade } from '@/lib/catalog';
import { confident } from '@/lib/search';
import Icon from './Icon';
import { useLang, useT } from './I18n';
import { svcName } from '@/lib/i18n-base';
import { CITIES } from '@/lib/areas';
import { worstDanger } from '@/lib/danger';
import GasAlert from './GasAlert';
import DangerNote from './DangerNote';

/**
 * The one search: what is wrong + where. It is a plain form to /search too, so a tap on "Find a pro" works even before
 * the page's script has loaded on a slow phone. Suggestions follow the combobox pattern (arrow keys, screen readers).
 */
/** `shown`: the warning the page above already shows for these words (the box then does not repeat it). */
export default function SearchBox({ initial = '', trade, loc: loc0 = '', vision = false, shown = null }: { initial?: string; trade?: Trade | null; loc?: string; vision?: boolean; shown?: 'gas' | 'elec' | 'flood' | null }) {
  const t = useT(); const lang = useLang(); const id = useId();
  const [q, setQ] = useState(initial);
  const [loc, setLoc] = useState(loc0);
  // Back or forward to another search keeps this box on the page: it shows that search's words and place again.
  useEffect(() => { setQ(initial); }, [initial]);
  useEffect(() => { setLoc(loc0); }, [loc0]);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1); // the suggestion picked with the arrow keys
  const router = useRouter();
  const ranked = useMemo(() => searchRanked(q, trade, 7), [q, trade]);
  const hits = ranked.map((h) => h.s);
  // Words read with a typo fixed ("plumer" as "plumber"): Enter opens the results with the words as typed, where the page
  // says how it read them and offers "Search instead for" the typed words. A picked suggestion still opens its job.
  const fixedQ = useMemo(() => (q.trim() ? typoFix(q, trade) : null), [q, trade]);
  const typoed = fixedQ !== null;
  // A danger read with a typo fixed ("gas leek") shows its warning too.
  const danger = worstDanger(q, fixedQ);
  // A gas leak is not a job to pick: the warning replaces the suggestions. Sparks or a flood keep them (the job is real).
  const list = open && danger !== 'gas' && hits.length > 0;
  useEffect(() => { setAt(-1); }, [q]);
  // The picked suggestion stays in sight in a short list (a small screen, the keyboard open), and not under the warning
  // pinned on top of the list (it can take two or three lines).
  useEffect(() => {
    const o = at >= 0 ? document.getElementById(`${id}-o${at}`) : null; if (!o) return;
    o.scrollIntoView({ block: 'nearest' });
    const box = o.parentElement; const warn = box?.querySelector<HTMLElement>('.sugg-warn');
    const under = warn ? warn.getBoundingClientRect().bottom - o.getBoundingClientRect().top : 0;
    if (box && under > 0) box.scrollTop -= under;
  }, [at, id]);
  const closing = useRef<number | undefined>(undefined); // closes the list a moment after the box loses focus (a tap on a suggestion lands first)
  const remember = (v: string) => { const l = v.trim().slice(0, 40); if (l && l.length < 3) return; try { document.cookie = l ? `nf_loc=${encodeURIComponent(l)}; path=/; max-age=31536000; samesite=lax` : 'nf_loc=; path=/; max-age=0'; } catch { /* cookies off */ } };
  // A place that came in a link (/search?loc=94566) is remembered too, so the pro's estimate form opens with it.
  useEffect(() => { if (loc0.trim()) remember(loc0); }, [loc0]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (svc?: string) => {
    const p = new URLSearchParams(); if (svc) p.set('svc', svc);
    // Sparks, water or gas in the words: they go along with the chosen job, so the results page keeps the warning.
    if (q.trim() && (!svc || danger)) p.set('q', q.trim().slice(0, 300));
    if (trade) p.set('trade', trade);
    const l = loc.trim().slice(0, 40);
    remember(l);
    if (l) p.set('loc', l);
    // The page opens without a link click: tell the top progress bar (not for the search already shown, which opens nothing).
    if (location.pathname !== '/search' || new URLSearchParams(location.search).toString() !== p.toString()) window.dispatchEvent(new Event('nf-nav'));
    router.push(`/search?${p}`); setOpen(false);
  };
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && !list && hits.length) { e.preventDefault(); setOpen(true); setAt(0); return; }
    if (!list) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % hits.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(at <= 0 ? hits.length - 1 : at - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); setAt(-1); }
  };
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
    <form className="sbox" role="search" action="/search" method="get" onSubmit={(e) => { e.preventDefault(); go(list && at >= 0 && hits[at] ? hits[at].id : confident(ranked) && !typoed ? hits[0]?.id : undefined); }}>
      <Icon name="search" />
      <span className="sbox-q">
        <input className="inp" name="q" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={(e) => { clearTimeout(closing.current); setOpen(true); lift(e.currentTarget); }} onBlur={() => { closing.current = window.setTimeout(() => setOpen(false), 150); }} onKeyDown={keys}
          placeholder={t('What needs fixing? e.g. leaking faucet, EV charger, TV mount')} aria-label={t('Search services')} autoComplete="off" enterKeyHint="search" maxLength={300}
          role="combobox" aria-expanded={list} aria-controls={list ? `${id}-list` : undefined} aria-autocomplete="list" aria-activedescendant={list && at >= 0 && at < hits.length ? `${id}-o${at}` : undefined} />
        {list && (
          <span className="sugg" role="listbox" id={`${id}-list`} aria-label={t('Suggested jobs')}>
            {/* The open list covers what is under the form: the first step of the warning stays in sight on top of it
                (screen readers get the full warning under the form, so this copy is hidden from them). */}
            {(danger === 'elec' || danger === 'flood') && <span className="sugg-warn" aria-hidden="true">⚠ {t(danger === 'elec' ? 'Smoke or flames? Leave the house and call 911.' : 'Close the main water valve now.')}</span>}
            {hits.map((s, i) => (
              <button type="button" role="option" tabIndex={-1} id={`${id}-o${i}`} aria-selected={i === at} key={s.id} onMouseDown={(e) => e.preventDefault()} onClick={() => go(s.id)}>
                <span>{svcName(s, lang)}</span><span className="mu xs">{t(TRADES[s.trade].name)}</span>
              </button>
            ))}
          </span>
        )}
      </span>
      {trade && <input type="hidden" name="trade" value={trade} />}
      <label className="sbox-loc" title={t('City or ZIP')}>
        <Icon name="pin" size={16} />
        <input name="loc" value={loc} onChange={(e) => { setLoc(e.target.value); remember(e.target.value); }} onFocus={(e) => lift(e.currentTarget)} list="nf-cities" placeholder={t('City or ZIP')} aria-label={t('City or ZIP')} autoComplete="postal-code" maxLength={40} enterKeyHint="search" />
        <datalist id="nf-cities">{CITIES.map((c) => <option key={c.name} value={c.name} />)}</datalist>
      </label>
      <button className="btn sbox-go">{t('Find a pro')}</button>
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
