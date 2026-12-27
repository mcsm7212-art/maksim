'use client';
import { useEffect, useRef } from 'react';

/** For a field whose value React holds: when the form around it is emptied (it was sent, or "Start over"), `f` puts it back as well.
 *  (Not with "came": then only the photos that went along with a request of before are taken out, app/book/BookForm.) */
export function useReset<E extends HTMLElement>(f: () => void) {
  const at = useRef<E>(null), run = useRef(f); run.current = f;
  useEffect(() => { const form = at.current?.closest('form'), on = (e: Event) => { if ((e as CustomEvent).detail !== 'came') run.current(); }; form?.addEventListener('reset', on); return () => form?.removeEventListener('reset', on); }, []);
  return at;
}
