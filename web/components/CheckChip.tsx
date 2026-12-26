'use client';
import { useEffect, type ReactNode } from 'react';

/**
 * A label a client can tap (not a hover tooltip, which phones do not have): it opens the card on the same page
 * that says what NovaFides checked and what it did not. (The address of a note leads to the card too: it opens by itself.)
 */
export default function CheckChip({ target, className, children }: { target: string; className?: string; children: ReactNode }) {
  useEffect(() => { const d = location.hash === `#${target}` ? document.getElementById(target) : null; if (d instanceof HTMLDetailsElement) d.open = true; }, [target]);
  return (
    <a href={`#${target}`} className={className} onClick={() => {
      const d = document.getElementById(target);
      if (d instanceof HTMLDetailsElement) d.open = true;
    }}>{children}</a>
  );
}
