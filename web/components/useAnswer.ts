'use client';
import { useActionState, useEffect, useRef } from 'react';
import { careful } from '@/lib/careful';
import { UNSEEN } from '@/lib/drafts';

type Answer = { error?: string } | undefined;
const say = (error: string) => window.dispatchEvent(new CustomEvent(UNSEEN, { detail: error }));
/** A later press has its answer on the page: the line about an earlier one goes. */
export const seenAll = () => say('');

/**
 * useActionState with `careful`, for a form that may be gone when its answer comes. "This visit has changed since you opened
 * the page" brings the page as it is now, and the form is often no longer on it: the error would go with the form, and the
 * press would look like one that worked. An error that nobody had time to see is said in a line of its own.
 */
export function useAnswer<S extends Answer>(action: (p: S, f: FormData) => Promise<S>, at?: string, /** runs when the form did its work, also when it is gone from the page by then */ done?: () => void) {
  const left = useRef(''), here = useRef(true), doneRef = useRef(done); doneRef.current = done;
  const [state, run, pending] = useActionState<S, FormData>(careful(action, () => doneRef.current?.(), (r) => { const e = r?.error ?? ''; if (!e) doneRef.current?.(); if (here.current) { left.current = e; seenAll(); } else if (e) say(e); }) as (p: Awaited<S>, f: FormData) => Promise<S>, undefined as Awaited<S>, at);
  // (a good second under the form, and it has been seen)
  useEffect(() => { if (!state?.error) return; const t = setTimeout(() => { left.current = ''; }, 1200); return () => clearTimeout(t); }, [state]);
  useEffect(() => { here.current = true; return () => { here.current = false; if (left.current) say(left.current); left.current = ''; }; }, []);
  return [state, run, pending] as const;
}
