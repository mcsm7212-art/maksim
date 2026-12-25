'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { dateLabel } from '@/lib/time';
import { useLang, useT } from './I18n';
import { readXlsxRows } from '@/lib/xlsx-rows';

type Row = { license_no: string; name: string; name2: string; city: string; status: string; status2: string; classes: string[]; expires: string | null; updated: string | null };

/** Splits CSV text into rows of fields (quotes and commas inside quotes handled). Keeps the unfinished tail. */
function parseChunk(text: string, final: boolean): { rows: string[][]; rest: string } {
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
  if (final) { if (f || row.length) { row.push(f); rows.push(row); } return { rows, rest: '' }; }
  return { rows, rest: text.slice(start) };
}
/** What went wrong in words for the person. Any other error comes from reading the file: it is not the list or is broken. */
class Say extends Error {}
const day = (v: string) => {
  const s = v.trim(); const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // Excel keeps dates as day numbers counted from 1899-12-30
  if (/^\d{4,5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10);
  return null;
};
const classes = (v: string) => [...new Set(v.toUpperCase().split(/[|,;/\s]+/).map((x) => x.replace(/[^A-Z0-9]/g, '')).filter(Boolean))];

/**
 * Admin: upload the CSLB master list (CSV from the CSLB Data Portal). The file is read in the browser piece by piece,
 * only the needed columns are kept and sent to the database in batches; then every pro's number is checked again.
 */
export default function CslbUpload() {
  const t = useT(); const lang = useLang(); const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);

  async function run(file?: File) {
    if (!file) return; setErr(null); setBusy(true); setMsg(t('Reading the file…'));
    const sb = supabaseBrowser();
    let head: string[] | null = null; let idx: Record<string, number> = {}; let sent = 0; let dataDate: string | null = null;
    let batch: Row[] = []; const jobs: Promise<void>[] = [];
    const flush = async () => {
      if (!batch.length) return; const b = batch; batch = [];
      const { error } = await sb.from('cslb_licenses').upsert(b, { onConflict: 'license_no' });
      if (error) throw new Say(t('The upload stopped. Check your connection and upload the same file again: nothing is counted twice.'));
      sent += b.length; setMsg(t('Uploaded {n} licenses…', { n: sent.toLocaleString('en-US') }));
    };
    const take = async (rows: string[][]) => {
      for (const r of rows) {
        if (!head) {
          head = r.map((x) => x.trim());
          const need = { no: 'LicenseNo', upd: 'LastUpdate', name: 'BusinessName', name2: 'BUS-NAME-2', city: 'City', st: 'PrimaryStatus', st2: 'SecondaryStatus', cls: 'Classifications(s)', exp: 'ExpirationDate' };
          for (const [k, v] of Object.entries(need)) idx[k] = head.findIndex((h) => h.toLowerCase() === v.toLowerCase());
          if (idx.no < 0 || idx.st < 0 || idx.cls < 0) throw new Say(t('This is not the CSLB master list: the LicenseNo, PrimaryStatus or Classifications column is missing. Download the CSV “License Master” file.'));
          continue;
        }
        const no = (r[idx.no] ?? '').replace(/\.0+$/, '').replace(/\D/g, ''); if (!no) continue;
        const upd = idx.upd >= 0 ? day(r[idx.upd] ?? '') : null; if (upd && (!dataDate || upd > dataDate)) dataDate = upd;
        const g = (k: string, n = 120) => (idx[k] >= 0 ? (r[idx[k]] ?? '').trim().slice(0, n) : '');
        batch.push({ license_no: no.replace(/^0+(?=\d)/, ''), name: g('name'), name2: g('name2'), city: g('city', 60), status: g('st', 40), status2: g('st2', 120), classes: classes(g('cls', 200)), expires: day(g('exp', 12)), updated: upd });
        if (batch.length >= 1000) { jobs.push(flush()); if (jobs.length >= 3) await jobs.shift(); }
      }
    };
    try {
      if (/\.xls$/i.test(file.name)) throw new Say(t('Please upload the .xlsx or .csv version of the list.'));
      if (/\.xlsx$/i.test(file.name)) {
        await readXlsxRows(new Uint8Array(await file.arrayBuffer()), take);
      } else {
      const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
      for (;;) {
        const { value, done } = await reader.read();
        const { rows, rest: r } = parseChunk(rest + (value ?? ''), done); rest = r;
        await take(rows); if (done) break;
      }
      }
      jobs.push(flush()); await Promise.all(jobs);
      if (!sent) throw new Say(t('No licenses were found in the file.'));
      const { error: noted } = await sb.from('cslb_imports').insert({ rows: sent, data_date: dataDate });
      setMsg(t('Checking every pro again…'));
      const { data: k, error } = await sb.rpc('cslb_recheck_all');
      if (noted || error) throw new Say(t('The list is uploaded, but the numbers of the pros were not compared with it. Upload the same file once more.'));
      setMsg(t('Done: {n} licenses uploaded (list of {d}). {k} pros checked again.', { n: sent.toLocaleString('en-US'), d: dataDate ? dateLabel(`${dataDate}T12:00:00Z`, lang) : '—', k: Number(k ?? 0) }));
      router.refresh(); // the lists above: a license that is not active in the new list stands there now
    } catch (e) { setErr(e instanceof Say ? e.message : t('This file could not be read. Download the list again on the CSLB Data Portal and upload it here.')); setMsg(null); }
    setBusy(false);
  }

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
    </div>
  );
}
