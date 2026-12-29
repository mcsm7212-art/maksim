'use client';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useT } from './I18n';
import { DAY_FILTERS, FILTER_GROUPS, FILTER_LABEL, KIND_FILTERS, lastingFilters, PRICE_CAPS, SORT_LABEL, SORTS } from '@/lib/search-ui';

type Pick = { sort: string; f: string[]; lang: string; max: string };
const isKind = (f: string) => KIND_FILTERS.includes(f);
/** Remembered for the next visit (the page brings back the sort, filters and language, not a day or a price cap; the
 *  switch between companies and independent pros belongs to this search only). */
const remember = (x: Pick) => {
  const keep = new URLSearchParams(); const f = lastingFilters(x.f);
  if (x.sort && x.sort !== 'best') keep.set('sort', x.sort);
  if (f.length) keep.set('f', f.join(','));
  if (x.lang) keep.set('lang', x.lang);
  try { document.cookie = `nf_sf=${encodeURIComponent(keep.toString())}; path=/; max-age=31536000; samesite=lax`; } catch { /* cookies off */ }
};

// The search the Filters panel was left open on, in this tab. Back from a profile, the panel opens again for that search,
// so the list sits where the client left it (closed, every card would be higher by the panel's height).
let openFor: string | null = null;
const CHOICES = ['sort', 'f', 'lang', 'max', 'sf', 'today', 'alert', 'again', 'was'];

