'use client';
import Link from 'next/link';
import { Fragment, useActionState, useEffect, useRef, useState } from 'react';
import FormError from '@/components/FormError';
import PageOf from '@/components/PageOf';
import { useT } from '@/components/I18n';
import { UndoBar, useUndo } from '@/components/Undo';
import { saveInvoice } from '../actions';
import { sendKeeping } from '@/lib/keep-form';
import { unsent } from '@/lib/drafts';
import { DUE_DAYS, INV_KINDS, invoiceSums, KIND_LABEL, licenseWords, lineCents, MAX_LINES, twoDecimals, type BillWords, type InvLine } from '@/lib/invoices';
import { LOST } from '@/lib/lost';
import { parseMoney, parseQty, usd } from '@/lib/money';
import { DEAL_WHY, reviewDeal } from '@/lib/text-rules';
import { careful } from '@/lib/careful';
import { emptyRow, forNew, keepAt, placeOf, rateOf, typedWords, waiting, wordsOver, type Kept, type Made, type Row } from './kept';
import TypedBefore from './TypedBefore';
import { CHANGED } from './words';

export default function InvoiceForm({ uid, booking, id, rev, formKey, made, another, initial, tax, due, notes, payment, agreed, billedOther, written, licensed, rest }: {
  /** whose page this is */ uid: string; booking: string; id?: string; formKey?: string; /** the bills this job has already */ made: Made[]; another?: boolean; initial: InvLine[]; tax: number; due: number; notes: string; payment: string;
  /** The draft's edit number when the form was opened: a save after a change made elsewhere is refused. */
  rev?: number;
  /** The job's agreed price (from its accepted quote) and what other sent invoices of the job already billed (cents). */
  agreed: number | null; billedOther: number;
  /** A draft's agreed price its lines were written for (null: none); undefined for a new invoice. */
  written?: number | null;
  /** Whether a CSLB license covers this job, and what the job's other bills that are not void come to with their tax (cents). */
  licensed: boolean; rest: { cents: number; tax: boolean };
}) {
  const t = useT();
  const keep = `${placeOf(id ?? booking)}${another ? '_more' : ''}`;
  // The words of this form as they stand in the browser. A save takes away only these: another tab may have typed since the press.
  const mine = useRef<string | null>(null);
  /** What was typed for this draft before somebody changed it: it stands beside the form until the pro says what becomes of it. */
  const [older, setOlder] = useState<Kept | null>(null);
  const done = () => { mine.current = wordsOver(keep, mine.current, older); };
  const [state, action, pending] = useActionState(careful(saveInvoice, done), undefined); const [sends, setSends] = useState(false);
  // The draft's edit number and the save key as they were when the form was opened: a refresh of the page (the theme
  // switch, a background update) brings newer ones but keeps the lines typed here, so a save still names the version
  // these lines came from and is refused when a teammate or another tab changed the draft meanwhile.
  const [rev0] = useState(rev); const [key0, setKey0] = useState(formKey);
  const changedHere = id != null && rev0 != null && rev != null && rev !== rev0;
  // The agreed price the pro saw and wrote the lines for goes with the save: the database refuses a send when the job's
  // price is another one now (a quote the client accepted meanwhile), and a saved draft keeps it. A draft opened again
  // starts from the price it was written for; a newer price (the job's now, from a refresh of the page, or from the
  // database's answer to a send) is shown with a warning, and counts only once the pro says the lines were checked: Save
  // draft before that keeps the old price with the draft, so the draft still says so (Codex Part 6 review 9).
  const [seen, setSeen] = useState(written !== undefined ? written : agreed);
  const [latest, setLatest] = useState(agreed);
  // the price still unchecked is the draft's own (it changed before this page was opened, after the draft was saved)
  const [fromDraft, setFromDraft] = useState(written !== undefined && written !== agreed);
  useEffect(() => { setLatest(agreed); }, [agreed]);
  useEffect(() => { if (state && state.agreedNow !== undefined) setLatest(state.agreedNow); }, [state]);
  const agreedMoved = seen !== latest;
  // an empty line (another invoice for the job) starts without a price to type over
  const [rows, setRows] = useState<Row[]>(initial.map((l) => ({ kind: l.kind, description: l.description, qty: l.qty ? String(l.qty) : '', price: Number(l.price) || (id && l.description) ? Number(l.price).toFixed(2) : '' })));
  const [rate, setRate] = useState(String(tax || 0));
  const [note, setNote] = useState(notes); const [pay, setPay] = useState(payment); const [dueIn, setDueIn] = useState(String(due));
  // the form as it was opened: nothing is kept while it still says that
  const typed = JSON.stringify([rows, rate, note, pay, dueIn]); const opened = useRef(typed); const [loaded, setLoaded] = useState(false); const [back, setBack] = useState(false);
  // The words of the presses that got no answer: one of them may have done its work, and then the bill is told by them from one a
  // teammate changed (saveInvoice). `went`: those of the press that is on its way.
  const [was, setWas] = useState<BillWords[]>([]); const went = useRef<BillWords | null>(null);
  useEffect(() => { const w = went.current; went.current = null; if (w && state?.error === LOST) setWas((x) => [...x, w].slice(-6)); }, [state]);
  const put = (d: Kept) => { setRows(d.rows); setRate(d.rate); setNote(d.note); setPay(d.pay); setDueIn(d.due); setSeen(d.seen); setFromDraft(false); };
  useEffect(() => {
    try {
      // What was typed for this draft, here or in the form that made it (the answer to that press was lost, and the pro went on typing).
      // Into a new bill comes what was typed for a new one, or for one of this job's bills that was voided since.
      const bill = made.find((b) => b.id === id), own = bill && waiting(uid, booking, bill), x = id ? own : forNew(uid, booking, made, Boolean(another));
      if (own?.old) { mine.current = unsent.getItem(keep); setOlder(own.kept); }
      else if (x) {
        const d: Kept = { ...x.kept, ...(id ? { key: undefined, rev: rev0 } : { key: x.kept.key ?? key0 }) };
        if (x.at !== keep) keepAt(x.at, 'rest' in x ? x.rest as Kept | undefined : null);
        mine.current = keepAt(keep, d);
        put(d); if (!id) setKey0(d.key); setWas(d.was ?? []); setOlder(d.older ?? null); setBack(true);
      }
    } catch { /* storage off */ }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loaded) return;
    // (what the page opened with is not kept; the words of before stay where they are until the pro has decided)
    if (typed === opened.current) { done(); return; }
    mine.current = keepAt(keep, { uid, rows, rate, note, pay, due: dueIn, seen, ...(id ? { rev: rev0 } : { key: key0 }), ...(was.length ? { was } : {}), ...(older ? { older } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, seen, loaded, was, older]);
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const add = (kind: InvLine['kind'], description = '') => setRows([...rows, { kind, description, qty: '1', price: '' }]);
  // a removed line can be put back for 8 seconds (an empty one is simply gone)
  const undo = useUndo<Row>();
  const blank = (l: Row) => !l.description.trim() && !l.price.trim();
  const drop = (i: number) => {
    const row = rows[i];
    setRows(rows.length > 1 ? rows.filter((_, k) => k !== i) : [{ kind: 'labor', description: '', qty: '1', price: '' }]);
    if (blank(row)) undo.clear(); else undo.keep(row, i);
  };
  const undoBar = undo.gone && <UndoBar text={t('Line removed: {what}', { what: undo.gone.item.description.trim() || t(KIND_LABEL[undo.gone.item.kind]) })} onUndo={() => putBack()} full={rows.length >= MAX_LINES} />;
  const putBack = () => {
    if (rows.length >= MAX_LINES) return;
    const g = undo.take(); if (!g) return;
    setRows((cur) => { const next = cur.length === 1 && blank(cur[0]) ? [] : [...cur]; if (next.length >= MAX_LINES) return cur; next.splice(Math.min(g.at, next.length), 0, g.item); return next; });
  };
  // What each line says is wrong, as the server will say it: nothing is dropped or cut without a word.
  const checks = rows.map((r) => {
    const q = parseQty(r.qty), p = parseMoney(r.price), empty = emptyRow(r);
    return {
      empty, q, p,
      badQty: !empty && (!(q > 0) || q > 1000 || !twoDecimals(q)),
      // a line (quantity times price) as much as one line of a quote (0075), so an accepted quote's lines come over as
      // they are (Codex Part 6 review 11); the line in cents as the database rounds it (Codex Part 6 review 12)
      badPrice: !empty && (Number.isNaN(p) || p > 500000 || (q > 0 && Math.abs(lineCents({ kind: r.kind, qty: q, price: p })) > 50000000)),
      noName: !r.description.trim() && p > 0,
    };
  });
  const rateN = rateOf(rate);
  const badRate = !Number.isFinite(rateN) || rateN < 0 || rateN > 15 || Math.abs(rateN * 1000 - Math.round(rateN * 1000)) > 1e-6;
  const lines = rows.map((r, i) => ({ ...r, q: checks[i].q, p: checks[i].p })).filter((_, i) => !checks[i].empty && !checks[i].badQty && !checks[i].badPrice);
  const sums = invoiceSums(lines.map((l) => ({ kind: l.kind, qty: l.q, price: l.p })), badRate ? 0 : rateN);
  const items = JSON.stringify(rows.map((r, i) => ({ kind: r.kind, description: r.description.trim(), qty: checks[i].q, price: checks[i].p })).filter((_, i) => !checks[i].empty));
  const why = checks.some((c) => c.badQty) ? 'Check the quantities: more than 0, at most 1,000, with up to 2 decimals (like 1.5).'
    : checks.some((c) => c.badPrice) ? 'Check the prices: dollars and cents (like 12.50), at most $500,000 a line.'
    : checks.some((c) => c.noName) ? 'A line has a price but no description. Describe it or remove it.'
    : badRate ? 'Sales tax is a percent from 0 to 15, like 9.375.'
    : checks.every((c) => c.empty) ? 'Add at least one line.' : '';
  // Same check as the database (0078): an invoice cannot offer anything for a review or limit reviews.
  const deal = reviewDeal([note, pay, ...rows.map((r) => r.description)].join('\n'));
  // (an empty second bill warns of nothing: there is no sum yet)
  const over = latest != null && sums.sub > 0 ? billedOther + sums.sub - Math.round(latest * 100) : 0;
  // A bill above the agreed price is sent only with a word why (the database refuses it without one, 0103).
  const sayWhy = over > 0 && !note.trim();
  const jobSum = sums.total + rest.cents; const noLic = !licensed && sums.total > 0 && jobSum >= 100000;
  const noPay = !pay.trim() && sums.total > 0;
  return (
    <form action={action} onSubmit={(e) => { went.current = typedWords({ rows, rate, note, pay, due: dueIn }); setSends((e.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'send'); sendKeeping(e, action); }} className="list">
      <PageOf uid={uid} />
      <input type="hidden" name="booking" value={booking} />
      {id && <input type="hidden" name="id" value={id} />}
      {id && rev0 != null && <input type="hidden" name="rev" value={rev0} />}
      {another && <input type="hidden" name="another" value="1" />}
      {key0 && <input type="hidden" name="key" value={key0} />}
      {was.length > 0 && <input type="hidden" name="was" value={JSON.stringify(was)} />}
      {/* the lines on the page are the ones that went out: nothing is changed, brought back or begun anew until the answer is here */}
      <fieldset className="bare" disabled={pending} aria-busy={pending || undefined}>
      {older && <TypedBefore typed={typedWords(older)} site={typedWords({ rows, rate, note, pay, due: dueIn })} use={() => { put(older); setOlder(older.older ?? null); setBack(true); }} drop={() => setOlder(older.older ?? null)} />}
      {back && <div className="note xs draft-note" role="status">↺ {t('We kept what you typed before. It is not on the site yet: press “Save draft” or “Send to client”.')} <button type="button" className="linkbtn xs" onClick={() => { done(); window.location.reload(); }}>{t('Start over')}</button></div>}
      {/* the agreed price the lines were written for: sending is refused when a quote accepted meanwhile changed it */}
      <input type="hidden" name="agreed" value={seen != null ? seen.toFixed(2) : ''} />
      {changedHere && (
        <div className="note" role="alert">
          ⚠ {t('This draft was changed in another tab or by a teammate after you opened it. Saving here would overwrite their changes, so it is refused: open the draft again to see it as it is now. What you typed here will stand beside it.')}{' '}
          <button type="button" className="btn ghost sm" onClick={() => window.location.reload()}>{t('Open the draft again')}</button>
        </div>
      )}
      <input type="hidden" name="items" value={items} />
      {agreedMoved && <div className="note" role="alert">⚠ {fromDraft
        ? (latest != null && seen != null
          ? t('The agreed price changed to {now} after this draft was saved (it was {was}). Check the lines before sending.', { now: usd(latest), was: usd(seen) })
          : t('The agreed price of the job changed after this draft was saved. Check the lines before sending.'))
        : (latest != null && seen != null
          ? t('The agreed price of the job changed while this page was open: it is {now} now (it was {was}). Check the lines against it before sending.', { now: usd(latest), was: usd(seen) })
          : t('The agreed price of the job changed while this page was open. Check the lines against it before sending.'))}{' '}
        <button type="button" className="btn ghost sm" onClick={() => { setSeen(latest); setFromDraft(false); }}>{t('I checked the lines against the new price')}</button></div>}
      <div className="card formcard">
        <h2 style={{ margin: 0, fontSize: 18 }}>{t('Lines')}</h2>
        {rows.map((l, i) => (
          <Fragment key={i}>
          {/* "Line removed ↶ Undo" stands where the line was */}
          {undo.gone?.at === i && undoBar}
          <div className="lnrow">
            <div className="invline">
              <select className="inp" value={l.kind} onChange={(e) => set(i, { kind: e.target.value as InvLine['kind'] })} aria-label={t('Type')}>
                {INV_KINDS.map((k) => <option key={k} value={k}>{t(KIND_LABEL[k])}</option>)}
              </select>
              <input className="inp" value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder={t('Description')} maxLength={120} aria-label={t('Description')} aria-invalid={checks[i].noName || undefined} lang="en" />
              {/* quantity and price are read whole, never cut: the start of a pasted "$1,250.50   $200" is a sum too (Codex Part 6 review 17) */}
              <input className="inp" inputMode="decimal" autoComplete="off" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} aria-label={t('Qty')} aria-invalid={checks[i].badQty || undefined} />
              <input className="inp" inputMode="decimal" autoComplete="off" value={l.price} onChange={(e) => set(i, { price: e.target.value })} placeholder="$" aria-label={t('Price')} aria-invalid={checks[i].badPrice || undefined} />
              <button type="button" className="btn ghost sm" onClick={() => drop(i)} aria-label={t('Remove line {n}', { n: i + 1 })}>✕</button>
            </div>
            {checks[i].badQty && <span className="err xs" role="alert">{t('Quantity: more than 0, at most 1,000, like 1.5.')}</span>}
            {checks[i].badPrice && <span className="err xs" role="alert">{t('Type the price like 12.50.')}</span>}
            {checks[i].noName && <span className="err xs" role="alert">{t('Describe this line: the client needs to see what the price is for.')}</span>}
          </div>
          </Fragment>
        ))}
        {undo.gone && undo.gone.at >= rows.length && undoBar}
        <div className="chips">
          <button type="button" className="btn ghost sm" disabled={rows.length >= MAX_LINES} onClick={() => add('labor')}>+ {t('Labor')}</button>
          <button type="button" className="btn ghost sm" disabled={rows.length >= MAX_LINES} onClick={() => add('material')}>+ {t('Material')}</button>
          <button type="button" className="btn ghost sm" disabled={rows.length >= MAX_LINES} onClick={() => add('fee')}>+ {t('Fee')}</button>
          <button type="button" className="btn ghost sm" disabled={rows.length >= MAX_LINES} onClick={() => add('discount', 'Trip fee credit')}>+ {t('Discount / credit')}</button>
        </div>
        {rows.length >= MAX_LINES && <span className="mu xs">{t('An invoice can have at most 40 lines.')}</span>}
        <label className="f" style={{ maxWidth: 260 }}>{t('Sales tax on materials, %')}<input className="inp" name="tax_rate" inputMode="decimal" autoComplete="off" value={rate} onChange={(e) => setRate(e.target.value)} aria-invalid={badRate || undefined} aria-describedby="tax-help" /></label>
        {/* The rate depends on the city and district of the job: the state tax office (CDTFA) finds it by address. */}
        <span className="mu xs" id="tax-help" style={{ marginTop: -4 }}>{t('The rate depends on the job address.')} <a href="https://maps.cdtfa.ca.gov/" target="_blank" rel="noreferrer">{t('Find it on the state tax site (CDTFA)')} ↗</a></span>
        <div className="brk">
          <div><span>{t('Subtotal')}</span><b>{usd(sums.sub / 100)}</b></div>
          <div><span>{t('Tax')}</span><b>{usd(sums.tax / 100)}</b></div>
          <div><span><b>{t('Total')}</b></span><b>{usd(sums.total / 100)}</b></div>
        </div>
        {latest != null && (over > 0
          ? <span className="qwarn sm" role="status">⚠ {billedOther > 0
            ? t('Together with the other bills of this job this is {over} above the agreed price of {agreed}. Send a change quote first, or explain the difference in the notes: the client will see it on the bill.', { over: usd(over / 100), agreed: usd(latest) })
            : t('This is {over} above the agreed price of {agreed}. Send a change quote first, or explain the difference in the notes: the client will see it on the bill.', { over: usd(over / 100), agreed: usd(latest) })}</span>
          : <span className="mu sm">{t('Agreed price of the job: {agreed} (before tax).', { agreed: usd(latest) })}{billedOther > 0 && <> {t('Billed already: {billed}.', { billed: usd(billedOther / 100) })}</>}</span>)}
      </div>
      <div className="card formcard">
        <label className="f" style={{ maxWidth: 320 }}>{t('When is it due?')}
          <select className="inp" name="due" value={dueIn} onChange={(e) => setDueIn(e.target.value)}>
            {DUE_DAYS.map((d) => <option key={d} value={d}>{d ? t('{n} days after it is sent', { n: d }) : t('When the client gets it')}</option>)}
          </select>
        </label>
        <label className="f" id="inv-pay">{t('How the client can pay')}<textarea className="inp" name="payment" value={pay} onChange={(e) => setPay(e.target.value)} maxLength={500} placeholder={t('E.g. Zelle to (650) 555-0100, or card link, or check payable to …')} aria-describedby={noPay ? 'pay-help' : undefined} style={{ minHeight: 70 }} lang="en" /></label>
        {noPay && <span className="qwarn xs" id="pay-help" style={{ marginTop: -4 }}>{t('Without this the client does not know how to pay: the bill will tell them to ask you in the chat.')}</span>}
        <label className="f" id="inv-notes">{t('Notes for the client')}<textarea className="inp" name="notes" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder={t('Warranty, what was done, recommendations')} aria-invalid={sayWhy || undefined} aria-describedby={sayWhy ? 'why-help' : undefined} style={{ minHeight: 70 }} lang="en" /></label>
        {sayWhy && <span className="err xs" id="why-help" role="status" style={{ marginTop: -4 }}>{t('Say here why the bill is higher than the agreed price: without it the bill cannot be sent.')}</span>}
      </div>
      </fieldset>
      {/* the refusal named a sum: said again below with the sum as it is now */}
      {state?.error && (state.vars ? !noLic && <div className="err" role="alert">{t(state.error, state.vars)}</div> : <div><FormError error={state.error} className="err" />{state.bill && <> <Link className="sm" href={`/invoice/${state.bill}`}>{t('Open the invoice')} →</Link></>}
        {id && state.error === CHANGED && !changedHere && <div className="chips" style={{ marginTop: 8 }}><button type="button" className="btn ghost sm" onClick={() => window.location.reload()}>{t('Open the draft again')}</button></div>}</div>)}
      {noLic && <div className="err sm" role="status">{t(licenseWords(jobSum, sums.tax > 0 || rest.tax), { sum: usd(jobSum / 100) })}</div>}
      {deal && <div className="err" role="alert">{t(DEAL_WHY[deal])}</div>}
      {why && <span className="err xs" role="status">{t(why)}</span>}
      <div className="chips">
        <button className="btn" name="send" value="1" disabled={pending || Boolean(why) || Boolean(deal) || noLic || sayWhy}>{t(pending && sends ? 'Sending…' : 'Send to client')}</button>
        <button className="btn ghost" disabled={pending || Boolean(why) || Boolean(deal) || noLic}>{t(pending && !sends ? 'Saving…' : 'Save draft')}</button>
      </div>
      <span className="mu xs">{t('A sent invoice cannot be changed: to correct it, void it and send a new one.')}</span>
      <span className="mu xs">{t('NovaFides does not take payments. The client pays you directly; mark the invoice paid when the money arrives.')}</span>
    </form>
  );
}
