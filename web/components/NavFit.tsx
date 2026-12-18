'use client';
import { useEffect } from 'react';

/**
 * Tablet and computer header: links that do not fit (a narrow window, longer Spanish or Russian words) move into
 * the "⋯" menu instead of being cut off at the edge of a strip that scrolls sideways with a hidden scrollbar.
 * The first link ("Find a pro") always stays. The header gets data-navhid="/online /join …" and the CSS shows those
 * links in the "⋯" menu. Without JavaScript the strip still scrolls sideways, as before.
 */
export default function NavFit() {
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('header.bar nav.nav');
    const bar = nav?.closest<HTMLElement>('header.bar');
    const row = nav?.parentElement;
    if (!nav || !bar || !row) return;
    const fit = () => {
      const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>(':scope > a'));
      links.forEach((a) => a.removeAttribute('data-hid'));
      const hid: string[] = [];
      if (getComputedStyle(nav).display !== 'none') {
        for (let i = links.length - 1; i > 0 && nav.scrollWidth > nav.clientWidth + 1; i--) {
          links[i].setAttribute('data-hid', '');
          hid.push(links[i].getAttribute('href') ?? '');
        }
      }
      const v = hid.join(' ');
      if (bar.dataset.navhid !== v) bar.dataset.navhid = v;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    document.fonts?.ready.then(fit).catch(() => {});
    return () => ro.disconnect();
  }, []);
  return null;
}
