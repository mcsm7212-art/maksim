'use client';
import { useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import FormError from '@/components/FormError';
import { useT } from '@/components/I18n';
import { madeNow } from '@/components/InPlace';
import KeepForm, { forgetKept } from '@/components/KeepForm';
import { useAnswer } from '@/components/useAnswer';
import { LOST, LOST_PRESS } from '@/lib/lost';
import { intoSight } from '@/lib/in-sight';
import { sendKeeping } from '@/lib/keep-form';

/** The question as long as its answer is on the way: nothing in it can be changed, and it cannot be closed ("Go back" would look
 *  as if nothing had been done). `on`: told to the form, whose Escape key asks. */
function Asked({ busy, on, children }: { busy: boolean; on: { current: boolean }; children: React.ReactNode }) {
  const { pending } = useFormStatus(); const off = pending || busy;
  useEffect(() => { on.current = off; return () => { on.current = false; }; }, [off, on]);
  return <fieldset className="bare" disabled={off} aria-busy={off || undefined}>{children}</fieldset>;
}

type State = { error?: string; ok?: string } | undefined;
const nothing = async (): Promise<State> => undefined;
/** A button that asks once before it acts, in the page (no browser dialog): the question, what happens, "Yes" and "Go back".
 *  Texts come translated (the question names the invoice); `fields` are the form's hidden inputs. */
export default function ConfirmStep({ action, act, fields, label, who, ask, note, words, must, yes, className = 'btn ghost', box = 'card', nav, help, made, draft, children }: {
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
  /** the look of the question: a card of its own, or the one its place gives it */
  box?: string;
  /** as in components/Press: "Yes" opens another page; what stands beside an answer that needs a next step */
  nav?: boolean; help?: Record<string, React.ReactNode>;
  /** what stands in the place of the question when its work is done (components/InPlace): its id */
  made?: string;
  /** the words stay in this browser under this name until they are sent (components/KeepForm) */
  draft?: string;
  /** more to pick there (why a quote is declined) */
  children?: React.ReactNode;
}) {
  const t = useT(); const [open, setOpen] = useState(false); const q = useRef<HTMLElement>(null); const opener = useRef<HTMLButtonElement>(null); const was = useRef(false); const sending = useRef(false); const all = useRef<HTMLFormElement>(null);
  const [answer, run, pending] = useAnswer<State>(act ?? nothing, undefined, () => { if (draft) forgetKept(draft); if (made) madeNow(made); }, draft);
  // "Go back" ends this question with what was said under it: asked anew, it is a new decision (`over`: the answer that is behind it).
  const [over, setOver] = useState<State>(undefined); const state = answer === over ? undefined : answer; const close = () => { setOver(answer); setOpen(false); };
  // (its end, where the answers are, may stand below the edge or under what stands at the foot of the screen: the menu, the writing box of a chat)
  const show = () => { q.current?.focus(); intoSight(all.current, all.current?.closest('.chat') ? undefined : .87); };
  useEffect(() => { if (open) show(); else if (was.current) opener.current?.focus(); was.current = open; }, [open]);
  // refused: the question stands there with the reason, and the focus is on it again (the locked buttons had let go of it)
  useEffect(() => { if (state?.ok) setOpen(false); else if (state?.error) { show(); if (nav) window.dispatchEvent(new Event('nf-stay')); } }, [state, nav]);
  if (!open) return (<>
    <button ref={opener} type="button" className={className} aria-label={who ? `${label}: ${who}` : undefined} onClick={() => setOpen(true)}>{label}</button>
    {state?.ok && state.ok !== 'ok' && <span className="okmsg sm" role="status">{t(state.ok)}</span>}</>);
  return (
    <form ref={all} action={act ? run : action} onSubmit={act ? (e) => sendKeeping(e, run) : undefined} className={`confirmstep ${box}`} data-nav={nav ? '' : undefined} role="group" aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape' && !sending.current) close(); }}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {state?.error && <input type="hidden" name="again" value="1" />}
      <b ref={q} tabIndex={-1}>{ask}</b>
      <Asked busy={pending} on={sending}>
      {note && <span className="mu sm">{note}</span>}
      {words && <label className="f">{words}{must ? <textarea className="inp" name="words" rows={3} minLength={5} maxLength={500} required /> : <input className="inp" name="words" maxLength={300} />}</label>}
      {children}
      <FormError error={!words && state?.error === LOST ? LOST_PRESS : state?.error} />{state?.error && help?.[state.error]}
      <div className="chips"><button className="btn sm">{yes}</button><button type="button" className="btn ghost sm" onClick={close}>{t('Go back')}</button></div>
      </Asked>
      {draft && <KeepForm id={draft} />}
    </form>
  );
}
