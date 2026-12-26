'use client';
import { useEffect, useRef, useState } from 'react';
import FormError from './FormError';
import KeepForm, { forgetKept } from './KeepForm';
import { useT } from './I18n';
import { intoSight } from '@/lib/in-sight';
import { sendKeeping } from '@/lib/keep-form';
import { useAnswer } from './useAnswer';

type State = { error?: string; ok?: string } | undefined;
/** Small form around a server action: shows the error or success text and clears itself after success. */
export default function ActionForm({ action, children, className, style, okText, keep, onOk, onAnswer, at, draft }: {
  action: (p: State, f: FormData) => Promise<State>; children: React.ReactNode; className?: string; style?: React.CSSProperties; okText?: boolean;
  /** Keep what was typed after saving (settings, notes), instead of clearing the form for the next entry. */
  keep?: boolean;
  /** Runs once after each successful save (e.g. to forget a draft). */
  onOk?: () => void;
  /** Runs once after each answer: what it was refused for, or undefined when it went through. */
  onAnswer?: (error: string | undefined) => void;
  /** The address with this form unfolded. Sent before the page's script has loaded, it answers there, in sight. */
  at?: string;
  /** What is typed and picked stays in this browser under this name until it is sent (components/KeepForm). */
  draft?: string;
}) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useAnswer(action, at, draft ? () => forgetKept(draft) : undefined);
  const [over, setOver] = useState<State>(undefined); // the answer after which something was changed: "Saved." is not true of it any more
  const okRef = useRef(onOk); okRef.current = onOk; const saidRef = useRef(onAnswer); saidRef.current = onAnswer;
  useEffect(() => { if (state?.ok) { if (!keep) ref.current?.reset(); okRef.current?.(); } if (state) saidRef.current?.(state.error); }, [state, keep]);
  useEffect(() => { if (state?.error) intoSight(ref.current?.querySelector(':scope > [role=alert]')); }, [state]); // (under the bottom bar of a phone nobody reads it)
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} onInput={state?.ok ? () => setOver(state) : undefined} data-flush className={className} style={style} aria-busy={pending}>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>{children}</fieldset>
      {draft && <KeepForm id={draft} />}
      <FormError error={state?.error} />
      {okText && state?.ok && state.ok !== 'ok' && state !== over && <span className="okmsg xs" role="status">{t(state.ok)}</span>}
    </form>
  );
}
