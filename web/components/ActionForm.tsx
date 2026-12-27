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
export default function ActionForm({ action, children, className, style, okText, keep, onOk, onSent, onAnswer, at, draft, settings, who }: {
  action: (p: State, f: FormData) => Promise<State>; children: React.ReactNode; className?: string; style?: React.CSSProperties; okText?: boolean;
  /** Keep what was typed after saving (settings, notes), instead of clearing the form for the next entry. */
  keep?: boolean;
  /** Runs once after each successful save (e.g. to forget a draft). */
  onOk?: () => void;
  /** Runs when the site has done what the form asked, also when the form is gone from the page by then. */
  onSent?: () => void;
  /** Runs once after each answer: what it was refused for, or undefined when it went through. */
  onAnswer?: (error: string | undefined) => void;
  /** The address with this form unfolded. Sent before the page's script has loaded, it answers there, in sight. */
  at?: string;
  /** What is typed and picked stays in this browser under this name until it is sent (components/KeepForm). */
  draft?: string;
  /** The form changes what is saved: words that come back are said not to be saved yet. */
  settings?: boolean;
  /** Whom it is about, for a screen reader: in a list of cards the same fields stand on every one. */
  who?: string;
}) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useAnswer(action, at, () => { if (draft) forgetKept(draft); onSent?.(); }, settings ? undefined : draft); // (settings pressed twice say the same)
  const [over, setOver] = useState<State>(undefined); // the answer after which something was changed: "Saved." is not true of it any more
  const okRef = useRef(onOk); okRef.current = onOk; const saidRef = useRef(onAnswer); saidRef.current = onAnswer;
  useEffect(() => { if (state?.ok) { if (!keep) ref.current?.reset(); okRef.current?.(); } if (state) saidRef.current?.(state.error); }, [state, keep]);
  useEffect(() => { // (under the bottom bar of a phone nobody reads it; and "Quote sent." of a long form that is emptied stands far above the screen)
    if (state?.error) { intoSight(ref.current?.querySelector(':scope > [role=alert]')); return; }
    if (!state?.ok) return; const t = setTimeout(() => intoSight(ref.current?.querySelector(':scope > [role=status]'), .87), 80); return () => clearTimeout(t);
  }, [state]);
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} onInput={state?.ok ? () => setOver(state) : undefined} data-flush className={className} style={style} aria-busy={pending}>
      <fieldset aria-label={who} disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>{children}</fieldset>
      {draft && <KeepForm id={draft} say={settings} />}
      <FormError error={state?.error} />
      {okText && state?.ok && state.ok !== 'ok' && state !== over && <span className="okmsg xs" role="status">{t(state.ok)}</span>}
    </form>
  );
}
