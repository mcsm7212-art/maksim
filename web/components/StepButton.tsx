'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLang, useT } from './I18n';
import Press from './Press';
import { say, seenAll } from './useAnswer';
import { openJobChat } from '@/app/orders/actions';
import { newKey, otherHere } from '@/lib/drafts';
import { LOST_PRESS } from '@/lib/careful';
import { intoSight } from '@/lib/in-sight';
import { ETA_MINUTES, LATE_MINUTES } from '@/lib/orders';
import { sendStep } from '@/lib/pressed';
import type { PriceAsk } from '@/lib/order-price';
import { usd } from '@/lib/money';
import { OTHER_NOW } from '@/lib/signed-out';
import { PAGE_STOPPED } from '@/lib/stopped';
import { stampWords } from '@/lib/time';

/** Seconds a step waits for "Undo" before anything is sent (the client hears nothing about an undone step). */
const UNDO_S = 6;
type Step = 'on_the_way' | 'in_progress' | 'done';

/** A moment as the client's note shows it ("Mon, Dec 21, 7:45 PM"): the same words as a time in a notification. */
const stamp = (ms: number, lang: string) => stampWords(new Date(ms), lang);

async function post(body: Record<string, unknown>, leaving = false): Promise<{ ok?: boolean; error?: string; /** nobody knows whether it went through */ lost?: boolean; /** the sign-in ran out */ out?: boolean; eta?: string | null; sum?: number }> {
  if (otherHere()) return { error: OTHER_NOW };
  // On a weak line the answer may never come: after 20 seconds the button is given back. (Sent from a page that is out of sight: 20 seconds after
  // it is in sight again. Until then the request is left alone.)
  const stop = new AbortController(); let late: ReturnType<typeof setTimeout> | undefined;
  const count = () => { if (!leaving || document.visibilityState === 'visible') late ??= setTimeout(() => stop.abort(), 20000); };
  count(); document.addEventListener('visibilitychange', count);
  try {
    const r = await fetch('/api/job-step', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true, signal: stop.signal });
    const j = await r.json().catch(() => null); if (!j) return { error: LOST_PRESS, lost: true }; // (it broke off on its way: nobody knows what it said)
    return r.ok && !j.error ? { ok: true, eta: typeof j.eta === 'string' ? j.eta : null, sum: typeof j.sum === 'number' ? j.sum : undefined } : { error: j.error || 'Could not save. Check the connection and try again.', lost: r.status >= 500, out: r.status === 401, eta: typeof j.eta === 'string' ? j.eta : null };
  } finally { clearTimeout(late); document.removeEventListener('visibilitychange', count); }
}
/** Why a press got no answer: without a connection nothing has left the phone; else it may have gone. A second press is safe: the
 *  same step changes nothing, a second late note within 10 minutes is refused, and the sum has its own key. */
const noAnswer = (on: boolean) => (on ? LOST_PRESS : 'No connection: nothing was sent. Try again when you have signal.');

/**
 * The job's next step as one big button. "On my way" first asks when the pro arrives and shows the exact note the client
 * gets; then every step waits a few seconds with "Undo" before it is sent, announced in a live region. If the pro leaves
 * the page during the wait, the step goes out at once as the page closes (keepalive); the browser may still lose it, as one that is on its
 * way when the page is left, so each is written down first, and the next page sends what got no answer (lib/pressed.ts).
 */
/** `priceAsk`: something about the price is open, so the step first says so once (lib/order-price stepAsk, already in the
 *  reader's language): before "Start work" the pro sends a quote, or the sum agreed in person (it goes to the client as a
 *  quote, so both have it in writing), or starts without one; before "Job done" the pro hears that a quote has no answer. */
/** `seenPro`: the technician the page showed (the office's page): a step from a page that is out of date (the office gave
 *  the visit to someone else meanwhile) changes nothing. */
