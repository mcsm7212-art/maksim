'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** What stands at the foot of the screen itself: the message box of a chat, the bar with the buttons of a pro's page, of a comparison, the menu. */
const BARS = '.composer,.stick3,.stickybook,.cmp-bar,.bnav';

/** A line at the foot of the screen (".again") that covers nothing one can press there: where one of these bars stands in its place, also with the
 *  keyboard open or after a scroll, the line stands above it. */
export default function FootLine({ className = 'again', role, children }: { className?: string; role?: string; children: ReactNode }) {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const e = line.current; if (!e) return;
    const place = () => {
      e.style.bottom = ''; // its own place (globals.css) first
      const bars = [...document.querySelectorAll(BARS)].map((b) => b.getBoundingClientRect()).filter((b) => b.height > 0).sort((a, b) => b.top - a.top);
      for (const b of bars) {
        const r = e.getBoundingClientRect();
        if (b.top < r.bottom && b.bottom > r.top && b.left < r.right && b.right > r.left) e.style.bottom = `${Math.round(window.innerHeight - b.top + 8)}px`;
      }
    };
    place();
    const sees = new ResizeObserver(place); sees.observe(e); document.querySelectorAll(BARS).forEach((b) => sees.observe(b));
    window.addEventListener('scroll', place, { passive: true }); window.addEventListener('resize', place); window.visualViewport?.addEventListener('resize', place);
    return () => { sees.disconnect(); window.removeEventListener('scroll', place); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); };
  });
  return <div ref={line} className={className} role={role}>{children}</div>;
}
