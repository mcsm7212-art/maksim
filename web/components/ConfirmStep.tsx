'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import FormError from '@/components/FormError';
import { useT } from '@/components/I18n';
import { careful } from '@/lib/careful';
import { sendKeeping } from '@/lib/keep-form';

function Yes({ label, busy }: { label: string; busy: boolean }) {
  const { pending } = useFormStatus(); const off = pending || busy;
  return <button className="btn sm" disabled={off} aria-busy={off || undefined}>{label}</button>;
}

type State = { error?: string; ok?: string } | undefined;
/** A button that asks once before it acts, in the page (no browser dialog): the question, what happens, "Yes" and "Go back".
 *  Texts come translated (the question names the invoice); `fields` are the form's hidden inputs. */
export default function ConfirmStep({ action, act, fields, label, who, ask, note, words, must, yes, className = 'btn ghost' }: {
  action?: (f: FormData) => void | Promise<void>;
  /** instead of `action`: one that answers. What went wrong is said here, under the question; what was done (a text other than
   *  "ok"), beside the button that comes back */
  act?: (p: State, f: FormData) => Promise<State>; fields: Record<string, string>; label: string; ask: string; note?: string; yes: string; className?: string;
  /** a line of one's own to go along (the field "words"): its label */
  words?: string;
  /** the words are needed (a reason another person reads): room for a few lines, and the form does not go without them */
  must?: boolean;
  /** whom it is about, for a screen reader: in a list of people the same word stands beside every name */
  who?: string;
}) {
  const t = useT(); const [open, setOpen] = useState(false); const q = useRef<HTMLElement>(null); const opener = useRef<HTMLButtonElement>(null); const was = useRef(false);
  const [state, run, pending] = useActionState<State, FormData>(careful(act ?? (async () => undefined)), undefined);
  useEffect(() => { if (open) q.current?.focus(); else if (was.current) opener.current?.focus(); was.current = open; }, [open]);
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  if (!open) return (<>
    <button ref={opener} type="button" className={className} aria-label={who ? `${label}: ${who}` : undefined} onClick={() => setOpen(true)}>{label}</button>
    {state?.ok && state.ok !== 'ok' && <span className="okmsg sm" role="status">{t(state.ok)}</span>}</>);
  return (
    <form action={act ? run : action} onSubmit={act ? (e) => sendKeeping(e, run) : undefined} className="confirmstep card" role="group" aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <b ref={q} tabIndex={-1}>{ask}</b>
      {note && <span className="mu sm">{note}</span>}
      {words && <label className="f">{words}{must ? <textarea className="inp" name="words" rows={3} minLength={5} maxLength={500} required /> : <input className="inp" name="words" maxLength={300} />}</label>}
      <FormError error={state?.error} />
      <div className="chips"><Yes label={yes} busy={pending} /><button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>{t('Go back')}</button></div>
    </form>
  );
}