type Props = {
  sort: string; filters: string[]; langs: string[]; lang: string; max: string; hasPrice: boolean; few?: boolean; restored?: boolean;
  /** How many each filter would leave with the other choices on (no number for a filter that is on). */
  counts?: Record<string, number>; langCounts?: Record<string, number>; priceCounts?: Record<string, number>;
  /** How many lines there are of each kind with the other choices on. */ kinds: { all: number; co: number; solo: number };
  /** What stands first in each of the four orders: "★ 4.9", "3 mi", "Today", "$129". */ says?: Record<string, string>;
  /** The client's place is known; `loc` is what they typed, found or not. */ place: boolean; loc?: string; /** nobody in the list set a price */ noPrice?: boolean;
  /** What the order goes by, in one sentence (none with one line or no line). */ rule?: string;
  /** "Online now" is offered here: with a job chosen the row of chips over the list, where it stands otherwise, is not shown. */ online?: boolean;
};
/** Who is shown, in what order, and the filters. The order and the filters are remembered for next time. */
export default function SearchControls({ sort, filters, langs, lang, max, hasPrice, few = false, restored = false, counts = {}, langCounts = {}, priceCounts = {}, kinds, says = {}, place, loc = '', noPrice = false, rule, online = false }: Props) {
  const t = useT(); const router = useRouter(); const path = usePathname(); const sp = useSearchParams();
  // What the client picked while the page is still answering: a second tap builds on the first one (two quick taps on
  // License and Insurance keep both), and the chips show the choice at once.
  const [mine, setMine] = useState<Pick | null>(null);
  // "Nearest" without a place first asks for the place, then sorts by it.
  const [nearAsked, setNearAsked] = useState(false); const whereRef = useRef<HTMLInputElement>(null);
  // Whatever address the page lands on is the answer to the newest navigation (Next.js drops a navigation that is still
  // on its way when a newer one starts, a tap here or a link elsewhere on the page), so it replaces the client's pick.
  const q = sp.toString();
  useEffect(() => {
    setMine(null); setNearAsked(false);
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
  const cnt = mine ? {} : counts; const lcnt = mine ? {} : langCounts; const pcnt = mine ? {} : priceCounts; const say = mine ? {} : says;
  /** The address of a choice. It starts from what is shown now, also when that came from the remembered choice and not
   *  from the address (navigation review 2: changing one filter dropped the other remembered ones). */
  const address = (next: Pick) => {
    const p = new URLSearchParams(sp.toString());
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set('sort', next.sort === 'best' ? '' : next.sort); set('f', next.f.join(',')); set('lang', next.lang); set('max', next.max);
    // "today=1" (from Urgent or the home page) only turns Today on once; from here the filters say it, so Today can go off.
    // The answer to a press of the alert button (alert, again) belongs to the page as it was then.
    for (const k of ['today', 'edit', 'alert', 'again', 'was']) p.delete(k);
    p.set('sf', '1');
    return p;
  };
  const go = (patch: Partial<Pick>) => {
    const next: Pick = { ...now, ...patch };
    setMine(next); remember(next);
    const to = address(next).toString();
    // Back to the address the page already shows (a filter on and off again before the page answered): the address will
    // not change, so the page's own state is the answer; the call still stops the earlier tap's navigation.
    if (to === q) setMine(null);
    router.replace(`${path}?${to}`, { scroll: false });
  };
  // The switch and the four orders are links: they work before the page's script has loaded, and in a new tab too.
  const to = (patch: Partial<Pick>) => ({ href: `${path}?${address({ ...now, ...patch })}`, onClick: (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); go(patch);
  } });
  // One day at a time: Today, Tomorrow and Weekend replace each other (the page keeps only one).
  const flip = (f: string) => {
    const s = new Set(now.f);
    if (s.has(f)) s.delete(f);
    else { if (DAY_FILTERS.includes(f)) for (const d of DAY_FILTERS) s.delete(d); s.add(f); }
    return [...s];
  };
  // The filters are the buttons of plain forms, a form for each row: a tap before the page's script has loaded sends the
  // choice too (`value` is what that button leaves of `name`, everything else goes along as it is).
  const row = (name: 'f' | 'lang' | 'max', label: string, chips: ReactNode) => (
    <form key={label} className="sctl-row" role="group" aria-label={t(label)} action={path} method="get">
      {[...address(now).entries()].filter(([k]) => k !== name).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <span className="mu xs">{t(label)}</span>{chips}
    </form>);
  // A filter that would leave nobody is greyed out, with its 0: no tap into an empty page.
  const chip = (k: string, text: string, on: boolean, n: number | undefined, name: 'f' | 'lang' | 'max', patch: Partial<Pick>) => (
    <button key={k} name={name} value={name === 'f' ? patch.f!.join(',') : patch[name]} className="chip" aria-pressed={on} disabled={n === 0} onClick={(e) => { e.preventDefault(); go(patch); }}>{text}{n != null && <span className="cnt">{n}</span>}</button>);
  const kind = now.f.find(isKind) ?? 'all'; const kindOnly = now.f.filter(isKind); const fs = now.f.filter((f) => !isKind(f));
  // On a wide screen the place is asked in the search box above; this line shows there only after a tap on "Nearest".
  useEffect(() => { if (nearAsked) whereRef.current?.focus(); }, [nearAsked]);
  const byOrder = (k: string) => { const a = to({ sort: k }); return k !== 'near' || place ? a : { ...a, onClick: (e: MouseEvent<HTMLAnchorElement>) => { e.preventDefault(); setNearAsked(true); whereRef.current?.focus(); } }; };
  // On phones this form is visible even without a tap on Nearest. Its submit button always promises that order.
  const askPlace: Pick = { ...now, sort: 'near' };
  const goPlace = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const v = whereRef.current?.value.trim().slice(0, 40) ?? ''; if (!v) { whereRef.current?.focus(); return; }
    const p = address(askPlace); p.set('loc', v); window.dispatchEvent(new Event('nf-nav')); router.push(`${path}?${p}`);
  };
  const count = fs.length + (now.lang ? 1 : 0) + (now.max ? 1 : 0);
  const onlineChip = () => { const p = address(now); p.set('online', '1'); const href = `${path}?${p}`;
    return <a key="online" className="chip" href={href} onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); router.replace(href, { scroll: false }); }}>● {t('Online now')}</a>; };
  // The choices that are on, each with its own way off (shown outside the panel, so nothing has to be opened first).
  const offs: { k: string; label: string; patch: Partial<Pick> }[] = [
    ...fs.map((k) => ({ k, label: t(FILTER_LABEL[k] ?? k), patch: { f: flip(k) } })),
    ...(now.lang ? [{ k: 'lang', label: t(now.lang), patch: { lang: '' } }] : []),
    ...(now.max ? [{ k: 'max', label: `≤ $${Number(now.max).toLocaleString('en-US')}`, patch: { max: '' } }] : []),
  ];
  const clear = to({ f: kindOnly, lang: '', max: '' });
  // A choice turned off here leaves the row: the focus moves to the one that takes its place, else to "Filters".
  const drop = (e: MouseEvent<HTMLAnchorElement>, off: (e: MouseEvent<HTMLAnchorElement>) => void) => {
    const row = e.currentTarget.parentElement; const chips = () => (row?.isConnected ? [...row.querySelectorAll<HTMLElement>('.chip')] : []);
    const i = chips().indexOf(e.currentTarget);
    off(e); if (!e.defaultPrevented) return; // a new tab
    requestAnimationFrame(() => { const left = chips(); (left[i] ?? left[i - 1] ?? sumRef.current)?.focus(); });
  };
  const clearAll = (e: MouseEvent<HTMLAnchorElement>) => { clear.onClick(e); if (e.defaultPrevented) requestAnimationFrame(() => sumRef.current?.focus()); };
  const KINDS: [string, string, number][] = [['all', 'All', kinds.all], ['co', 'Companies', kinds.co], ['solo', 'Independent pros', kinds.solo]];
  return (
    <div className="sctl">
      {/* No place yet: one line asks for it, because "nearest" and "comes to you" need it. A plain form, so it works
          before the page's script has loaded too. */}
      {!place && <form className={`where1${nearAsked ? ' asked' : ''}`} action={path} method="get" onSubmit={goPlace}>
        {[...address(askPlace).entries()].filter(([k]) => k !== 'loc').map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label htmlFor="where1-loc">📍 {t(nearAsked ? 'Your city or ZIP, to put the nearest first' : 'Where do you need the pro?')}</label>
        {/* Preserve a draft while sorting, but restore the address on Back or when the search location changes. */}
        <span><input key={loc} ref={whereRef} id="where1-loc" className="inp" name="loc" defaultValue={loc} list="nf-cities" placeholder={t('City or ZIP')} autoComplete="postal-code" maxLength={40} enterKeyHint="go" />
          <button className="btn sm">{t('Show the nearest')}</button></span>
      </form>}
      {/* Whom to show: the same people, a company as one line for its whole team. */}
      {(kinds.all > 1 || kind !== 'all') && <div className="seg sctl-kind" role="group" aria-label={t('Whom to show')}>
        {KINDS.map(([k, v, n]) => { const inside = <>{t(v)}{!mine && <span className="cnt">{n}</span>}</>;
          return kind !== k && k !== 'all' && n === 0 ? <span key={k} className="off" aria-disabled="true">{inside}</span>
            : <a key={k} aria-current={kind === k ? 'true' : undefined} {...to({ f: [...fs, ...(k === 'all' ? [] : [k])] })}>{inside}</a>; })}
      </div>}
      {/* Choices kept from the last visit can hide pros without the visitor knowing why: say so, with a reset. */}
      {restored && <p className="mu xs sctl-restored" role="status">{t('Your sort and filters from last time are on.')} <button type="button" className="linkbtn xs" onClick={() => go({ sort: 'best', f: kindOnly, lang: '', max: '' })}>{t('Reset')}</button></p>}
      {/* With one line or none there is nothing to put first: only the filters stay. Each of the four orders says what
          stands first in it, so the client sees the answer before the tap. */}
      {!few && <div className="sctl-sort" role="group" aria-label={t('Show first')}>
        <div className="sctl-four">{SORTS.map((k) => { const off = k === 'price' && noPrice && now.sort !== 'price';
          return off ? <span key={k} className="chip off" aria-disabled="true" title={t('Nobody here has set a price yet')}><span>{t(SORT_LABEL[k])}</span><small>{t('no prices yet')}</small></span>
            : <a key={k} className="chip" aria-current={now.sort === k ? 'true' : undefined} {...byOrder(k)}><span>{t(SORT_LABEL[k])}</span>{say[k] ? <small>{say[k]}</small> : null}</a>; })}</div>
      </div>}
      <div className="sctl-end">
      {rule && <p className="mu xs sctl-why">{rule}</p>}
      {/* At the end of the line that says what the order goes by. Closed until the client opens it (open, it pushed the
          pros below the first phone screen); the line itself says which choices are on. */}
      <details className="sctl-f" open={open} onToggle={(e) => { const o = e.currentTarget.open; openFor = o ? here : null; if (o !== open) setOpen(o); }}>
        <summary ref={sumRef}>{t('Filters')}{count > 0 && <span className="cnt">{count}</span>}</summary>
        {FILTER_GROUPS.map(([g, items]) => row('f', g, <>{online && g === 'When' && onlineChip()}{items.map(([k, v]) => { const on = now.f.includes(k); return chip(k, t(v), on, on ? undefined : cnt[k], 'f', { f: flip(k) }); })}</>))}
        {/* Also with one language only, and always with the chosen one, so it can be turned off again. */}
        {(langs.length > 0 || now.lang) && row('lang', 'Language', (now.lang && !langs.includes(now.lang) ? [...langs, now.lang] : langs).map((l) => { const on = now.lang === l; return chip(l, t(l), on, on ? undefined : lcnt[l], 'lang', { lang: on ? '' : l }); }))}
        {hasPrice && row('max', 'Price up to', PRICE_CAPS.map((m) => { const on = now.max === m; return chip(m, `$${Number(m).toLocaleString('en-US')}`, on, on ? undefined : pcnt[m], 'max', { max: on ? '' : m }); }))}
      </details>
      {/* What is on, outside the panel: each choice off with one tap, or all of them at once. */}
      {offs.length > 0 && <div className="sctl-applied" role="group" aria-label={t('Filters on')}>
        {offs.map((x) => { const a = to(x.patch); return <a key={x.k} className="chip is-on" aria-label={t('Remove filter: {name}', { name: x.label })} href={a.href} onClick={(e) => drop(e, a.onClick)}>{x.label} <span aria-hidden="true">✕</span></a>; })}
        <a className="linkbtn xs" href={clear.href} onClick={clearAll}>{t('Clear filters')}</a>
      </div>}
      </div>
    </div>
  );
}
