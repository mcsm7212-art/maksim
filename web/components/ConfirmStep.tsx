'use client';
import { useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useT } from '@/components/I18n';

function Yes({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button className="btn sm" disabled={pending} aria-busy={pending || undefined}>{label}</button>;
}

/** A button that asks once before it acts, in the page (no browser dialog): the question, what happens, "Yes" and "Go back".
 *  Texts come translated (the question names the invoice); `fields` are the form's hidden inputs. */
export default function ConfirmStep({ action, fields, label, who, ask, note, words, yes, className = 'btn ghost' }: {
  action: (f: FormData) => void | Promise<void>; fields: Record<string, string>; label: string; ask: string; note?: string; yes: string; className?: string;
  /** a line of one's own to go along (the field "words"): its label */
  words?: string;
  /** whom it is about, for a screen reader: in a list of people the same word stands beside every name */
  who?: string;
}) {
  const t = useT(); const [open, setOpen] = useState(false); const q = useRef<HTMLElement>(null); const opener = useRef<HTMLButtonElement>(null); const was = useRef(false);
  useEffect(() => { if (open) q.current?.focus(); else if (was.current) opener.current?.focus(); was.current = open; }, [open]);
  if (!open) return <button ref={opener} type="button" className={className} aria-label={who ? `${label}: ${who}` : undefined} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form action={action} className="confirmstep card" role="group" aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <b ref={q} tabIndex={-1}>{ask}</b>
      {note && <span className="mu sm">{note}</span>}
      {words && <label className="f">{words}<input className="inp" name="words" maxLength={300} /></label>}
      <div className="chips"><Yes label={yes} /><button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>{t('Go back')}</button></div>
    </form>
  );
}
