'use client';
import { startTransition, useEffect, useRef, useState } from 'react';
import ConfirmStep from './ConfirmStep';
import FormError from './FormError';
import { madeNow } from './InPlace';
import { say, useAnswer } from './useAnswer';
import { careful, LOST, LOST_PRESS } from '@/lib/careful';
import { intoSight } from '@/lib/in-sight';
import { sendKeeping } from '@/lib/keep-form';

type S = { error?: string; ok?: string } | undefined;
type Act = (p: S, f: FormData) => Promise<S>;
/** An action behind a button with nothing typed beside it (send the bill, paid, accept): when no answer came, it says that one may
 *  press again, not that "what you typed is still here". For steps that do no harm twice only. On the server it is the action itself,
 *  so a button pressed before the page's script has loaded still works. */
const pressed = (act: Act): Act => {
  if (typeof window === 'undefined') return act;
  const safe = careful(act);
  return async (p, f) => { const r = await safe(p, f); return r?.error === LOST ? { error: LOST_PRESS } : r; };
};

const UNDER = { display: 'grid', gap: 8, justifyItems: 'start' } as const;
/** The form of such a button. Its answer stands under it (with a class of its own it stands as that lays it out), and the page stays as it is
 *  when there is no signal. `nav`: the step opens another page, so the line at the top runs meanwhile. `help`: what stands beside an answer
 *  that needs a next step (a link), by its words. `at`: the address where this button is in sight: sent without the page's script, it answers there. */
export default function Press({ action, nav = false, help, at, made, id, className, children }: { action: Act; nav?: boolean; help?: Record<string, React.ReactNode>; at?: string; /** what stands in the place of the button when its work is done (components/InPlace): its id */ made?: string; /** for a button that stands inside another form (its `form`): one form cannot stand in another */ id?: string; className?: string; children: React.ReactNode }) {
  const [state, run, pending] = useAnswer<S>(pressed(action), at, made ? () => madeNow(made) : undefined); const box = useRef<HTMLFormElement>(null);
  // refused, or no answer: the line at the top has nothing to wait for
  useEffect(() => {
    if (!state?.error) return; if (nav) window.dispatchEvent(new Event('nf-stay'));
    intoSight(box.current?.lastElementChild);
  }, [state, nav]);
  return (
    <form ref={box} id={id} action={run} onSubmit={(e) => sendKeeping(e, run)} data-nav={nav ? '' : undefined} className={className} style={className ? undefined : UNDER} aria-busy={pending}>
      <fieldset className="bare" disabled={pending}>{children}</fieldset>
      <FormError error={state?.error} />
      {state?.error && help?.[state.error]}
    </form>
  );
}

/** A mark one puts and takes back (like, helpful, save, hide). Its buttons carry what is wanted (name "to"), so a press after an answer that was
 *  lost asks for the same once more and never takes the first one back. While the answer is on its way the button only looks locked (a locked one
 *  would lose the focus) and a second press does nothing. A refusal stands beside the button; when nobody answered, the words stand at the foot of
 *  the screen, for beside a small button there is no room. `one`: the state that counts in `count`. `at`: as above, another one for each of them
 *  on a page. */
export function Mark<V extends string>({ action, now, one, count = 0, at, className, children }: { action: Act; now: V; one: V; count?: number; at?: string; className?: string; children: (v: V, n: number) => React.ReactNode }) {
  const [state, run, pending] = useAnswer<S>(pressed(action), at), [first] = useState(state), [base, setBase] = useState({ now, count }), [v, setV] = useState(now);
  // The page was drawn anew, and the database says something else by now (a press in another tab, or of other people): so does the button, and the number goes on from there.
  if (base.now !== now || base.count !== count) { setBase({ now, count }); setV(now); }
  const box = useRef<HTMLFormElement>(null), by = useRef<HTMLButtonElement | null>(null), to = useRef(now);
  const fresh = state !== first, lost = fresh && state?.error === LOST_PRESS; // (not fresh: it was sent without the page's script, and the answer came with the page)
  useEffect(() => { if (lost) say(LOST_PRESS); else if (fresh && !state?.error) setV(to.current); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  // the pressed button may have given way to another one: the focus goes on from there
  useEffect(() => { if (by.current && !by.current.isConnected && document.activeElement === document.body) box.current?.querySelector('button')?.focus({ preventScroll: true }); }, [v]);
  return (
    <form ref={box} action={run} onClick={(e) => { by.current = (e.target as Element).closest('button'); }} onSubmit={(e) => {
      e.preventDefault(); const b = by.current; if (pending || !b) return;
      const f = new FormData(e.currentTarget); f.set(b.name, b.value); to.current = b.value as V; startTransition(() => run(f));
    }} className={`mark ${className ?? ''}`} style={className ? { alignItems: 'center' } : { display: 'contents' }} aria-busy={pending}>
      {children(v, base.count + Number(v === one) - Number(base.now === one))}
      {!lost && <FormError error={state?.error} />}
    </form>
  );
}

/** The same with a question before it (components/ConfirmStep). */
export function PressStep({ act, ...step }: Omit<React.ComponentProps<typeof ConfirmStep>, 'action' | 'act'> & { act: Act }) {
  return <ConfirmStep {...step} act={pressed(act)} />;
}
