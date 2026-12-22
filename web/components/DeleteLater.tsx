'use client';
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from './I18n';

const WAIT_S = 6;
const Ctx = createContext<() => void>(() => {});

/**
 * A delete with a few seconds to change one's mind: the row hides at once and "Undo" brings it back; only then is the
 * delete sent. Leaving the page meanwhile sends it right away. `run` is a server action bound to the item.
 */
export default function DeleteLater({ run, done, children }: { run: () => Promise<{ error?: string } | void>; done: string; children: React.ReactNode }) {
  const t = useT(); const router = useRouter(); const id = useId();
  const box = useRef<HTMLDivElement>(null); const undoBtn = useRef<HTMLButtonElement>(null); const back = useRef(false);
  const [phase, setPhase] = useState<'shown' | 'wait' | 'send' | 'gone'>('shown');
  const [left, setLeft] = useState(WAIT_S); const [err, setErr] = useState('');
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const send = async () => {
    if (phaseRef.current !== 'wait') return;
    phaseRef.current = 'send'; setPhase('send');
    const r = await run().catch(() => ({ error: 'Could not delete the photo. Try again.' }));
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
    const now = () => { if (phaseRef.current === 'wait') void send(); };
    const hidden = () => { if (document.visibilityState === 'hidden') now(); };
    window.addEventListener('pagehide', now); document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('pagehide', now); document.removeEventListener('visibilitychange', hidden); now(); };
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
export function DeleteLaterButton({ label, className }: { label: string; className?: string }) {
  const start = useContext(Ctx);
  return <button type="button" data-dl className={className ?? 'btn ghost sm'} onClick={start}>{label}</button>;
}
