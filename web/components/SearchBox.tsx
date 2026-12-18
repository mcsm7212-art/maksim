'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { searchRanked, TRADES, type Trade } from '@/lib/catalog';
import { confident } from '@/lib/search';
import Icon from './Icon';
import { useLang, useT } from './I18n';
import { svcName } from '@/lib/i18n-base';
import { CITIES } from '@/lib/areas';
import { gasDanger } from '@/lib/danger';
import GasAlert from './GasAlert';

export default function SearchBox({ initial = '', trade, loc: loc0 = '' }: { initial?: string; trade?: Trade | null; loc?: string }) {
  const t = useT(); const lang = useLang();
  const [q, setQ] = useState(initial);
  const [loc, setLoc] = useState(loc0);
  // Back or forward to another search keeps this box on the page: it shows that search's words and place again.
  useEffect(() => { setQ(initial); }, [initial]);
  useEffect(() => { setLoc(loc0); }, [loc0]);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ranked = useMemo(() => searchRanked(q, trade, 7), [q, trade]);
  const hits = ranked.map((h) => h.s);
  const danger = gasDanger(q);
  const remember = (v: string) => { const l = v.trim().slice(0, 40); if (l && l.length < 3) return; try { document.cookie = l ? `nf_loc=${encodeURIComponent(l)}; path=/; max-age=31536000; samesite=lax` : 'nf_loc=; path=/; max-age=0'; } catch { /* cookies off */ } };
  // A place that came in a link (/search?loc=94566) is remembered too, so the pro's estimate form opens with it.
  useEffect(() => { if (loc0.trim()) remember(loc0); }, [loc0]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (svc?: string) => {
    const p = new URLSearchParams(); if (svc) p.set('svc', svc); else if (q.trim()) p.set('q', q.trim()); if (trade) p.set('trade', trade);
    const l = loc.trim().slice(0, 40);
    remember(l);
    if (l) p.set('loc', l);
    // The page opens without a link click: tell the top progress bar (not for the search already shown, which opens nothing).
    if (location.pathname !== '/search' || new URLSearchParams(location.search).toString() !== p.toString()) window.dispatchEvent(new Event('nf-nav'));
    router.push(`/search?${p}`); setOpen(false);
  };
  return (
    <>
    <form className="sbox" role="search" onSubmit={(e) => { e.preventDefault(); go(confident(ranked) ? hits[0]?.id : undefined); }}>
      <Icon name="search" />
      <input className="inp" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={t('What needs fixing? e.g. leaking faucet, EV charger, TV mount')} aria-label={t('Search services')} autoComplete="off" />
      <label className="sbox-loc" title={t('City or ZIP')}>
        <Icon name="pin" size={16} />
        <input value={loc} onChange={(e) => { setLoc(e.target.value); remember(e.target.value); }} list="nf-cities" placeholder={t('City or ZIP')} aria-label={t('City or ZIP')} autoComplete="postal-code" maxLength={40} />
        <datalist id="nf-cities">{CITIES.map((c) => <option key={c.name} value={c.name} />)}</datalist>
      </label>
      <button className="btn sbox-go">{t('Find a pro')}</button>
      <a href="/photo" className="sbox-cam" title={t('Search by photo')} aria-label={t('Search by photo')}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
        <span>{t('Photo')}</span>
      </a>
      {open && !danger && hits.length > 0 && (
        <div className="sugg" role="listbox">
          {hits.map((s) => (
            <button type="button" key={s.id} onMouseDown={(e) => e.preventDefault()} onClick={() => go(s.id)}>
              <span>{svcName(s, lang)}</span><span className="mu xs">{t(TRADES[s.trade].name)}</span>
            </button>
          ))}
        </div>
      )}
    </form>
    {danger && <GasAlert t={t} compact />}
    </>
  );
}
