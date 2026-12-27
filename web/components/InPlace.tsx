'use client';
import { useEffect, useRef, useState } from 'react';
import { intoSight } from '@/lib/in-sight';

let made = '';
/** Told by a form that is gone from the page once it was sent (`done` of components/useAnswer): what comes in its place is the thing with this id. */
export const madeNow = (id: string) => { made = id; setTimeout(() => { if (made === id) made = ''; }, 10_000); };

/** What the page shows in the place of a form that was sent. The focus went with the form: it goes on to this, and a screen reader says it.
 *  (The list may have got another order by it: then it is brought into sight, also out of a folded part.) */
export default function InPlace({ id, className, style, children }: { id: string; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [mine, setMine] = useState(false), now = mine || made === id;
  useEffect(() => {
    const e = box.current; if (made !== id || !e) return; made = ''; setMine(true);
    for (let d = e.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    intoSight(e, .87); if (document.activeElement === document.body) e.focus({ preventScroll: true });
  });
  return <div ref={box} className={className} style={style} tabIndex={now ? -1 : undefined} role={now ? 'status' : undefined}>{children}</div>;
}
