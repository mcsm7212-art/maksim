'use client';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useT } from './I18n';
import { DAY_FILTERS, FILTER_GROUPS, FILTER_LABEL, MAIN_SORTS, PRICE_CAPS, SORT_LABEL } from '@/lib/search-ui';

type Pick = { sort: string; f: string[]; lang: string; max: string };
/** Remembered for the next visit (the page brings back the sort, filters and language, not a day or a price cap). */
const remember = (x: Pick) => {
  const keep = new URLSearchParams();
  if (x.sort && x.sort !== 'best') keep.set('sort', x.sort);
  if (x.f.length) keep.set('f', x.f.join(','));
  if (x.lang) keep.set('lang', x.lang);
  if (x.max) keep.set('max', x.max);
  try { document.cookie = `nf_sf=${encodeURIComponent(keep.toString())}; path=/; max-age=31536000; samesite=lax`; } catch { /* cookies off */ }
};

// The search the Filters panel was left open on, in this tab. Back from a profile, the panel opens again for that search,
// so the list sits where the client left it (closed, every card would be higher by the panel's height).
let openFor: string | null = null;
const CHOICES = ['sort', 'f', 'lang', 'max', 'sf', 'today'];

/** Sort and filters for the search results. The choice is remembered for next time. */
/** `counts`: how many pros each filter would leave with the other choices on (no number for a filter that is on). */
export default function SearchControls({ sort, filters, langs, lang, max, hasPrice, few = false, restored = false, counts = {}, langCounts = {}, priceCounts = {} }: { sort: string; filters: string[]; langs: string[]; lang: string; max: string; hasPrice: boolean; few?: boolean; restored?: boolean; counts?: Record<string, number>; langCounts?: Record<string, number>; priceCounts?: Record<string, number> }) {
  const t = useT(); const router = useRouter(); const path = usePathname(); const sp = useSearchParams();
  // What the client picked while the page is still answering: a second tap builds on the first one (two quick taps on
  // License and Insurance keep both), and the chips show the choice at once.
  const [mine, setMine] = useState<Pick | null>(null);
  // Whatever address the page lands on is the answer to the newest navigation (Next.js drops a navigation that is still
  // on its way when a newer one starts, a tap here or a link elsewhere on the page), so it replaces the client's pick.
  const q = sp.toString();
  useEffect(() => {
    setMine(null);
    // The choice the page shows is remembered (also one set by a link: Clear filters, Show them, the next free time),
    // so the next visit does not bring back what the client just cleared.
    if (sp.get('sf') === '1') remember({ sort, f: filters, lang, max });
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  // The search itself, without the choices made here: picking a filter keeps the panel open for the same search.
  const base = new URLSearchParams(q); CHOICES.forEach((k) => base.delete(k)); base.sort();
  const here = `${path}?${base}`;
  const [open, setOpen] = useState(() => openFor === here);
  const sumRef = useRef<HTMLElement>(null);
  const now: Pick = mine ?? { sort, f: filters, lang, max };
  // While the page is answering, the numbers on the chips belong to the old choice: leave them off until it answers.
  const cnt = mine ? {} : counts; const lcnt = mine ? {} : langCounts; const pcnt = mine ? {} : priceCounts;
  const go = (patch: Partial<Pick>) => {
    const next: Pick = { ...now, ...patch };
    setMine(next);
    // Start from what is shown now, also when it came from the remembered choice and not from the address
    // (navigation review 2: changing one filter dropped the other remembered ones).
    const p = new URLSearchParams(sp.toString());
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set('sort', next.sort === 'best' ? '' : next.sort); set('f', next.f.join(',')); set('lang', next.lang); set('max', next.max);
    // "today=1" (from Urgent or the home page) only turns Today on once; from here the filters say it, so Today can go off.
    p.delete('today');
    remember(next);
    p.set('sf', '1');
    const to = p.toString();
    // Back to the address the page already shows (a filter on and off again before the page answered): the address will
    // not change, so the page's own state is the answer; the call still stops the earlier tap's navigation.
    if (to === q) setMine(null);
    router.replace(`${path}?${to}`, { scroll: false });
  };
  // One day at a time: Today, Tomorrow and Weekend replace each other (the page keeps only one).
  const toggle = (f: string) => {
    const s = new Set(now.f);
    if (s.has(f)) s.delete(f);
    else { if (DAY_FILTERS.includes(f)) for (const d of DAY_FILTERS) s.delete(d); s.add(f); }
    go({ f: [...s] });
  };
  const count = now.f.length + (now.lang ? 1 : 0) + (now.max ? 1 : 0);
  // The choices that are on, each with its own way off (shown outside the panel, so nothing has to be opened first).
  const offs: { k: string; label: string; off: () => void }[] = [
    ...now.f.map((k) => ({ k, label: t(FILTER_LABEL[k] ?? k), off: () => toggle(k) })),
    ...(now.lang ? [{ k: 'lang', label: now.lang, off: () => go({ lang: '' }) }] : []),
    ...(now.max ? [{ k: 'max', label: `≤ $${Number(now.max).toLocaleString('en-US')}`, off: () => go({ max: '' }) }] : []),
  ];
  const clear = () => go({ f: [], lang: '', max: '' });
  // A choice turned off here leaves the row: the focus moves to the one that takes its place, else to "Filters".
  const drop = (e: MouseEvent<HTMLButtonElement>, off: () => void) => {
    const row = e.currentTarget.parentElement; const chips = () => (row?.isConnected ? [...row.querySelectorAll<HTMLElement>('.chip')] : []);
    const i = chips().indexOf(e.currentTarget);
    off();
    requestAnimationFrame(() => { const left = chips(); (left[i] ?? left[i - 1] ?? sumRef.current)?.focus(); });
  };
  const clearAll = () => { clear(); requestAnimationFrame(() => sumRef.current?.focus()); };
  return (
    <div className="sctl">
      {/* Choices kept from the last visit can hide pros without the visitor knowing why: say so, with a reset. */}
      {restored && <p className="mu xs sctl-restored" role="status">{t('Your sort and filters from last time are on.')} <button type="button" className="linkbtn xs" onClick={() => go({ sort: 'best', f: [], lang: '', max: '' })}>{t('Reset')}</button></p>}
      {/* With one pro or none there is nothing to put first: only the filters stay. */}
      {!few && <><div className="sctl-sort" role="group" aria-label={t('Show first')}>
        <span>{t('Show first')}</span>
        {MAIN_SORTS.map((k) => <button type="button" key={k} className="chip" aria-pressed={now.sort === k} onClick={() => go({ sort: k })}>{t(SORT_LABEL[k])}</button>)}
        <select className="inp" value={MAIN_SORTS.includes(now.sort) ? '' : now.sort} onChange={(e) => go({ sort: e.target.value || 'best' })} aria-label={t('More ways to sort')}>
          <option value="">{t('More')}…</option>
          {Object.entries(SORT_LABEL).filter(([k]) => !MAIN_SORTS.includes(k)).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
        </select>
      </div></>}
      {/* Closed until the client opens it (open, it pushed the pros below the first phone screen); the line itself
          says which choices are on. */}
      <details className="sctl-f" open={open} onToggle={(e) => { const o = e.currentTarget.open; openFor = o ? here : null; if (o !== open) setOpen(o); }}>
        <summary ref={sumRef}>{t('Filters')}{count > 0 && <span className="cnt">{count}</span>}</summary>
        {FILTER_GROUPS.map(([g, items]) => (
          <div key={g} className="sctl-row" role="group" aria-label={t(g)}><span className="mu xs">{t(g)}</span>
            {items.map(([k, v]) => { const on = now.f.includes(k); const n = on ? undefined : cnt[k];
              // A filter that would leave nobody is greyed out, with its 0: no tap into an empty page.
              return <button type="button" key={k} className="chip" aria-pressed={on} disabled={n === 0} onClick={() => toggle(k)}>{t(v)}{n != null && <span className="cnt">{n}</span>}</button>; })}
          </div>))}
        {/* Also with one language only, and always with the chosen one, so it can be turned off again. */}
        {(langs.length > 0 || now.lang) && <div className="sctl-row" role="group" aria-label={t('Language')}><span className="mu xs">{t('Language')}</span>
          {(now.lang && !langs.includes(now.lang) ? [...langs, now.lang] : langs).map((l) => { const on = now.lang === l; const n = on ? undefined : lcnt[l];
            return <button type="button" key={l} className="chip" aria-pressed={on} disabled={n === 0} onClick={() => go({ lang: on ? '' : l })}>{l}{n != null && <span className="cnt">{n}</span>}</button>; })}</div>}
        {hasPrice && <div className="sctl-row" role="group" aria-label={t('Price up to')}><span className="mu xs">{t('Price up to')}</span>
          {PRICE_CAPS.map((m) => { const on = now.max === m; const n = on ? undefined : pcnt[m];
            return <button type="button" key={m} className="chip" aria-pressed={on} disabled={n === 0} onClick={() => go({ max: on ? '' : m })}>${Number(m).toLocaleString('en-US')}{n != null && <span className="cnt">{n}</span>}</button>; })}</div>}
      </details>
      {/* What is on, outside the panel: each choice off with one tap, or all of them at once. */}
      {offs.length > 0 && <div className="sctl-applied" role="group" aria-label={t('Filters on')}>
        {offs.map((x) => <button type="button" key={x.k} className="chip is-on" aria-label={t('Remove filter: {name}', { name: x.label })} onClick={(e) => drop(e, x.off)}>{x.label} <span aria-hidden="true">✕</span></button>)}
        <button type="button" className="linkbtn xs" onClick={clearAll}>{t('Clear filters')}</button>
      </div>}
    </div>
  );
}
