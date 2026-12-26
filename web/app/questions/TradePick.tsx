'use client';
import { useEffect, useRef } from 'react';

/** The trade of a new question: it starts with the trade the list shows and follows it when another one is picked above the list
 *  (React leaves a select as it was when only the address changes), but never over a choice made by hand. */
export default function TradePick({ start, label, children }: { start: string; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLSelectElement>(null); const byHand = useRef<boolean | null>(null);
  useEffect(() => {
    const s = ref.current!, form = s.form; byHand.current ??= s.value !== start; // (picked before the page's script was there)
    if (!byHand.current) s.value = start;
    const sent = () => { byHand.current = false; setTimeout(() => { s.value = start; }); }; // the form went out and stands empty again
    form?.addEventListener('reset', sent); return () => form?.removeEventListener('reset', sent);
  }, [start]);
  return <select ref={ref} className="inp" name="trade" defaultValue={start} style={{ width: 'auto' }} aria-label={label} onChange={() => { byHand.current = true; }}>{children}</select>;
}
