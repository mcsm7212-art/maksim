'use client';
import { useRef, useState } from 'react';

/** For a field whose value React holds: when the form around it is emptied (it was sent, or "Start over"), `f` puts it back as well. The field may come into the
 *  page later than its component (a form behind a button). `current`: the field itself.
 *  (Not with "came": then only the photos that went along with a request of before are taken out, app/book/BookForm.) */
export function useReset<E extends HTMLElement>(f: () => void) {
  const run = useRef(f); run.current = f;
  const [at] = useState(() => {
    let off = () => {}; const on = (e: Event) => { if ((e as CustomEvent).detail !== 'came') run.current(); };
    const ref: ((el: E | null) => void) & { current: E | null } = Object.assign((el: E | null) => { off(); ref.current = el; const form = el?.closest('form'); form?.addEventListener('reset', on); off = () => form?.removeEventListener('reset', on); }, { current: null as E | null });
    return ref;
  });
  return at;
}
