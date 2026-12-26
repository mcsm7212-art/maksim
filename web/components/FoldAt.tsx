'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** A fold with a name that links lead to (`/orders/<id>#step` from the office's board): it opens by itself when the page comes up with that address,
 *  and when such a link is pressed on the page. */
export default function FoldAt({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const look = () => { if (location.hash === `#${id}` && ref.current) { ref.current.open = true; ref.current.scrollIntoView({ block: 'center' }); } };
    look(); window.addEventListener('hashchange', look); return () => window.removeEventListener('hashchange', look);
  }, [id]);
  return <details ref={ref} id={id} className={className}>{children}</details>;
}
