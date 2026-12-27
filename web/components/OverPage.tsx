'use client';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const CAN = 'a[href],button:not([disabled]),input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
/** A window over the page (opened by a press, so it is drawn in the browser only). It works as the photo viewer does: the focus goes into it and
 *  Tab goes round inside, the page behind it cannot be reached or moved, and when it closes the focus is back on what opened it. The Escape key
 *  and a press beside its box close it. */
export default function OverPage({ className, label, onClose, children }: { className: string; label: string; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose); useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const host = box.current!, before = document.activeElement as HTMLElement | null, ov = document.body.style.overflow;
    const rest = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== host && !e.inert);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); } if (e.key !== 'Tab') return;
      const f = [...host.querySelectorAll<HTMLElement>(CAN)].filter((x) => x.offsetParent), at = document.activeElement, end = e.shiftKey ? f[0] : f[f.length - 1];
      if (at === end || !host.contains(at) || (e.shiftKey && at === host)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); }
    };
    for (const e of rest) e.inert = true; document.body.style.overflow = 'hidden'; host.focus({ preventScroll: true }); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = ov; for (const e of rest) e.inert = false; before?.focus?.({ preventScroll: true }); };
  }, []);
  return createPortal(<div ref={box} className={className} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={onClose}>{children}</div>, document.body);
}
