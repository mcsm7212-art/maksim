'use client';
import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n';
import { emptyJob, ownLicense, ownNeedsLicense, ownProblem } from '@/app/join/own-jobs';
import { badText, ENGLISH_ONLY, notEnglish } from '@/lib/clean-words';
import { parseMoney } from '@/lib/money';
import { unsent } from '@/lib/drafts';

type Row = { name: string; price: string; cat: string };
/** A job in the editor: its category by a fixed key (cid; -1: none), so renaming a category never moves another's jobs. */
type Item = { name: string; price: string; cid: number };
type Cat = { id: number; name: string };
/** The draft: rows with their category's name and place (ci), and the category names in order. */
type Saved = { rows: (Row & { ci?: number })[]; cats: string[] };
const MAX = 60;
// Rows (a draft, or the saved list) into the editor: each job gets its category by place (ci; -1: none) or, in an older
// draft without places, by name.
const load = (r: (Partial<Row> & { ci?: number })[], names: string[]) => ({
  cats: names.map((name, id) => ({ id, name: String(name ?? '') })),
  items: r.map((x) => ({ name: String(x.name ?? ''), price: String(x.price ?? ''),
    cid: typeof x.ci === 'number' ? (Number.isInteger(x.ci) && x.ci >= 0 && x.ci < names.length ? x.ci : -1) : names.indexOf(x.cat ?? '') })),
});
// The list as the form sends it (like customOf on the server): names trimmed, a category only in groups, empty rows
// left out. Prices are compared in cents, as the database keeps them: a saved $200.50 changed to $201 is a change.
const inCents = (v: string) => { const n = parseMoney(v); return Number.isNaN(n) ? v : n > 0 ? Math.round(n * 100) : null; };
const listOf = (r: Row[], grouped?: boolean) => JSON.stringify(r.filter((x) => !emptyJob(x))
  .map((x) => [x.name.trim(), inCents(x.price), grouped ? x.cat.trim() : '']));

/**
 * A pro's own jobs that are not in the catalog (name + price). Kept in their own draft (data-own-draft: the form's
 * draft leaves these fields alone); $1,000 or more, or a permit, needs a license. A job that cannot be saved as it is says
 * why (data-bad: the form's button waits and says it too).
 * `grouped` (a pro with their own trade, which has no catalog): jobs are grouped in the pro's own categories.
 */
