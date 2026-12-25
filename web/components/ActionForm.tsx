'use client';
import { useActionState, useEffect, useRef } from 'react';
import FormError from './FormError';
import { useT } from './I18n';
import { sendKeeping } from '@/lib/keep-form';
import { careful } from '@/lib/careful';

type State = { error?: string; ok?: string } | undefined;
/** Small form around a server action: shows the error or success text and clears itself after success. */
export default function ActionForm({ action, children, className, style, okText, keep, onOk, at }: {
  action: (p: State, f: FormData) => Promise<State>; children: React.ReactNode; className?: string; style?: React.CSSProperties; okText?: boolean;
  /** Keep what was typed after saving (settings, notes), instead of clearing the form for the next entry. */
  keep?: boolean;
  /** Runs once after each successful save (e.g. to forget a draft). */
  onOk?: () => void;
  /** The address with this form unfolded. Sent before the page's script has loaded, it answers there, in sight. */
  at?: string;
}) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(careful(action), undefined, at);
  const okRef = useRef(onOk); okRef.current = onOk;
  useEffect(() => { if (state?.ok) { if (!keep) ref.current?.reset(); okRef.current?.(); } }, [state, keep]);
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} data-flush className={className} style={style} aria-busy={pending}>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>{children}</fieldset>
      <FormError error={state?.error} />
      {okText && state?.ok && state.ok !== 'ok' && <span className="okmsg xs" role="status">{t(state.ok)}</span>}
    </form>
  );
}
