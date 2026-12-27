'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Danger } from '@/lib/job-danger';

/** What components/DangerWatch has read in its form: the page above the form hears of it. */
export const DANGER_NOW = 'nf-danger';
/** The warning on top of a page whose job is an emergency by its name. The server writes it, so it is there before any script; once the form under it has come alive it
 *  follows the form: another job is chosen, or the water is shut off, and it goes. Placed before the form (its first word must be heard). */
export default function TopDanger({ kind, children }: { kind: Danger; children: React.ReactNode }) {
  const [on, setOn] = useState(true), box = useRef<HTMLDivElement>(null), was = useRef<number | null>(null);
  useEffect(() => {
    // (out of sight above, its going must not pull the form away from under the finger: most browsers see to that themselves)
    const hear = (e: Event) => { const r = box.current?.getBoundingClientRect(); was.current = r && r.bottom <= 0 && !CSS.supports('overflow-anchor', 'auto') ? r.height : null; setOn((e as CustomEvent<Danger | null>).detail === kind); };
    window.addEventListener(DANGER_NOW, hear); return () => window.removeEventListener(DANGER_NOW, hear);
  }, [kind]);
  useLayoutEffect(() => { if (was.current !== null && box.current) window.scrollBy(0, box.current.getBoundingClientRect().height - was.current); was.current = null; }, [on]);
  return <div ref={box}>{on && children}</div>;
}
