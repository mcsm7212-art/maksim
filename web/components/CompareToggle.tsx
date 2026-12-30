'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useT } from './I18n';

// Up to 3 pros picked for side-by-side comparison, kept in this browser. One copy for the whole page: every card's
// checkbox reads it, and a change is read from storage once, not once per card.
const KEY = 'nf_cmp';
type Item = { slug: string; name: string };
const EMPTY: Item[] = [];
let mem: Item[] | null = null; // the list in use; also the only copy when the browser keeps no storage
let noStore = false; // storage is off: `mem` is the list and is never thrown away
const parse = (raw: string | null): Item[] => {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    // Anything else saved under the key (null, an object, broken items) counts as no picks, never a crash.
    if (!Array.isArray(v)) return EMPTY;
    const items: Item[] = [];
    for (const x of v) {
      if (!x || typeof x.slug !== 'string' || !/^[a-z0-9-]{2,80}$/.test(x.slug) || typeof x.name !== 'string') continue;
      if (!items.some((it) => it.slug === x.slug)) items.push({ slug: x.slug, name: x.name });
      if (items.length === 3) break;
    }
    return items;
  } catch { return EMPTY; }
};
const read = (): Item[] => { if (mem) return mem; let raw: string | null = null; try { raw = localStorage.getItem(KEY); } catch { noStore = true; } mem = parse(raw); return mem; };
const subs = new Set<() => void>();
const tell = () => { for (const f of subs) f(); };
/** Read storage again; true when the picks changed (the same picks keep the same list, so nothing draws again). */
const fresh = () => {
  if (noStore) return false;
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { noStore = true; return false; } // unreadable now: keep the picks on the page
  const v = parse(raw);
  if (mem && JSON.stringify(mem) === JSON.stringify(v)) return false;
  mem = v; return true;
};
const write = (v: Item[]) => { mem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { noStore = true; /* storage off: the page keeps the list */ } tell(); };
// One listener for the whole page: another tab changed the list, or cleared all storage (no key).
const fromTab = (e: StorageEvent) => { if ((e.key === KEY || e.key === null) && fresh()) tell(); };
const subscribe = (f: () => void) => {
  // The first card on a page reads storage afresh: another tab may have changed it while this one showed no cards.
  if (!subs.size) { fresh(); window.addEventListener('storage', fromTab); }
  subs.add(f);
  return () => { subs.delete(f); if (!subs.size) window.removeEventListener('storage', fromTab); };
};
const useItems = () => useSyncExternalStore(subscribe, read, () => EMPTY);

export default function CompareToggle({ slug, name }: { slug: string; name: string }) {
  const t = useT(); const items = useItems(); const on = items.some((x) => x.slug === slug);
  const full = !on && items.length >= 3;
  // The storage event from another tab may still be on its way. Apply this checkbox's intent to the latest list.
  const change = () => {
    const changed = fresh(), current = read();
    if (on) write(current.filter((x) => x.slug !== slug));
    else if (current.length < 3 && !current.some((x) => x.slug === slug)) write([...current, { slug, name }]);
    else if (changed) tell();
  };
  return (
    <label className={`cmp-t${on ? ' on' : ''}`} title={full ? t('You can compare up to 3 pros') : undefined}>
      <input type="checkbox" checked={on} disabled={full} aria-label={t('Compare {name}', { name })} onChange={change} />
      {t('Compare')}
    </label>
  );
}

/** On the comparison page: those picked who cannot be shown now (`slugs`). Their names are known only here, from the pick. The
 *  page says who is missing and takes them out of the picks, so the bar in the search counts only those it can open. */
export function CompareGone({ slugs }: { slugs: string[] }) {
  // A navigation between comparison links can reuse this component. Keep the names for this list only.
  const key = slugs.join(',');
  return <GoneNotice key={key} missing={key} />;
}
function GoneNotice({ missing }: { missing: string }) {
  const t = useT(); const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    fresh();
    const out = missing.split(','), all = read(), lost = all.filter((x) => out.includes(x.slug));
    if (lost.length) {
      setNames(lost.map((x) => x.name));
      write(all.filter((x) => !out.includes(x.slug)));
    }
  }, [missing]);
  return <p className="note sm" role="status">{names.length ? t('No longer in your comparison: {names}. Not in our lists right now.', { names: names.join(', ') }) : t('A pro from this link is not in our lists right now.')}</p>;
}

/** A pro's name in the bar: the first name; with another pro of the same first name, the first letter of the last name
 *  too; when that is the same as well, the whole name. */
const short = (x: Item, all: Item[]) => {
  const [f, l] = x.name.split(' ');
  const same = all.filter((y) => y.name.split(' ')[0] === f);
  if (same.length < 2 || !l) return f;
  return same.filter((y) => (y.name.split(' ')[1] ?? '')[0] === l[0]).length > 1 ? x.name : `${f} ${l[0]}.`;
};

/** `svc`: the job being searched, so the comparison opens on that job's prices. */
export function CompareBar({ label, svc, loc, houseKey }: { label: string; svc?: string | null; loc?: string; houseKey?: string }) {
  const t = useT(); const items = useItems();
  // The space kept at the end of the page, under the footer of the site, follows the bar's real height (long names or the limit line wrap it),
  // so the fixed bar never covers the last lines; the CSS heights stay as the first guess.
  const [h, setH] = useState<number | null>(null); const ro = useRef<ResizeObserver | null>(null);
  const bar = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect(); ro.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    ro.current = new ResizeObserver(() => { setH(el.offsetHeight); document.documentElement.style.setProperty('--cmp-h', `${el.offsetHeight}px`); }); ro.current.observe(el); // (--cmp-h: for what the Tab key brings to the foot of the screen, app/globals.css)
  }, []);
  if (!items.length) return null;
  return (
    <>{createPortal(<div className={`cmp-space${items.length >= 3 ? ' n3' : ''}`} style={h ? { height: h + 24 } : undefined} aria-hidden />, document.body)}
    <div className="cmp-bar" role="region" aria-label={label} ref={bar}>
      {/* First names; two pros with the same first name also get the first letter of the last name. */}
      <span className="sm cmp-names">{items.map((x) => short(x, items)).join(' · ')}</span>
      {items.length >= 2 ? <a className="btn sm" href={`/compare?p=${items.map((x) => x.slug).join(',')}${svc ? `&svc=${encodeURIComponent(svc)}` : ''}${loc ? `&loc=${encodeURIComponent(loc)}` : ''}${houseKey ? `&h=${encodeURIComponent(houseKey)}` : ''}`}>{t('Compare')} ({items.length}) →</a> : <span className="mu xs">{t('Pick one more pro')}</span>}
      <button type="button" className="linkbtn xs" onClick={() => write([])} aria-label={t('Clear comparison')} title={t('Clear comparison')}>✕</button>
      {/* Said in words, not only in a tooltip: on a phone or with a keyboard the greyed-out boxes explain nothing. */}
      {items.length >= 3 && <span className="mu xs cmp-max" role="status">{t('You can compare up to 3 pros')}</span>}
    </div></>
  );
}
