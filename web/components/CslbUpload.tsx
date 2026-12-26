'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { SIGNED_OUT } from '@/lib/signed-out';
import { dateLabel } from '@/lib/time';
import { useLang, useT } from './I18n';
import { readXlsxRows } from '@/lib/xlsx-rows';

type Row = { license_no: string; name: string; name2: string; city: string; status: string; status2: string; classes: string[]; expires: string | null; updated: string | null; import_id?: number };

/** Splits CSV text into rows of fields (quotes and commas inside quotes handled). Keeps the unfinished tail. `open`: the text ended, and its
 *  last line has no line end. */
function parseChunk(text: string, final: boolean): { rows: string[][]; rest: string; open?: boolean } {
  const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false; let start = 0; let i = 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = ''; start = i + 1;
    } else f += c;
  }
  if (final) { const open = Boolean(f || row.length); if (open) { row.push(f); rows.push(row); } return { rows, rest: '', open }; }
  return { rows, rest: text.slice(start) };
}
/** What went wrong in words for the person (`unsure`: nobody knows whether the last step was done, so nothing is said about the list). Any
 *  other error comes from reading the file: it is not the list or is broken. */
class Say extends Error { constructor(words: string, readonly unsure = false) { super(words); } }
/** A date of the list as 2027-10-31; '': the cell is empty; null: it cannot be read (no such day, or written in another way). */
const day = (v: string): string | null => {
  const s = v.trim(); if (!s) return '';
  const real = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null; };
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/); if (us) return real(Number(us[3]), Number(us[1]), Number(us[2]));
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?!\d)/); if (iso) return real(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // Excel keeps dates as day numbers counted from 1899-12-30
  if (/^\d{4,5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10);
  return null;
};
/** So many lines with a date that cannot be read are left out (what the site knew about these licenses stays); with more of them the
 *  file itself is wrong. */
const BAD_DATES = 50;
const many = (n: unknown) => Number(n ?? 0).toLocaleString('en-US');
const classes = (v: string) => [...new Set(v.toUpperCase().split(/[|,;/\s]+/).map((x) => x.replace(/[^A-Z0-9]/g, '')).filter(Boolean))];

/**
 * Admin: upload the CSLB master list (CSV from the CSLB Data Portal). The file is read in the browser piece by piece,
 * only the needed columns are kept and sent to the database in batches. Every line carries the number of its upload (cslb_start, 0112):
 * the end of a whole upload (cslb_finish) takes out what the file does not have and checks every pro's number again. One that broke off
 * takes nothing out: the same file is simply uploaded once more. How many licenses would leave the list is always asked about first: a download
 * that broke off would take real ones out, and nobody sees that by the file itself. The lines that arrived by then are true lines of the official list, so they stay, and
 * the page says so; a line that was cut in the middle never leaves the browser.
 */
export default function CslbUpload() {
  const t = useT(); const lang = useLang(); const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  /** Licenses of the site's list are not in the file: how many it has, how many would leave and their part of the list, and what "Yes" does. */
  const [ask, setAsk] = useState<{ n: string; k: string; p: string; yes: () => Promise<void> } | null>(null);
  const arrived = t('The licenses that arrived are updated, and nothing was taken out of the list.');
  /** `began`: lines of the file have left the browser. */
  const failed = (e: unknown, began = true) => { setErr([e instanceof Say ? e.message : t('This file could not be read. Download the list again on the CSLB Data Portal and upload it here.'), e instanceof Say && e.unsure ? '' : began ? arrived : t('Nothing was changed in the list.')].filter(Boolean).join(' ')); setMsg(null); };

  async function run(file?: File) {
    if (!file) return; setErr(null); setAsk(null); setBusy(true); setMsg(t('Reading the file…'));
    const sb = supabaseBrowser();
    let head: string[] | null = null; let idx: Record<string, number> = {}; let sent = 0; let dataDate: string | null = null; let dated = false; const kept: string[] = [];
    const soon = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); // (a list from the future: a wrong date too)
    let batch: Row[] = []; const jobs: Promise<void>[] = []; let over = false, began = false;
    // The newest line waits until the next one has come: in a download that broke off the last line is a half one. (`open`: it has no line
    // end; `even`: every line before it has all its columns. A file that leaves out the empty ones at the end says nothing by a short line
    // that has ended.)
    const csv = !/\.xlsx?$/i.test(file.name); let cols = 0, open = false; const tail: { line: string[] | null; even: boolean } = { line: null, even: true };
    // (a line is refused by the rules of the table when a newer upload was started, or when the sign-in has ended)
    const stopped = async (e?: { code?: string; message?: string } | null) => new Say(t(e?.code !== '42501' && !/another upload|not allowed/.test(e?.message ?? '') ? 'The upload stopped. Check your connection and upload the same file again: nothing is counted twice.'
      : (await sb.auth.getUser()).data.user ? 'Another upload of the list was started after this one, maybe in another window, so this one was stopped. Wait until it ends. If nobody is uploading, upload the file once more.' : SIGNED_OUT));
    let number: Promise<number> | null = null;
    /** The number of this upload: asked for when the first lines go, so a wrong file starts none. */
    const start = () => (number ??= (async () => { const { data, error } = await sb.rpc('cslb_start'); if (error || !data) throw await stopped(error); return Number(data); })());
    const flush = async () => {
      if (!batch.length) return; const b = batch; batch = []; const imp = await start();
      if (over) return; began = true; // (the file was refused while these lines waited for the number: they do not leave any more)
      const { error } = await sb.from('cslb_licenses').upsert(b.map((x) => ({ ...x, import_id: imp })), { onConflict: 'license_no' });
      if (error) throw await stopped(error);
      sent += b.length; if (!over) setMsg(t('Uploaded {n} licenses…', { n: sent.toLocaleString('en-US') })); // (not beside an error that is said already)
    };
    /** Sends the lines read so far. A file whose expiration dates are all empty is stopped before the first line leaves the browser. */
    const send = () => {
      if (batch.length && !dated) throw new Say(t('This file has no expiration dates, so it does not show which licenses are active. Download the list again on the CSLB Data Portal and upload it here.'));
      const j = flush(); j.catch(() => {}); jobs.push(j); // (an error is said below, where the jobs are awaited)
    };
    const noLicense = (r: string[]) => /\p{L}/u.test(r[idx.no] ?? ''); // (words under the list, "240000 rows")
    const add = (r: string[]) => {
      if (noLicense(r)) return; const no = (r[idx.no] ?? '').replace(/\.0+$/, '').replace(/\D/g, '').replace(/^0+(?=\d)/, ''); if (!no) return;
      const g = (k: string, n = 120) => (idx[k] >= 0 ? (r[idx[k]] ?? '').trim().slice(0, n) : '');
      const upd = day(g('upd', 24)), exp = day(g('exp', 24)), odd = upd === null || upd > soon ? g('upd', 24) : exp === null ? g('exp', 24) : '';
      if (odd) { kept.push(no); if (kept.length > BAD_DATES) throw new Say(t('More than {n} lines of this file have a date that cannot be read, for example “{x}”, so the upload was stopped. Download the list again on the CSLB Data Portal and upload it here.', { n: BAD_DATES, x: odd })); return; }
      if (upd && (!dataDate || upd > dataDate)) dataDate = upd; if (exp) dated = true;
      batch.push({ license_no: no, name: g('name'), name2: g('name2'), city: g('city', 60), status: g('st', 40), status2: g('st2', 120), classes: classes(g('cls', 200)), expires: exp || null, updated: upd || null });
    };
    const take = async (rows: string[][]) => {
      for (const r of rows) {
        if (!head) {
          head = r.map((x) => x.trim()); cols = head.length;
          const need = { no: 'LicenseNo', upd: 'LastUpdate', name: 'BusinessName', name2: 'BUS-NAME-2', city: 'City', st: 'PrimaryStatus', st2: 'SecondaryStatus', cls: 'Classifications(s)', exp: 'ExpirationDate' };
          for (const [k, v] of Object.entries(need)) idx[k] = head.findIndex((h) => h.toLowerCase() === v.toLowerCase());
          // (without the two dates a license that ended would count as active)
          const lost = (['no', 'st', 'cls', 'upd', 'exp'] as const).filter((k) => idx[k] < 0).map((k) => need[k]);
          if (lost.length) throw new Say(t('This is not the CSLB master list. Missing columns: {list}. Download the CSV “License Master” file.', { list: lost.join(', ') }));
          continue;
        }
        if (r.length < 2 && !r[0]?.trim()) continue; // (an empty line)
        if (tail.line) { if (tail.line.length < cols) tail.even = false; add(tail.line); }
        tail.line = r;
        if (batch.length >= 1000) { send(); if (jobs.length >= 3) await jobs.shift(); }
      }
    };
    /** The end of the whole file: the licenses that are not in it leave the list, and every pro's number is compared again. `sure`: the
     *  number of licenses the person has agreed to take out (the lines of the file are all there by then: only this step comes again). */
    const finish = async (sure: number | null) => {
      setMsg(t('Checking every pro again…'));
      const { data: end, error } = await sb.rpc('cslb_finish', { imp: await start(), sent, dated: dataDate, kept: kept.length ? kept : null, sure });
      const out = error?.message.match(/^list asks: (\d+) leave, (\d+) come$/), less = error?.message.match(/^list: (\d+) of (\d+)$/);
      if (out) { const k = Number(out[1]), n = Number(out[2]); setMsg(null); setAsk({ n: many(n), k: many(k), p: Math.max(0.1, Math.round((1000 * k) / (n + k)) / 10).toLocaleString('en-US'), yes: () => finish(k) }); return; }
      if (less) throw new Say(t('Licenses in this file: {n}; in the last whole list: {m}. So it was not taken as the new list. Download the whole list on the CSLB Data Portal and upload it here.', { n: many(less[1]), m: many(less[2]) }));
      if (error?.message.includes('lines were lost')) throw new Say(t('Some lines of the file did not arrive, so the new list is not complete. Upload the same file once more.'));
      if (error?.code === '42501' || /another upload|not allowed/.test(error?.message ?? '')) throw await stopped(error);
      // (no code: the answer was lost on the way, and the step may have been done all the same)
      if (error && !error.code) throw new Say(t('The list is uploaded, but the last step gave no answer: maybe the numbers of the pros are not compared with it yet. Check your connection and upload the same file once more.'), true);
      if (error) throw new Say(t('The list is uploaded, but the numbers of the pros were not compared with it. Upload the same file once more.'));
      setMsg([t('Done: {n} licenses uploaded (list of {d}). {k} pros checked again.', { n: many(end?.rows), d: dataDate ? dateLabel(`${dataDate}T12:00:00Z`, lang) : '—', k: many(end?.pros) }),
        end?.gone > 0 && t('Licenses that are not in the list any more: {n}.', { n: many(end.gone) }),
        kept.length > 0 && t('Lines left out because their date cannot be read: {n}. For these licenses the old record stays.', { n: kept.length })].filter(Boolean).join(' '));
      router.refresh(); // the lists above: a license that is not active in the new list stands there now
    };
    try {
      if (/\.xls$/i.test(file.name)) throw new Say(t('Please upload the .xlsx or .csv version of the list.'));
      if (/\.xlsx$/i.test(file.name)) {
        await readXlsxRows(new Uint8Array(await file.arrayBuffer()), take);
      } else {
      const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
      for (;;) {
        const { value, done } = await reader.read();
        const { rows, rest: r, open: half } = parseChunk(rest + (value ?? ''), done); rest = r; open = Boolean(half);
        await take(rows); if (done) break;
      }
      }
      if (csv && tail.line && tail.line.length < cols && (tail.even || open) && !noLicense(tail.line)) throw new Say(t('This file is not whole: its last line is cut off. Download the list again on the CSLB Data Portal and upload it here.'));
      if (tail.line) add(tail.line);
      send(); await Promise.all(jobs);
      if (!sent) throw new Say(t('No licenses were found in the file.'));
      await finish(null);
    } catch (e) { over = true; failed(e, began); }
    await Promise.allSettled(jobs); // (a batch still under way does not run into the next file)
    setBusy(false);
  }
  const whole = async () => { const yes = ask!.yes; setAsk(null); setBusy(true); try { await yes(); } catch (e) { failed(e); } setBusy(false); };

  return (
    <div className="card formcard" style={{ gap: 8 }}>
      <span className="sm">{t('Download the CSLB master list (CSV) on the CSLB Data Portal and upload it here once a week or month. Every license number pros type is then compared with it automatically.')}</span>
      <label className="drop">
         <input type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} onChange={(e) => { run(e.target.files?.[0]); e.target.value = ''; }} />
        <span><b>{busy ? t('Uploading… keep this page open') : t('Upload the CSLB list (CSV or Excel)')}</b><br /><span className="mu xs">{t('About 45 MB, takes a few minutes')}</span></span>
      </label>
      <a className="xs" href="https://www.cslb.ca.gov/onlineservices/dataportal/ContractorList" target="_blank" rel="noreferrer">{t('Open the CSLB Data Portal')} ↗</a>
      {msg && <span className="okmsg xs" role="status">{msg}</span>}
      {err && <span className="err xs" role="alert">{err}</span>}
      {ask && <div className="confirmstep card" role="group" aria-label={t('Is this file whole?')}>
        <span role="alert"><b>{t('Is this file whole?')}</b><br /><span className="mu sm">{t('Licenses in this file: {n}. Licenses of the list on the site that are not in it: {k} ({p}% of the list). If you press “Yes, it is whole”, they leave the list. Some licenses end every month, so a small part is normal. If the number looks too big, the download may have broken off: press “No” and download the list again.', { n: ask.n, k: ask.k, p: ask.p })}</span></span>
        <div className="chips"><button type="button" className="btn sm" onClick={whole}>{t('Yes, it is whole')}</button>
          <button type="button" className="btn ghost sm" onClick={() => { setAsk(null); setMsg(`${arrived} ${t('Download the whole list on the CSLB Data Portal and upload it here.')}`); }}>{t('No')}</button></div>
      </div>}
    </div>
  );
}
