'use client';
import { createContext, startTransition, useContext, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from './I18n';
import { keepPress, pressDone, pressOn, pressSaid, sendLeft } from '@/lib/pressed';

const WAIT_S = 6;
const Ctx = createContext<() => void>(() => {});

/**
 * A delete with a few seconds to change one's mind: the row hides at once and "Undo" brings it back; only then is the
 * delete sent. Leaving the page meanwhile sends it right away. `run` is a server action bound to the item; `leave` is an
 * address that does the same for a page that is closing: the browser cuts off an action that starts then, and several
 * wait for one another, while a beacon outlives the page. It is written down too: the next page sends it once more (lib/pressed.ts).
 */
export default function DeleteLater({ run, leave, done, children }: { run: () => Promise<{ error?: string; /** it is not there any more */ gone?: boolean } | void>; leave?: string; done: string; children: React.ReactNode }) {
  const t = useT(); const router = useRouter(); const id = useId();
  const box = useRef<HTMLDivElement>(null); const undoBtn = useRef<HTMLButtonElement>(null); const back = useRef(false);
  const [phase, setPhase] = useState<'shown' | 'wait' | 'send' | 'gone'>('shown');
  const [left, setLeft] = useState(WAIT_S); const [err, setErr] = useState('');
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const send = async () => {
    if (phaseRef.current !== 'wait') return;
    phaseRef.current = 'send'; setPhase('send');
    // (written down: a page that is left while the answer is on its way leaves the rest to the next one)
    const kept = leave ? keepPress({ photo: leave }, true) : '';
    const a = await run().catch(() => ({ error: 'Could not delete the photo. Try again.' })), r = a && 'gone' in a && a.gone ? undefined : a; // (gone already, deleted in another tab: that is what was wanted)
    if (!r?.error) pressDone(kept); else if (box.current) pressSaid(kept, () => Boolean(box.current)); else pressOn(kept);
    if (r && r.error) { setErr(r.error); setPhase('shown'); return; }
    setPhase('gone'); router.refresh();
  };
  useEffect(() => {
    if (phase !== 'wait') return;
    if (left <= 0) { void send(); return; }
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, left]);
  // leaving the page (or the app going to the background) during the wait sends the delete at once
  useEffect(() => {
    let sent = false;
    const now = () => {
      if (phaseRef.current !== 'wait') return;
      const kept = leave && keepPress({ photo: leave });
      if (!leave || (!navigator.sendBeacon?.(leave) && !kept)) { void send(); return; }
      sent = true; phaseRef.current = 'send'; setPhase('send');
    };
    // Back on the page after a beacon: what did not get through goes out now, and the list is read again.
    const again = () => { if (sent) { sent = false; void sendLeft().then(() => startTransition(() => { router.refresh(); setPhase('shown'); })); } };
    const seen = () => { if (document.visibilityState === 'hidden') now(); else again(); };
    window.addEventListener('pagehide', now); window.addEventListener('pageshow', again); document.addEventListener('visibilitychange', seen);
    return () => { window.removeEventListener('pagehide', now); window.removeEventListener('pageshow', again); document.removeEventListener('visibilitychange', seen); now(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the keyboard follows: to "Undo" when the row hides, back to the delete button when the row comes back
  useEffect(() => {
    if (phase === 'wait') undoBtn.current?.focus();
    if (phase === 'shown' && back.current) { back.current = false; box.current?.querySelector<HTMLButtonElement>('[data-dl]')?.focus(); }
  }, [phase]);
  if (phase === 'gone') return null;
  const waiting = phase !== 'shown';
  // The row stays on the page, only hidden, while the delete waits: "Undo" brings it back as it was, unsaved edits of
  // its fields included (Codex Part 7 review 1).
  return <Ctx.Provider value={() => { setErr(''); setLeft(WAIT_S); setPhase('wait'); }}>
    {waiting && <div className="undo-bar">
      {/* said once; the seconds counting down are only shown */}
      <span role="status" id={id}>{phase === 'send' ? t('Deleting…') : t(done)}</span>
      {phase === 'wait' && <span className="mu xs" aria-hidden="true">{t('Undo within {n} s.', { n: left })}</span>}
      {phase === 'wait' && <button ref={undoBtn} type="button" className="btn ghost sm" aria-describedby={id} onClick={() => { back.current = true; setPhase('shown'); setLeft(WAIT_S); }}>↶ {t('Undo')}</button>}
    </div>}
    <div ref={box} style={{ display: waiting ? 'none' : 'contents' }}>{children}</div>
    {err && <span className="err xs" role="alert">{t(err)}</span>}
  </Ctx.Provider>;
}

/** The delete button inside a DeleteLater row. */
export function DeleteLaterButton({ label, className, name }: { label: string; className?: string; /** what a screen reader says instead, where many stand side by side */ name?: string }) {
  const start = useContext(Ctx);
  return <button type="button" data-dl className={className ?? 'btn ghost sm'} aria-label={name} onClick={start}>{label}</button>;
}
