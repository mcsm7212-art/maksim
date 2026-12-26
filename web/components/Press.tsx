'use client';
import { useEffect, useRef } from 'react';
import ConfirmStep from './ConfirmStep';
import FormError from './FormError';
import { useAnswer } from './useAnswer';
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
export default function Press({ action, nav = false, help, at, className, children }: { action: Act; nav?: boolean; help?: Record<string, React.ReactNode>; at?: string; className?: string; children: React.ReactNode }) {
  const [state, run, pending] = useAnswer<S>(pressed(action), at); const by = useRef<HTMLElement | null>(null), box = useRef<HTMLFormElement>(null);
  // refused, or no answer: the button (locked meanwhile) has the focus again, and the line at the top has nothing to wait for
  useEffect(() => {
    if (!state?.error) return; by.current?.focus({ preventScroll: true }); if (nav) window.dispatchEvent(new Event('nf-stay'));
    intoSight(box.current?.lastElementChild);
  }, [state, nav]);
  return (
    <form ref={box} action={run} onSubmit={(e) => { by.current = (e.nativeEvent as SubmitEvent).submitter; sendKeeping(e, run); }} data-nav={nav ? '' : undefined} className={className} style={className ? undefined : UNDER} aria-busy={pending}>
      <fieldset className="bare" disabled={pending}>{children}</fieldset>
      <FormError error={state?.error} />
      {state?.error && help?.[state.error]}
    </form>
  );
}

/** The same with a question before it (components/ConfirmStep). */
export function PressStep({ act, ...step }: Omit<React.ComponentProps<typeof ConfirmStep>, 'action' | 'act'> & { act: Act }) {
  return <ConfirmStep {...step} act={pressed(act)} />;
}