export default function CustomServices({ initial, licensed, draftKey, grouped, waiting, noLicense, saved }: {
  initial: { name: string; price: number | null; category?: string | null }[]; licensed: boolean; draftKey: string; grouped?: boolean;
  /** Why a job that needs a license is saved and still hidden from clients, in words: under each such job. */
  waiting?: string;
  /** A handyman: the form has no field for a license number, so none is asked for. */
  noLicense?: boolean;
  /** The form's answer after a save went through (a new object each time). */
  saved?: object;
}) {
  const t = useT();
  const initialRows: Row[] = initial.map((r) => ({ name: r.name, price: r.price != null ? String(r.price) : '', cat: r.category ?? '' }));
  const [start] = useState(() => load(initialRows, [...new Set(initialRows.map((r) => r.cat).filter(Boolean))]));
  const [items, setItems] = useState<Item[]>(start.items);
  const [cats, setCats] = useState<Cat[]>(start.cats);
  const catsRef = useRef(cats); catsRef.current = cats;
  useEffect(() => {
    try {
      const d = JSON.parse(unsent.getItem(draftKey) ?? 'null') as Saved | Row[] | null;
      const v = Array.isArray(d) ? load(d, catsRef.current.map((c) => c.name)) : d && Array.isArray(d.rows) ? load(d.rows, Array.isArray(d.cats) ? d.cats : []) : null;
      if (v) { setItems(v.items); setCats(v.cats); }
    } catch { /* none */ }
  }, [draftKey]);
  const nameOf = (cid: number, c: Cat[] = cats) => c.find((x) => x.id === cid)?.name ?? '';
  const save = (r: Item[], c: Cat[]) => {
    setItems(r); setCats(c);
    const d: Saved = { rows: r.map((x) => ({ name: x.name, price: x.price, cat: nameOf(x.cid, c), ci: c.findIndex((y) => y.id === x.cid) })), cats: c.map((y) => y.name) };
    try { unsent.setItem(draftKey, JSON.stringify(d)); } catch { /* storage off */ }
  };
  const set = (r: Item[]) => save(r, cats);
  // The rows as the form sends them (each job with its category's name).
  const rows: Row[] = items.map((x) => ({ name: x.name, price: x.price, cat: nameOf(x.cid) }));
  // A row or a category added or removed changes no field the form listens to: once it is on screen, tell the form, so
  // its warnings (text not in English, a job that needs a license) and the Save button look at the rows again.
  const box = useRef<HTMLDivElement>(null); const told = useRef(false);
  useEffect(() => { if (told.current) { told.current = false; box.current?.dispatchEvent(new Event('input', { bubbles: true })); } }, [items, cats]);
  const tell = () => { told.current = true; };
  // The list this page last knew as saved: the page's own list, then what a save sent once it went through. Only a list
  // changed here is sent as changed (custom_edit), so a page left open in another tab never puts its older list back
  // over one saved since.
  const now = listOf(rows, grouped);
  const [known, setKnown] = useState(() => listOf(initialRows, grouped));
  const nowRef = useRef(now); nowRef.current = now;
  const sent = useRef<string | null>(null);
  useEffect(() => {
    const f = box.current?.closest('form'); if (!f) return;
    const on = () => { sent.current = nowRef.current; };
    f.addEventListener('submit', on); return () => f.removeEventListener('submit', on);
  }, []);
  useEffect(() => { if (saved && sent.current != null) { setKnown(sent.current); sent.current = null; } }, [saved]);
  const edited = <input type="hidden" name="custom_edit" value={now !== known ? '1' : ''} data-list={now} />; // (`data-list`: components/FormDraft tells by it whether a save went through that far)

  const row = (r: Row, i: number) => {
    const needs = ownNeedsLicense(r), lic = !licensed && needs;
    const bad = [ownProblem(rows, i), lic ? ownLicense(r.name, noLicense) : null].filter((x): x is string => Boolean(x));
    const edit = (v: Partial<Item>) => set(items.map((x, j) => (j === i ? { ...x, ...v } : x)));
    return (
      <div key={i} className={`sv-row cs-row${lic ? ' lic' : ''}`} data-bad={bad.join('\n') || undefined}>
        <input className="inp" name="custom_name" value={r.name} maxLength={80} placeholder={t(grouped ? 'Job name, e.g. Shingle repair' : 'e.g. Water softener service')} onChange={(e) => edit({ name: e.target.value })} aria-label={t('Service name')} aria-invalid={bad.length > 0 || undefined} />
        <input className="inp" name="custom_price" inputMode="decimal" autoComplete="off" maxLength={10} value={r.price} placeholder="$" onChange={(e) => edit({ price: e.target.value })} aria-label={t('price')} />
        <input type="hidden" name="custom_cat" value={grouped ? r.cat : ''} />
        <button type="button" className="clear-btn cs-del" onClick={() => { tell(); set(items.filter((_, j) => j !== i)); }} title={t('Remove')} aria-label={t('Remove')}>✕</button>
        {(badText(r.name) || notEnglish(r.name)) && <small className="lic-msg">⚠ {t(badText(r.name) ? 'Please remove rude or offensive words. Clients see this text.' : ENGLISH_ONLY)}</small>}
        {bad.map((e) => <small key={e} className="lic-msg">⚠ {t(e)}</small>)}
        {waiting && needs && <small className="wait-msg" style={{ gridColumn: '1 / -1' }}>{waiting}</small>}
      </div>);
  };
  const addJob = (cid: number) => { if (items.length < MAX) { tell(); set([...items, { name: '', price: '', cid }]); } };

  if (!grouped) return (
    <div className="custom-svcs" id="own-services" style={{ scrollMarginTop: 150 }} data-own-draft="" ref={box}>
      {edited}
      <h3 className="cs-h">{t('Your own services')}</h3>
      <span className="mu sm">{t('Jobs that are not in the list. Clients see them on your page and ask for an estimate.')}</span>
      {rows.map(row)}
      {rows.length < MAX && <button type="button" className="add-own" onClick={() => addJob(-1)}><i aria-hidden>+</i><b>{t('Add your own service')}</b></button>}
    </div>
  );

  // Own trade: categories, each with its jobs. A job belongs to its category by a fixed key, so renaming a category
  // moves only its own jobs, also when the name passes through another category's name while typing. Two categories
  // with the same name (as saved: without spaces around) are one: their jobs are shown (and sent) under the first; the
  // other is only a heading until it is renamed (its jobs go with it) or removed (its jobs stay with the first).
  const has = (cid: number) => cats.some((c) => c.id === cid);
  const loose = items.map((x, i) => [x, i] as const).filter(([x]) => !has(x.cid));
  const key = (k: number) => cats[k].name.trim();
  const first = (k: number) => cats.findIndex((c) => c.name.trim() === key(k)) === k;
  const under = (k: number) => new Set(cats.filter((c) => c.name.trim() === key(k)).map((c) => c.id));
  const rename = (k: number, v: string) => save(items, cats.map((c, j) => (j === k ? { ...c, name: v } : c)));
  const dropCat = (k: number) => {
    tell();
    const ids = under(k), rest = cats.filter((_, j) => j !== k);
    if (first(k)) save(items.filter((x) => !ids.has(x.cid)), rest);
    else { const to = cats[cats.findIndex((c) => c.name.trim() === key(k))].id; save(items.map((x) => (x.cid === cats[k].id ? { ...x, cid: to } : x)), rest); }
  };
  const nextId = () => Math.max(-1, ...cats.map((c) => c.id), ...items.map((x) => x.cid)) + 1;
  return (
    <div className="custom-svcs" id="own-services" style={{ scrollMarginTop: 150 }} data-own-draft="" ref={box}>
      {edited}
      <h3 className="cs-h">{t('Your jobs and prices')}</h3>
      <span className="mu sm">{t('Your trade has no ready list, so make your own: add categories (e.g. Repairs, Installation) and the jobs in each, with your prices.')}</span>
      {cats.map(({ id, name: c }, k) => (
        <div key={id} className="cs-cat">
          <div className="cs-cat-h">
            <input className="inp" value={c} maxLength={60} placeholder={t('Category name, e.g. Repairs')} onChange={(e) => rename(k, e.target.value)} aria-label={t('Category name')} />
            {(badText(c) || notEnglish(c)) && <small className="lic-msg cs-cat-msg">⚠ {t(badText(c) ? 'Please remove rude or offensive words. Clients see this text.' : ENGLISH_ONLY)}</small>}
            {!first(k) && <small className="lic-msg cs-cat-msg">⚠ {t('A category above has this name: its jobs are shown there. Rename this one or remove it.')}</small>}
            <button type="button" className="clear-btn cs-del" onClick={() => dropCat(k)} title={t('Remove the category and its jobs')} aria-label={t('Remove the category and its jobs')}>✕</button>
          </div>
          {first(k) && (() => { const ids = under(k); return rows.map((r, i) => (ids.has(items[i].cid) ? row(r, i) : null)); })()}
          {first(k) && items.length < MAX && <button type="button" className="add-own" onClick={() => addJob(id)} disabled={!c.trim()} title={c.trim() ? undefined : t('Name the category first')}><i aria-hidden>+</i><b>{t('Add a job')}</b></button>}
        </div>
      ))}
      {loose.length > 0 && <div className="cs-cat">{loose.map(([, i]) => row(rows[i], i))}</div>}
      <button type="button" className="add-own" onClick={() => { tell(); save(items, [...cats, { id: nextId(), name: '' }]); }}><i aria-hidden>+</i><b>{t('Add a category')}</b></button>
    </div>
  );
}
