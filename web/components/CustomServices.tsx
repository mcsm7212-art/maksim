'use client';
import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n';
import { badText, ENGLISH_ONLY, notEnglish } from '@/lib/clean-words';

type Row = { name: string; price: string; cat: string };
type Saved = { rows: Row[]; cats: string[] };
const MAX = 60;
// The list as the form sends it (like customOf on the server): names trimmed, whole-dollar prices, a category only in
// groups, rows without a name left out.
const listOf = (r: Row[], grouped?: boolean) => JSON.stringify(r.map((x) => [x.name.trim(), Number(x.price) > 0 ? Math.round(Number(x.price)) : null, grouped ? x.cat.trim() : ''])
  .filter((x) => String(x[0]).length >= 3));

/**
 * A pro's own jobs that are not in the catalog (name + price). Kept in their own draft (data-own-draft: the form's
 * draft leaves these fields alone); $1,000 or more needs a license.
 * `grouped` (a pro with their own trade, which has no catalog): jobs are grouped in the pro's own categories.
 */
export default function CustomServices({ initial, licensed, draftKey, grouped, waiting, saved }: {
  initial: { name: string; price: number | null; category?: string | null }[]; licensed: boolean; draftKey: string; grouped?: boolean; waiting?: boolean;
  /** The form's answer after a save went through (a new object each time). */
  saved?: object;
}) {
  const t = useT();
  const [rows, setRows] = useState<Row[]>(initial.map((r) => ({ name: r.name, price: r.price != null ? String(r.price) : '', cat: r.category ?? '' })));
  const [cats, setCats] = useState<string[]>(() => [...new Set(initial.map((r) => r.category ?? '').filter(Boolean))]);
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) ?? 'null') as Saved | Row[] | null;
      if (Array.isArray(d)) setRows(d.map((r) => ({ ...r, cat: r.cat ?? '' })));
      else if (d && Array.isArray(d.rows)) { setRows(d.rows); setCats(d.cats ?? []); }
    } catch { /* none */ }
  }, [draftKey]);
  const save = (r: Row[], c: string[]) => { setRows(r); setCats(c); try { localStorage.setItem(draftKey, JSON.stringify({ rows: r, cats: c })); } catch { /* storage off */ } };
  const set = (r: Row[]) => save(r, cats);
  // A row or a category added or removed changes no field the form listens to: once it is on screen, tell the form, so
  // its warnings (text not in English, a job that needs a license) and the Save button look at the rows again.
  const box = useRef<HTMLDivElement>(null); const told = useRef(false);
  useEffect(() => { if (told.current) { told.current = false; box.current?.dispatchEvent(new Event('input', { bubbles: true })); } }, [rows, cats]);
  const tell = () => { told.current = true; };
  // The list this page last knew as saved: the page's own list, then what a save sent once it went through. Only a list
  // changed here is sent as changed (custom_edit), so a page left open in another tab never puts its older list back
  // over one saved since.
  const now = listOf(rows, grouped);
  const [known, setKnown] = useState(() => listOf(initial.map((r) => ({ name: r.name, price: r.price != null ? String(r.price) : '', cat: r.category ?? '' })), grouped));
  const nowRef = useRef(now); nowRef.current = now;
  const sent = useRef<string | null>(null);
  useEffect(() => {
    const f = box.current?.closest('form'); if (!f) return;
    const on = () => { sent.current = nowRef.current; };
    f.addEventListener('submit', on); return () => f.removeEventListener('submit', on);
  }, []);
  useEffect(() => { if (saved && sent.current != null) { setKnown(sent.current); sent.current = null; } }, [saved]);
  const edited = <input type="hidden" name="custom_edit" value={now !== known ? '1' : ''} />;

  const row = (r: Row, i: number) => {
    const big = !licensed && Number(r.price) >= 1000;
    return (
      <div key={i} className={`sv-row cs-row${big ? ' lic' : ''}`}>
        <input className="inp" name="custom_name" value={r.name} maxLength={80} placeholder={t(grouped ? 'Job name, e.g. Shingle repair' : 'e.g. Water softener service')} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label={t('Service name')} />
        <input className="inp" type="number" name="custom_price" min={1} max={999999} value={r.price} placeholder="$" onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} aria-label={t('price')} />
        <input type="hidden" name="custom_cat" value={grouped ? r.cat : ''} />
        <button type="button" className="clear-btn cs-del" onClick={() => { tell(); set(rows.filter((_, j) => j !== i)); }} title={t('Remove')} aria-label={t('Remove')}>✕</button>
        {(badText(r.name) || notEnglish(r.name)) && <small className="lic-msg">⚠ {t(badText(r.name) ? 'Please remove rude or offensive words. Clients see this text.' : ENGLISH_ONLY)}</small>}
        {big && <small className="lic-msg">⚠ {t('$1,000 or more needs a CSLB license. Add your license number above or lower the price.')}</small>}
        {waiting && Number(r.price) >= 1000 && <small className="wait-msg">⏳ {t('Waiting for the admin to approve your license')}</small>}
      </div>);
  };
  const addJob = (cat: string) => { if (rows.length < MAX) { tell(); set([...rows, { name: '', price: '', cat }]); } };

  if (!grouped) return (
    <div className="custom-svcs" data-own-draft="" ref={box}>
      {edited}
      <h4 className="cs-h">{t('Your own services')}</h4>
      <span className="mu sm">{t('Jobs that are not in the list. Clients see them on your page and ask for an estimate.')}</span>
      {rows.map(row)}
      {rows.length < MAX && <button type="button" className="add-own" onClick={() => addJob('')}><i aria-hidden>+</i><b>{t('Add your own service')}</b></button>}
    </div>
  );

  // Own trade: categories, each with its jobs. Renaming a category moves its jobs with it. Two categories with the same
  // name are one: the jobs are shown (and sent) once, under the first; the other is only a heading until it is renamed
  // or removed (removing it keeps the jobs).
  const loose = rows.map((r, i) => [r, i] as const).filter(([r]) => !cats.includes(r.cat));
  const first = (k: number) => cats.indexOf(cats[k]) === k;
  const rename = (k: number, v: string) => { const old = cats[k]; save(first(k) ? rows.map((r) => (r.cat === old ? { ...r, cat: v } : r)) : rows, cats.map((c, j) => (j === k ? v : c))); };
  const dropCat = (k: number) => { const old = cats[k]; tell(); save(first(k) ? rows.filter((r) => r.cat !== old) : rows, cats.filter((_, j) => j !== k)); };
  return (
    <div className="custom-svcs" data-own-draft="" ref={box}>
      {edited}
      <h4 className="cs-h">{t('Your jobs and prices')}</h4>
      <span className="mu sm">{t('Your trade has no ready list, so make your own: add categories (e.g. Repairs, Installation) and the jobs in each, with your prices.')}</span>
      {cats.map((c, k) => (
        <div key={k} className="cs-cat">
          <div className="cs-cat-h">
            <input className="inp" value={c} maxLength={60} placeholder={t('Category name, e.g. Repairs')} onChange={(e) => rename(k, e.target.value)} aria-label={t('Category name')} />
            {(badText(c) || notEnglish(c)) && <small className="lic-msg cs-cat-msg">⚠ {t(badText(c) ? 'Please remove rude or offensive words. Clients see this text.' : ENGLISH_ONLY)}</small>}
            {!first(k) && <small className="lic-msg cs-cat-msg">⚠ {t('A category above has this name: its jobs are shown there. Rename this one or remove it.')}</small>}
            <button type="button" className="clear-btn cs-del" onClick={() => dropCat(k)} title={t('Remove the category and its jobs')} aria-label={t('Remove the category and its jobs')}>✕</button>
          </div>
          {first(k) && rows.map((r, i) => (r.cat === c ? row(r, i) : null))}
          {first(k) && rows.length < MAX && <button type="button" className="add-own" onClick={() => addJob(c)} disabled={!c.trim()} title={c.trim() ? undefined : t('Name the category first')}><i aria-hidden>+</i><b>{t('Add a job')}</b></button>}
        </div>
      ))}
      {loose.length > 0 && <div className="cs-cat">{loose.map(([r, i]) => row(r, i))}</div>}
      <button type="button" className="add-own" onClick={() => { tell(); save(rows, [...cats, '']); }}><i aria-hidden>+</i><b>{t('Add a category')}</b></button>
    </div>
  );
}
