'use client';
import { useEffect, useRef, useState } from 'react';
import { sendQuote } from '@/app/orders/actions';
import { LINE_KINDS, type QuoteLine } from '@/lib/orders';
import ActionForm from './ActionForm';
import Disclaimer from './Disclaimer';
import { useLang, useT } from './I18n';
import { CA_PRO_NOTE } from '@/lib/legal-short';

type Opt = { id: string; label: string; name?: string; price?: number | null };
type Extra = { service: string; booking: string; includes: string; notes: string; duration: string; valid_until: string };
const NONE: Extra = { service: '', booking: '', includes: '', notes: '', duration: '', valid_until: '' };
const FRESH: QuoteLine[] = [{ kind: 'labor', label: '', amount: 0 }, { kind: 'material', label: '', amount: 0 }];
type QDraft = { title?: string; lines?: QuoteLine[]; ex?: Partial<Extra>; sending?: { title: string; at: number } };
/** Pro writes a quote right in the chat: lines (labor, materials, trip, urgency, discount), what is included, how long it is valid. */
export default function QuoteForm({ conv, me, recent = [], services, jobs, licensed = true }: { conv: string; me: string; recent?: { title: string; at: string }[]; services: Opt[]; jobs: Opt[]; licensed?: boolean }) {
  const t = useT(); const lang = useLang();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<QuoteLine[]>(FRESH);
  const total = lines.reduce((n, l) => n + (l.kind === 'discount' ? -1 : 1) * (Number(l.amount) || 0), 0);
  const [title, setTitle] = useState('');
  const [ex, setEx] = useState<Extra>(NONE);
  const x = (k: keyof Extra) => ({ value: ex[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEx({ ...ex, [k]: e.target.value }) });
  // A half-written quote is kept in this browser (per chat and per account) and comes back after leaving the chat or a
  // reload, until it is sent (navigation review: unsaved quotes were lost when the pro went to check a price). It is written
  // on every change. While a quote is on its way the draft carries `sending`: if the page was left or reloaded before the
  // answer, the next visit drops the draft when that quote is in the chat.
  const key = `nf_quote_${me}_${conv}`; const loaded = useRef(false);
  const recentNow = useRef(recent); recentNow.current = recent;
  useEffect(() => {
    try {
      let d = JSON.parse(localStorage.getItem(key) || 'null') as QDraft | null;
      if (d?.sending) {
        const s = d.sending;
        const arrived = recentNow.current.some((q) => q.title.trim() === s.title.trim() && Date.parse(q.at) >= s.at - 300000);
        if (arrived) { localStorage.removeItem(key); d = null; } else { delete d.sending; localStorage.setItem(key, JSON.stringify(d)); }
      }
      if (d) { setTitle(d.title ?? ''); if (Array.isArray(d.lines) && d.lines.length) setLines(d.lines.slice(0, 20)); setEx({ ...NONE, ...d.ex }); setOpen(true); }
    } catch { /* no draft */ }
    loaded.current = true;
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    const empty = !title.trim() && lines.every((l) => !l.label.trim() && !l.amount) && Object.values(ex).every((v) => !v);
    try {
      if (!open || empty) localStorage.removeItem(key);
      else { const was = JSON.parse(localStorage.getItem(key) || 'null') as QDraft | null; localStorage.setItem(key, JSON.stringify({ title, lines, ex, ...(was?.sending ? { sending: was.sending } : {}) })); }
    } catch { /* storage full or off */ }
  }, [key, open, title, lines, ex]);
  const forget = () => { try { localStorage.removeItem(key); } catch { /* storage off */ } };
  const sent = () => { forget(); setTitle(''); setLines(FRESH); setEx(NONE); };
  // Sending: mark the draft, and forget it as soon as the server says the quote went out, even if the pro already left the
  // chat (this keeps running; the form's own success step would not run then).
  const send = async (p: Parameters<typeof sendQuote>[0], f: FormData) => {
    try { const d = JSON.parse(localStorage.getItem(key) || 'null') as QDraft | null; if (d) localStorage.setItem(key, JSON.stringify({ ...d, sending: { title: String(f.get('title') ?? ''), at: Date.now() } })); } catch { /* storage off */ }
    const r: Awaited<ReturnType<typeof sendQuote>> = await sendQuote(p, f).catch(() => ({ error: 'Could not send. Please try again.' }));
    if (r?.ok) forget();
    else try { const d = JSON.parse(localStorage.getItem(key) || 'null') as QDraft | null; if (d?.sending) { delete d.sending; localStorage.setItem(key, JSON.stringify(d)); } } catch { /* storage off */ }
    return r;
  };
  // Choosing a service from my price list writes the job name and my price into the quote; both stay editable.
  const fromPrice = (id: string) => { const sv = services.find((x) => x.id === id); if (!sv) return;
    if (!title.trim()) setTitle(sv.name ?? sv.label);
    if (sv.price != null && !lines[0]?.label && !lines[0]?.amount) setLines(lines.map((l, k) => (k === 0 ? { ...l, kind: 'labor', label: sv.name ?? sv.label, amount: sv.price! } : l))); };
  const set = (i: number, patch: Partial<QuoteLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  if (!open) return <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>🧾 {t('Send a quote')}</button>;
  return (
    <ActionForm action={send} className="card formcard quoteform" okText onOk={sent}>
      <input type="hidden" name="conv" value={conv} />
      <b>🧾 {t('Quote')}</b>
      <input className="inp" name="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('What job? e.g. “Replace shower cartridge”')} aria-label={t('Job')} />
      <div className="chips">
        <select className="inp" name="service" value={ex.service} style={{ width: 'auto', maxWidth: '100%' }} aria-label={t('Service')} onChange={(e) => { setEx({ ...ex, service: e.target.value }); fromPrice(e.target.value); }}><option value="">{t('Service (optional)')}</option>{services.map((s) => <option key={s.id} value={s.id}>{s.label}{s.price != null ? ` · $${s.price}` : ''}</option>)}</select>
        {jobs.length > 0 && <select className="inp" name="booking" {...x('booking')} style={{ width: 'auto', maxWidth: '100%' }} aria-label={t('For an existing job')}><option value="">{t('New job')}</option>{jobs.map((j) => <option key={j.id} value={j.id}>{t('Change for')}: {j.label}</option>)}</select>}
      </div>
      {lines.map((l, i) => (
        <div key={i} className="qline">
          <select className="inp" name="kind" value={l.kind} onChange={(e) => set(i, { kind: e.target.value as QuoteLine['kind'] })} aria-label={t('Type')}>{Object.entries(LINE_KINDS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
          <input className="inp" name="label" value={l.label} onChange={(e) => set(i, { label: e.target.value })} maxLength={80} placeholder={t('Description')} aria-label={t('Description')} />
          <input className="inp" name="amount" inputMode="decimal" value={l.amount || ''} onChange={(e) => set(i, { amount: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} placeholder="$" aria-label={t('Amount, $')} />
          <button type="button" className="linkbtn xs" onClick={() => setLines(lines.filter((_, k) => k !== i))} aria-label={t('Remove')}>✕</button>
        </div>))}
      <div className="chips" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <button type="button" className="btn ghost sm" onClick={() => setLines([...lines, { kind: 'other', label: '', amount: 0 }])} disabled={lines.length >= 20}>+ {t('Add line')}</button>
        <b className="num" style={{ fontSize: 26 }}>{t('Total')}: ${total.toFixed(2)}</b>
      </div>
      <textarea className="inp" name="includes" {...x('includes')} maxLength={1000} placeholder={t('What is included (e.g. parts, cleanup, 1-year warranty on labor)')} style={{ minHeight: 56 }} />
      <textarea className="inp" name="notes" {...x('notes')} maxLength={1000} placeholder={t('What may need a separate agreement (e.g. if the valve body is damaged)')} style={{ minHeight: 56 }} />
      <label className="f sm">{t('About how long the job takes')}<input className="inp" name="duration" {...x('duration')} maxLength={60} placeholder={t('e.g. 2-3 hours, 1 day')} /></label>
      <label className="sm mu">{t('Valid until (optional)')} <input className="inp" type="date" name="valid_until" {...x('valid_until')} style={{ width: 'auto', padding: '6px 8px' }} /></label>
      {!licensed && total >= 1000 && <div className="err" role="alert">🔒 {t('Without a CSLB license you can only quote jobs under $1,000 in total (labor and materials). Lower the total or add your license in “Edit profile”.')}</div>}
      {total > 500 && <div className="canote">⚖ {CA_PRO_NOTE[lang] ?? CA_PRO_NOTE.en}</div>}
      <Disclaimer style={{ margin: 0 }} />
      <div className="chips"><button className="btn sm" disabled={!licensed && total >= 1000}>{t('Send quote')}</button><button type="button" className="btn ghost sm" onClick={() => { sent(); setOpen(false); }}>{t('Cancel')}</button></div>
    </ActionForm>
  );
}