export default function StepButton({ id, to, label, me, seenPro, start: visit, small, priceAsk, office }: { id: string; to: Step; label: string; me: string; seenPro?: string | null;
  /** the time of the visit on the page: every step is for that one, not for a time set meanwhile */ start?: string | null;
  priceAsk?: PriceAsk | null;
  /** a second choice beside the big one ("I am already there: start work") */
  small?: boolean;
  /** the office marks the step for its technician: the words are about them */ office?: boolean }) {
  const t = useT(); const lang = useLang(); const router = useRouter();
  const [phase, setPhase] = useState<'idle' | 'pick' | 'price' | 'wait' | 'send' | 'sent'>('idle');
  const [mins, setMins] = useState<number>(30); const [left, setLeft] = useState(UNDO_S); const [err, setErr] = useState('');
  const fail = useCallback((e: string) => { seenAll(); setErr(e); }, []); // (one error at a time: the line about an earlier press goes)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null); const gone = useRef(false);
  // the sum agreed in person: sent once (its own key), then the step starts
  const [told, setTold] = useState(''); // the arrival time of the first press, when this one came after a lost answer
  const [sum, setSum] = useState(priceAsk?.sum ?? ''); const [sumBusy, setSumBusy] = useState(false); const [sumSent, setSumSent] = useState(0); const sumKey = useRef({ of: '', key: '' });
  const sumsSent = useRef<string[]>([]); const sumIn = useRef<HTMLInputElement>(null);
  const body = useCallback(() => ({ id, to, eta: to === 'on_the_way' ? mins : null, ...(seenPro ? { seen_pro: seenPro } : {}), ...(visit ? { seen_start: visit } : {}) }), [id, to, mins, seenPro, visit]);
  // What was pressed, as the page showed the visit then: this goes out, also when the page was drawn anew during the wait (the office has
  // given the visit to somebody else, the client has moved it: the step was not for them, and the site refuses it).
  const what = useRef<ReturnType<typeof body> | null>(null);

  const alive = useRef(true); // the button is on the page
  const send = useCallback(async (leaving = false) => {
    if (gone.current) return; gone.current = true;
    if (timer.current) clearInterval(timer.current);
    setPhase('send'); const on = navigator.onLine, b = what.current ?? body();
    const r = await sendStep(b, post, () => alive.current, leaving);
    if (!alive.current) { if (r?.ok) router.refresh(); return; }
    if (!r || r.error) { gone.current = false; fail(r?.error ?? noAnswer(on)); setPhase('idle'); return; }
    const at = to === 'on_the_way' && r.eta ? new Date(r.eta).getTime() : 0; if (at && Math.abs(at - Date.now() - mins * 60e3) > 3 * 60e3) setTold(stamp(at, lang));
    setPhase('sent'); seenAll(); router.refresh();
  }, [body, router, to, mins, lang, fail]);

  const start = () => {
    setErr(''); setLeft(UNDO_S); setPhase('wait'); gone.current = false; what.current = body();
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => setLeft((s) => s - 1), 1000);
  };
  useEffect(() => { if (phase === 'wait' && left <= 0) void send(); }, [phase, left, send]);
  const undo = () => { if (timer.current) clearInterval(timer.current); setPhase(to === 'on_the_way' ? 'pick' : 'idle'); };
  // Leaving during the wait sends the step now instead of losing it: closing the page, the phone locked or another
  // app opened (the timer would stop there), or a link inside the site (the button goes away without a pagehide).
  useEffect(() => {
    if (phase !== 'wait') return;
    const flush = () => { void send(true); };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hidden);
    hidden(); // the phone may already have gone out of sight while the sum was on its way
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hidden); };
  }, [phase, send]);
  const sendSum = async (e: React.FormEvent) => {
    e.preventDefault(); if (sumBusy) return; setSumBusy(true); setErr('');
    if (sumKey.current.of !== sum) { sumKey.current = { of: sum, key: newKey() }; sumsSent.current.push(sumKey.current.key); }
    const on = navigator.onLine, step = body();
    const explain = (message: string) => { if (alive.current) fail(message); else say(message); };
    try {
      const r = await post({ ...step, kind: 'sum', sum, key: sumKey.current.key, mine: sumsSent.current });
      // Refused: another press is a new send, even for the same sum.
      if (r.error || !r.sum) {
        if (!r.lost) sumKey.current = { of: '', key: '' };
        explain(r.error ?? 'Could not send. Please try again.');
      } else if (!alive.current) {
        // The pro already chose both actions and left during the first one. Keep the original visit and send once, as when leaving during Undo.
        void sendStep(step, post, () => false, true).then((result) => { if (result?.ok) router.refresh(); });
      } else { setSumSent(r.sum); start(); }
    } catch { explain(noAnswer(on)); }
    if (alive.current) setSumBusy(false);
  };
  // refused, or no answer: the sum is there to correct or to send again (the locked card let go of the focus)
  useEffect(() => { if (!sumBusy && err) sumIn.current?.focus(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [sumBusy]);
  // the price was agreed while the question about it stood here: there is nothing to ask any more, the button is back
  useEffect(() => { if (phase === 'price' && !priceAsk) setPhase('idle'); }, [phase, priceAsk]);
  const phaseRef = useRef(phase); useEffect(() => { phaseRef.current = phase; });
  // What was pressed goes away with every step: the focus is on what stands there now (not on "Undo" itself: a key that is held down would press it), and Escape is "Go back".
  const top = useRef<HTMLDivElement>(null), was = useRef(phase);
  useEffect(() => {
    if (was.current === phase) return; was.current = phase; const at = (q: string) => top.current?.querySelector<HTMLElement>(q);
    if (phase === 'pick' || phase === 'price') { at('.eta-pick > b, .eta-pick > fieldset > b')?.focus({ preventScroll: true }); intoSight(at('.eta-pick'), .87); }
    else if (phase === 'wait') at('.step-live')?.focus({ preventScroll: true });
    else if (phase === 'idle' && [document.body, at('[role=status]')].includes(document.activeElement as HTMLElement)) at(':scope > button')?.focus({ preventScroll: true });
  }, [phase]);
  const esc = (e: React.KeyboardEvent) => { if (e.key === 'Escape' && !sumBusy) setPhase('idle'); };
  useEffect(() => { alive.current = true; return () => {
    alive.current = false; if (timer.current) clearInterval(timer.current);
    if (phaseRef.current === 'wait' && !gone.current && what.current) { gone.current = true; void sendStep(what.current, post, () => false, true).then((r) => { if (r?.ok) router.refresh(); }); }
  }; }, [router]);

  const note = t('{a} is on the way: arriving in about {b} min, around {c}.', { a: me, b: mins, c: stamp(Date.now() + mins * 60e3, lang) });
  const waitText = to === 'on_the_way' ? t(office ? 'Sending the note to the client in {n} s…' : 'Telling the client you are on the way in {n} s…', { n: Math.max(0, left) })
    : to === 'in_progress' ? t('Marking the work started in {n} s…', { n: Math.max(0, left) })
    : t('Marking the job done in {n} s…', { n: Math.max(0, left) });
  return (
    <div ref={top} className="stepbtn">
      {phase === 'idle' && <button type="button" className={small ? 'btn ghost sm' : 'btn big-step'} onClick={() => (to === 'on_the_way' ? setPhase('pick') : priceAsk && !sumSent ? setPhase('price') : start())}>{label}</button>}
      {/* (while the sum is on its way nothing else on the card can be pressed: "start without a price" would leave the sum behind) */}
      {phase === 'price' && priceAsk && <div className="card eta-pick" role="group" aria-label={priceAsk.head} onKeyDown={esc}><fieldset className="bare" disabled={sumBusy}>
        <b tabIndex={-1}>{priceAsk.head}</b>
        <span className="sm">{priceAsk.text}</span>
        {priceAsk.sum !== undefined && <form className="agreed-sum" onSubmit={sendSum}>
          <label className="sm" htmlFor={`sum-${id}`}>{t('Agreed in person? Write the sum: it goes to the client as a quote, and one tap confirms it.')}</label>
          <span className="chips"><span className="sum-in"><i aria-hidden>$</i><input ref={sumIn} className="inp" id={`sum-${id}`} inputMode="decimal" autoComplete="off" maxLength={12} required value={sum} onChange={(e) => setSum(e.target.value)} /></span>
            <button className="btn" aria-busy={sumBusy || undefined}>{t(sumBusy ? 'Sending…' : 'Send the sum and start work')}</button></span></form>}
        <div className="chips">
          <Press action={openJobChat} nav><input type="hidden" name="id" value={id} /><button className={priceAsk.sum === undefined ? 'btn' : 'btn ghost sm'}>{priceAsk.go}</button></Press>
          <button type="button" className="btn ghost sm" onClick={start}>{priceAsk.on}</button>
          <button type="button" className="btn ghost sm" onClick={() => setPhase('idle')}>{t('Go back')}</button></div>
      </fieldset></div>}
      {phase === 'pick' && <div className="card eta-pick" role="group" aria-label={t(office ? 'When does the technician arrive?' : 'When do you arrive?')} onKeyDown={esc}>
        <b tabIndex={-1}>{t(office ? 'When does the technician arrive?' : 'When do you arrive?')}</b>
        <div className="chips">{ETA_MINUTES.map((m) => <button key={m} type="button" className={`chip${m === mins ? ' on' : ''}`} aria-pressed={m === mins} onClick={() => setMins(m)}>{t('{n} min', { n: m })}</button>)}</div>
        <span className="mu sm">{t('The client gets this note at once, on the site and by email if their emails are on:')}</span>
        <q className="eta-note">{note}</q>
        <div className="chips"><button type="button" className="btn" onClick={start}>{t(office ? 'Send the note' : 'Send: on my way')}</button>
          <button type="button" className="btn ghost sm" onClick={() => setPhase('idle')}>{t('Go back')}</button></div>
      </div>}
      <div role="status" aria-live="polite" tabIndex={-1} className={phase === 'wait' || phase === 'send' || phase === 'sent' ? 'step-live' : 'sr-only'}>
        {sumSent > 0 && phase !== 'idle' && phase !== 'pick' && phase !== 'price' && <span>✓ {t('{sum} went to the client to confirm.', { sum: usd(sumSent) })} </span>}
        {phase === 'wait' && <><span>{waitText}</span> <button type="button" className="btn sm" onClick={undo}>{t('Undo')}</button></>}
        {phase === 'send' && t('Sending…')}
        {phase === 'sent' && told && `✓ ${t('The client has your first note already. The arrival time in it: {c}.', { c: told })}`}
        {phase === 'sent' && !told && `✓ ${t(to === 'on_the_way' ? (office ? 'Sent: the client got the note.' : 'Sent: the client knows you are on the way.') : to === 'in_progress' ? 'Work started.' : 'Job marked done.')}`}
      </div>
      {err && <span className="err xs" role="alert">{t(err)}{err === PAGE_STOPPED && <> <Link className="tap" href="/account/profile">{t('My profile')} →</Link></>}</span>}
    </div>
  );
}

/** "Running late": the pro picks how late, sees the new arrival time and the exact note, then sends it to the client. */
export function LateButton({ id, base, start, pro, me, label }: { id: string; base: string | null; me: string;
  /** the visit's time and technician on the page: a note about a visit that has changed meanwhile does not go out */ start: string | null; pro: string | null;
  /** the office says whose visit runs late */ label?: string }) {
  const t = useT(); const lang = useLang(); const router = useRouter();
  const [open, setOpen] = useState(false); const [mins, setMins] = useState<number>(15);
  // (as the big button above: the focus goes to the question, and back)
  const top = useRef<HTMLDivElement>(null), was = useRef(false);
  useEffect(() => {
    if (was.current === open) return; was.current = open; const at = (q: string) => top.current?.querySelector<HTMLElement>(q);
    if (open) { at('.eta-pick > b')?.focus({ preventScroll: true }); intoSight(at('.eta-pick'), .87); } else if (document.activeElement === document.body) at(':scope > button')?.focus({ preventScroll: true });
  }, [open]);
  const [state, setState] = useState<'idle' | 'send' | 'sent'>('idle'); const [err, setErr] = useState(''); const fail = (e: string) => { seenAll(); setErr(e); setState('idle'); };
  // (nothing can be pressed while the note is on its way; refused, or no answer: the focus is on the button that sends it again)
  useEffect(() => { if (state === 'idle' && err && document.activeElement === document.body) top.current?.querySelector<HTMLElement>('.eta-pick .btn')?.focus({ preventScroll: true }); }, [state, err]);
  // the arrival time that went out: kept, as the page then reloads with it as the new base (Codex Part 7 review 1)
  const [sentEta, setSentEta] = useState('');
  // the arrival time the client has: of the page, or, when the site said that there is another one meanwhile, that one until the page follows
  const [moved, setMoved] = useState<{ of: string | null; to: string } | null>(null); const stands = moved && moved.of === base ? moved.to : base;
  const from = Math.max(stands ? new Date(stands).getTime() : Date.now(), Date.now());
  const eta = stamp(from + mins * 60e3, lang);
  const send = async () => {
    setState('send'); setErr('');
    const shown = eta, on = navigator.onLine;
    try {
      const r = await post({ id, kind: 'late', minutes: mins, seen_start: start, seen_pro: pro, seen_eta: stands });
      if (r.error && r.eta) { setMoved({ of: base, to: r.eta }); fail(t('Not sent: the client has another arrival time now, {c}. The note above counts from it. Send it if it is still right.', { c: stamp(new Date(r.eta).getTime(), lang) })); router.refresh(); return; }
      if (r.error) { fail(r.error); return; }
      setSentEta(r.eta ? stamp(new Date(r.eta).getTime(), lang) : shown);
      setState('sent'); setOpen(false); seenAll(); router.refresh();
    } catch { fail(noAnswer(on)); }
  };
  return (
    <div ref={top} className="latebtn">
      {!open && <button type="button" className="btn ghost sm" onClick={() => { setOpen(true); setState('idle'); }}>⏱ {label ?? t('Running late')}</button>}
      {open && <div className="card eta-pick" role="group" aria-label={t('How late?')} onKeyDown={(e) => { if (e.key === 'Escape' && state !== 'send') setOpen(false); }}>
        <b tabIndex={-1}>{t('How late?')}</b>
        <div className="chips">{LATE_MINUTES.map((m) => <button key={m} type="button" className={`chip${m === mins ? ' on' : ''}`} aria-pressed={m === mins} disabled={state === 'send'} onClick={() => setMins(m)}>{t('{n} min', { n: m })}</button>)}</div>
        <span className="mu sm">{t('The client gets this note at once, on the site and by email if their emails are on:')}</span>
        <q className="eta-note">{t('{a} is running about {b} min late: new arrival around {c}.', { a: me, b: mins, c: eta })}</q>
        <div className="chips"><button type="button" className="btn sm" disabled={state === 'send'} onClick={send}>{t('Send the new time')}</button>
          <button type="button" className="btn ghost sm" disabled={state === 'send'} onClick={() => setOpen(false)}>{t('Go back')}</button></div>
      </div>}
      <span role="status" aria-live="polite" className={state === 'sent' ? 'okmsg xs' : 'sr-only'}>{state === 'sent' ? `✓ ${t('Sent. New arrival around {c}.', { c: sentEta })}` : ''}</span>
      {err && <span className="err xs" role="alert">{t(err)}</span>}
    </div>
  );
}
