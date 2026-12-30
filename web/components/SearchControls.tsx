'use client';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useT } from './I18n';
import { guideEnabled } from '@/lib/guide-context';
import { GuidePanel } from '@/components/guide/GuidePanel';
import { deadlineLabel, START_LIMITS } from '@/lib/guide-offers';
import { clockText } from '@/lib/time';
import { DAY_FILTERS, FILTER_GROUPS, FILTER_LABEL, KIND_FILTERS, lastingFilters, PRICE_CAPS, SORT_LABEL, SORTS, type Sort } from '@/lib/search-ui';

type Pick = { sort: string; f: string[]; lang: string; max: string; until: string };
const hints = {
  en: {
    title: 'What matters most to you?', start: 'Latest start (Pacific time)', unknown: 'Some calendars could not be checked. Only verified openings are shown with a time limit.',
    welcome: 'Let’s find a good fit. You can switch between reviews, availability, price and distance.',
    best: 'I’ll put strong reviews first, then look at distance. Open a profile to see past work.',
    near: 'I’ll show who’s closest. If you need someone quickly, check their next opening too.',
    location: 'Which city or ZIP should I use? That’s all I need to compare distances.',
    soon: 'I’ll show the earliest openings first. Your pro will confirm the time with you.',
    price: 'I’ll start with the lowest listed price. Check the minimum charge and any visit fee too.',
    none: 'No prices listed yet. You can ask for a quote before you decide.',
    one: 'There’s one result. Open the profile to check the service area and availability.',
    filters: 'No matches with these filters. Try removing one to see more options.',
    empty: 'No matches yet. Let’s check the service and the city, or try describing the problem.',
    uncertain: 'I couldn’t check every calendar. Try again in a few minutes or adjust the time filter.',
  },
  es: {
    title: '¿Qué le importa más?', start: 'Hora límite de inicio (hora del Pacífico)', unknown: 'No se pudieron consultar algunos calendarios. Al limitar la hora, solo se muestran horarios verificados.',
    welcome: 'Le ayudo a elegir. Puede comparar reseñas, horarios, precios o distancia.',
    best: 'Primero tengo en cuenta las reseñas y luego la distancia. En el perfil puede ver trabajos anteriores.',
    near: 'Le mostraré quién está más cerca. Si tiene prisa, revise también el primer horario libre.',
    location: '¿En qué ciudad o código postal necesita ayuda? Con eso puedo comparar distancias.',
    soon: 'Le mostraré los primeros horarios libres. El profesional le confirmará la hora.',
    price: 'Le mostraré primero el precio publicado más bajo. Revise también el mínimo y el costo de la visita.',
    none: 'Aún no hay precios publicados. Puede pedir un presupuesto antes de decidir.',
    one: 'Hay un resultado. Abra el perfil para consultar la zona de servicio y los horarios.',
    filters: 'No hay resultados con estos filtros. Pruebe a quitar uno para ver más opciones.',
    empty: 'No hay resultados por ahora. Revise el servicio y la ciudad o describa el problema.',
    uncertain: 'No pude consultar todos los horarios. Vuelva a intentarlo en unos minutos o ajuste el filtro de hora.',
  },
  ru: {
    title: 'Что для вас важнее?', start: 'Начало не позднее (время Калифорнии)', unknown: 'Часть календарей недоступна. При ограничении времени видны только проверенные свободные окна.',
    welcome: 'Давайте подберём мастера. Можно сравнить отзывы, время, цены или расстояние.',
    best: 'Сначала учту отзывы, затем расстояние. В профиле можно посмотреть примеры работ.',
    near: 'Покажу, кто ближе. Если спешите, посмотрите ещё и ближайшее свободное время.',
    location: 'В каком городе нужна помощь? Чтобы сравнить расстояния, хватит города или ZIP-кода.',
    soon: 'Сначала покажу, кто свободен раньше. Время приезда мастер подтвердит вместе с вами.',
    price: 'Начну с самой низкой указанной цены. Проверьте также минимальную сумму заказа и плату за выезд.',
    none: 'Цены пока не указаны. Перед выбором можно запросить смету.',
    one: 'Есть один результат. В профиле можно проверить район выезда и свободное время.',
    filters: 'С этими фильтрами никого не нашлось. Попробуйте убрать один из них.',
    empty: 'Пока никого не нашлось. Проверьте услугу и город или опишите проблему своими словами.',
    uncertain: 'Не все расписания доступны. Попробуйте через несколько минут или измените фильтр времени.',
  },
};
const isKind = (f: string) => KIND_FILTERS.includes(f);
/** Remembered for the next visit (the page brings back the sort, filters and language, not a day, time or price cap; the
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
const CHOICES = ['sort', 'f', 'lang', 'max', 'until', 'sf', 'today', 'alert', 'again', 'was'];

type Props = {
  /** Only a specific catalog job can have a price comparison and an optional start limit. */
  job?: boolean; empty?: boolean; difference?: string; until?: string; timeCounts?: Record<string, number>; dayDoubt?: boolean;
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
export default function SearchControls({ job, empty, difference, until = '', timeCounts = {}, dayDoubt, sort, filters, langs, lang, max, hasPrice, few = false, restored = false, counts = {}, langCounts = {}, priceCounts = {}, kinds, says = {}, place, loc = '', noPrice = false, rule, online = false }: Props) {
  const t = useT(); const router = useRouter(); const path = usePathname(); const sp = useSearchParams();
  // What the client picked while the page is still answering: a second tap builds on the first one (two quick taps on
  // License and Insurance keep both), and the chips show the choice at once.
  const [mine, setMine] = useState<Pick | null>(null);
  const [inspecting, inspect] = useState<Sort | null>(null);
  const ui = t.lang ?? 'en'; // lang in the search params is the pro's language filter.
  const copy = hints[ui];
  // "Nearest" without a place first asks for the place, then sorts by it.
  const [nearAsked, setNearAsked] = useState(false); const whereRef = useRef<HTMLInputElement>(null);
  // Whatever address the page lands on is the answer to the newest navigation (Next.js drops a navigation that is still
  // on its way when a newer one starts, a tap here or a link elsewhere on the page), so it replaces the client's pick.
  const q = sp.toString();
  useEffect(() => {
    setMine(null); setNearAsked(false); inspect(null);
    // The choice the page shows is remembered (also one set by a link: Clear filters, Show them, the next free time),
    // so the next visit does not bring back what the client just cleared.
    if (sp.get('sf') === '1') remember({ sort, f: filters, lang, max, until });
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  // The search itself, without the choices made here: picking a filter keeps the panel open for the same search.
  const base = new URLSearchParams(q); CHOICES.forEach((k) => base.delete(k)); base.sort();
  const here = `${path}?${base}`;
  const [open, setOpen] = useState(() => openFor === here);
  const sumRef = useRef<HTMLElement>(null);
  const now: Pick = mine ?? { sort, f: filters, lang, max, until };
  // While the page is answering, the numbers on the chips belong to the old choice: leave them off until it answers.
  const cnt = mine ? {} : counts; const lcnt = mine ? {} : langCounts; const pcnt = mine ? {} : priceCounts; const say = mine ? {} : says;
  /** The address of a choice. It starts from what is shown now, also when that came from the remembered choice and not
   *  from the address (navigation review 2: changing one filter dropped the other remembered ones). */
  const address = (next: Pick) => {
    const p = new URLSearchParams(sp.toString());
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set('sort', next.sort === 'best' ? '' : next.sort); set('f', next.f.join(',')); set('lang', next.lang); set('max', next.max); set('until', next.until);
    // "today=1" (from Urgent or the home page) only turns Today on once; from here the filters say it, so Today can go off.
    // The answer to a press of the alert button (alert, again) belongs to the page as it was then.
    for (const k of ['today', 'edit', 'alert', 'again', 'was']) p.delete(k);
    p.set('sf', '1');
    return p;
  };
  const go = (patch: Partial<Pick>) => {
    const next: Pick = { ...now, ...patch };
    if (patch.sort) setNearAsked(false);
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
  const row = (name: 'f' | 'lang' | 'max' | 'until', label: string, chips: ReactNode) => (
    <form key={label} className="sctl-row" role="group" aria-label={name === 'until' ? label : t(label)} action={path} method="get">
      {[...address(now).entries()].filter(([k]) => k !== name).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <span className="mu xs">{name === 'until' ? label : t(label)}</span>{chips}
    </form>);
  // A filter that would leave nobody is greyed out, with its 0: no tap into an empty page.
  const chip = (k: string, text: string, on: boolean, n: number | undefined, name: 'f' | 'lang' | 'max' | 'until', patch: Partial<Pick>) => (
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
  const count = fs.length + (now.lang ? 1 : 0) + (now.max ? 1 : 0) + (now.until ? 1 : 0);
  const guided = guideEnabled;
  // Speak only the chosen step. Hover and focus previews are silent, and names or
  // prices from the offer comparison never enter the English voice script.
  const hintFor = (k: Sort) => k === 'near' && !place ? 'location' : k === 'price' && noPrice ? 'none' : k;
  function currentStep(): keyof typeof hints.en {
    if (nearAsked) return 'location';
    if (few) {
      if (!empty) return 'one';
      if (dayDoubt && (now.until || fs.some(k => DAY_FILTERS.includes(k)))) return 'uncertain';
      return count || kind !== 'all' ? 'filters' : 'empty';
    }
    const selected = SORTS.find(k => k === now.sort) ?? 'best';
    if (selected === 'best' && !mine && !restored && !sp.has('sort') && !sp.has('sf') && !noPrice) return 'welcome';
    return hintFor(selected);
  }
  const step = currentStep();
  const speak = (k: keyof typeof hints.en) => k === 'welcome'
    ? 'What matters most to you? Someone nearby, the earliest visit, a lower price, or the best match?'
    : hints.en[k];
  const preview = !few && inspecting ? hintFor(inspecting) : step;
  const help = copy[preview];
  // Keep the explanation below the buttons so that a longer hint cannot push a button away.
  const explain = (k: Sort) => guided ? {
    onMouseEnter: () => inspect(k), onMouseLeave: () => inspect(null),
    onFocus: () => inspect(k), onBlur: () => inspect(null),
  } : {};
  const onlineChip = () => { const p = address(now); p.set('online', '1'); const href = `${path}?${p}`;
    return <a key="online" className="chip" href={href} onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); router.replace(href, { scroll: false }); }}>● {t('Online now')}</a>; };
  // The choices that are on, each with its own way off (shown outside the panel, so nothing has to be opened first).
  const offs: { k: string; label: string; patch: Partial<Pick> }[] = [
    ...(now.until ? [{ k: 'until', label: deadlineLabel(now.until, ui), patch: { until: '' } }] : []),
    ...fs.map((k) => ({ k, label: t(FILTER_LABEL[k] ?? k), patch: { f: flip(k) } })),
    ...(now.lang ? [{ k: 'lang', label: t(now.lang), patch: { lang: '' } }] : []),
    ...(now.max ? [{ k: 'max', label: `≤ $${Number(now.max).toLocaleString('en-US')}`, patch: { max: '' } }] : []),
  ];
  const clear = to({ f: kindOnly, lang: '', max: '', until: '' });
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
      {restored && <p className="mu xs sctl-restored" role="status">{t('Your sort and filters from last time are on.')} <button type="button" className="linkbtn xs" onClick={() => go({ sort: 'best', f: kindOnly, lang: '', max: '', until: '' })}>{t('Reset')}</button></p>}
      {/* With one line or none there is nothing to put first: only the filters stay. Each of the four orders says what
          stands first in it, so the client sees the answer before the tap. */}
      {!few && <div className="sctl-sort" role="group" aria-label={t('Show first')}>
        {guided && <strong style={{ flex: '1 1 100%', fontSize: '1rem', color: 'var(--ink)' }}>{copy.title}</strong>}
        <div className="sctl-four">{SORTS.map((k) => { const off = k === 'price' && noPrice && now.sort !== 'price';
          return off ? <span key={k} className="chip off" aria-disabled="true" role="link" tabIndex={guided ? 0 : undefined} title={t('Nobody here has set a price yet')} {...explain(k)}><span>{t(SORT_LABEL[k])}</span><small>{t('no prices yet')}</small></span>
            : <a key={k} className="chip" aria-current={now.sort === k ? 'true' : undefined} {...byOrder(k)} {...explain(k)}><span>{t(SORT_LABEL[k])}</span>{say[k] ? <small>{say[k]}</small> : null}</a>; })}</div>
      </div>}
      {guided && <div style={{ flex: '1 1 100%', minWidth: 0 }}>
        <GuidePanel lang={ui} text={difference && !mine ? `${help} ${difference}` : help}
          english={speak(preview)} autoSpeak spokenStep={speak(step)} />
      </div>}
      {job && (now.until || dayDoubt || START_LIMITS.some(h => timeCounts[h])) && <div style={{ flex: '1 1 100%', minWidth: 0 }}>
        {row('until', copy.start, START_LIMITS.map(h => {
          const on = now.until === h;
          return chip(h, clockText(Number(h), 0, ui), on, on || mine ? undefined : timeCounts[h], 'until', { until: on ? '' : h });
        }))}
        {dayDoubt && now.until && <p role="status" className="mu xs">{copy.unknown}</p>}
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
