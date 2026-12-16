'use client';
import type { ReactNode } from 'react';

/**
 * A label a client can tap (not a hover tooltip, which phones do not have): it opens the card on the same page
 * that says what NovaFides checked and what it did not.
 */
export default function CheckChip({ target, className, children }: { target: string; className?: string; children: ReactNode }) {
  return (
    <a href={`#${target}`} className={className} onClick={() => {
      const d = document.getElementById(target);
      if (d instanceof HTMLDetailsElement) d.open = true;
    }}>{children}</a>
  );
}
