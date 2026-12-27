'use client';
import { useState } from 'react';

/** A plain fold that only its reader closes: a save inside it used to fold it away together with the answer. */
export function StaysOpen({ open = false, className, children }: { open?: boolean; className?: string; children: React.ReactNode }) {
  const [on, setOn] = useState(open);
  return <details className={className} open={on} onToggle={(e) => { if (e.target === e.currentTarget) setOn(e.currentTarget.open); }}>{children}</details>;
}

/** A form folded into its button: the list below it starts higher, and one tap opens the form in its place. Works without
 *  the page's script. `open`: when the form is the only thing to do here, or a link promised it. Only its reader closes it
 *  again: what is being written and the answer to it stay in sight when the page around them changes. */
export default function Fold({ label, open = false, className = '', id, children }: { label: React.ReactNode; open?: boolean; className?: string; id?: string; children: React.ReactNode }) {
  const [on, setOn] = useState(open), [was, setWas] = useState(open);
  if (open !== was) { setWas(open); if (open) setOn(true); }
  return <details className={`fold ${className}`.trim()} open={on} onToggle={(e) => setOn(e.currentTarget.open)} id={id}><summary className="btn">{label}</summary><div className="fold-in">{children}</div></details>;
}
