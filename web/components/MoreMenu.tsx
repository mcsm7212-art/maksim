'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useHoverIntent } from './useHoverIntent';
import { useT } from './I18n';

/** Phones: the second-level links, language, theme and sound live behind one "⋯" button. */
export default function MoreMenu({ children }: { children: React.ReactNode }) {
  const t = useT(); const ref = useRef<HTMLDetailsElement>(null); useHoverIntent(ref); const path = usePathname();
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  // The link of the current page (or of its section) is marked here too: when the header is narrow, it is the only copy.
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLAnchorElement>('a.mm').forEach((a) => {
      const h = (a.getAttribute('href') ?? '').split('?')[0]; const also = (a.dataset.also ?? '').split(' ').filter(Boolean);
      const on = h !== '/' && [h, ...also].some((x) => path === x || path.startsWith(`${x}/`));
      if (on) a.setAttribute('aria-current', path === h ? 'page' : 'true'); else a.removeAttribute('aria-current');
    });
  }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('click', close); return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details className="more" ref={ref}>
      <summary aria-label={t('More')}>⋯</summary>
      <div className="acct-menu more-menu">{children}</div>
    </details>
  );
}
