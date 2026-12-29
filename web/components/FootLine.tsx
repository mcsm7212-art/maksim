'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** What stands at the foot of the screen itself: the message box of a chat, the bar with the buttons of a pro's page, of a comparison, the menu. */
const BARS = '.composer,.stick3,.stickybook,.cmp-bar,.bnav';

/** A line at the foot of the screen (".again") that covers nothing one can press there: where one of these bars stands in its place, also with the
 *  keyboard open, after a scroll, or when the bar comes later (a pro ticked for the comparison), the line stands above it. */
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
    const sees = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place); let known: Element[] = [];
    const meet = () => {
      const now = [...document.querySelectorAll(BARS)]; if (now.length === known.length && now.every((b, i) => b === known[i])) return;
      known.filter((b) => !now.includes(b)).forEach((b) => sees?.unobserve(b)); now.filter((b) => !known.includes(b)).forEach((b) => sees?.observe(b)); known = now; place();
    };
    place(); sees?.observe(e); meet();
    const comes = new MutationObserver(meet); comes.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('scroll', place, { passive: true }); window.addEventListener('resize', place); window.visualViewport?.addEventListener('resize', place);
    return () => { sees?.disconnect(); comes.disconnect(); window.removeEventListener('scroll', place); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); };
  });
  return <div ref={line} className={className} role={role}>{children}</div>;
}
