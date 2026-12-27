'use client';
import { useActionState, useEffect, useRef } from 'react';
import { careful, LOST, LOST_PRESS } from '@/lib/careful';
import { UNSEEN } from '@/lib/drafts';

type Answer = { error?: string } | undefined;
/** Said at the foot of the screen (components/Unseen). */
export const say = (error: string) => window.dispatchEvent(new CustomEvent(UNSEEN, { detail: error }));
/** A later press has its answer on the page: the line about an earlier one goes. */
export const seenAll = () => say('');
/** The button pressed last. Locked while its answer is on the way, it lets go of the focus; refused, or when nobody answered, it has it again. */
let by: HTMLElement | null = null;
if (typeof document !== 'undefined') document.addEventListener('submit', (e) => { by = e.submitter; }, true);

/**
 * useActionState with `careful`, for a form that may be gone when its answer comes. "This visit has changed since you opened
 * the page" brings the page as it is now, and the form is often no longer on it: the error would go with the form, and the
 * press would look like one that worked. An error that nobody had time to see is said in a line of its own. "The site did not
 * answer, press again" is not: when the page was drawn anew without the form, it shows what came of the press.
 */
export function useAnswer<S extends Answer>(action: (p: S, f: FormData) => Promise<S>, at?: string, /** runs when the form did its work, also when it is gone from the page by then */ done?: () => void, /** the name its words are kept under (lib/careful) */ draft?: string) {
  const left = useRef(''), here = useRef(true), doneRef = useRef(done); doneRef.current = done;
  const [state, run, pending] = useActionState<S, FormData>(careful(action, () => doneRef.current?.(), (r) => { const e = r?.error ?? ''; if (!e) doneRef.current?.(); if (here.current) { left.current = e; seenAll(); } else if (e) say(e); }, draft) as (p: Awaited<S>, f: FormData) => Promise<S>, undefined as Awaited<S>, at);
  useEffect(() => { if (state?.error && by?.isConnected && document.activeElement === document.body) by.focus({ preventScroll: true }); }, [state]);
  // (a good second under the form, and it has been seen: this one, not the answer to the next press, which may be on its way to the page)
  useEffect(() => { const e = state?.error; if (!e) return; const t = setTimeout(() => { if (left.current === e) left.current = ''; }, 1200); return () => clearTimeout(t); }, [state]);
  useEffect(() => {
    const page = location.pathname; here.current = true;
    return () => { here.current = false; const e = left.current; left.current = ''; if (e && !([LOST, LOST_PRESS].includes(e) && location.pathname === page)) say(e); };
  }, []);
  return [state, run, pending] as const;
}
