'use client';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * The booking bar at the bottom of a pro page. A phone always shows it (CSS). On a laptop it comes up only while
 * the page's own buttons are out of sight: the hero's, the contact block's, and the footer of the site (Part 8, AC-4: a contact
 * button stays reachable while reading the reviews).
 */
export default function StickyBar({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('.hero-cta, .pricebox2 .cta2, footer.ft')];
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<Element, boolean>();
    // Below the hero only: the bar never stands in for buttons that are still above the screen's top on load.
    const io = new IntersectionObserver((list) => {
      for (const e of list) seen.set(e.target, e.isIntersecting);
      const hero = els[0].getBoundingClientRect();
      setShow(![...seen.values()].some(Boolean) && hero.bottom < 0);
    });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return <div className="stick3" data-show={show ? '' : undefined}>{children}</div>;
}
