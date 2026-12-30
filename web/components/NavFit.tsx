'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Tablet and computer header: links that do not fit (a narrow window, longer Spanish or Russian words, a longer role
 * label) move into the "⋯" menu instead of being cut off at the edge of a strip that scrolls sideways with a hidden
 * scrollbar. The last links go first; "Find a pro" goes last, and only when even it alone does not fit. The header gets
 * data-navhid="/online /join …" and the CSS shows those links in the "⋯" menu; data-navcur marks "⋯" when the link of
 * the current section is one of them. Without JavaScript the strip still scrolls sideways, as before.
 * It measures again when the window, the nav or the controls beside it change size (sound and theme labels appear at
 * 1200 px, an unread mark appears), after the fonts load and on every page change.
 */
export default function NavFit() {
  const path = usePathname();
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('header.bar nav.nav');
    const bar = nav?.closest<HTMLElement>('header.bar');
    const row = nav?.parentElement;
    if (!nav || !bar || !row) return;
    const fit = () => {
      const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>(':scope > a'));
      links.forEach((a) => a.removeAttribute('data-hid'));
      const hid: string[] = []; let cur = false;
      if (getComputedStyle(nav).display !== 'none') {
        for (let i = links.length - 1; i >= 0 && nav.scrollWidth > nav.clientWidth + 1; i--) {
          links[i].setAttribute('data-hid', '');
          hid.push(links[i].getAttribute('href') ?? '');
          if (links[i].hasAttribute('aria-current')) cur = true;
        }
      }
      // Mirror exactly the links that fit, regardless of the role or language.
      const desktop = getComputedStyle(nav).display !== 'none';
      bar.querySelectorAll<HTMLAnchorElement>('.more-menu a[data-primary]').forEach((a) => {
        a.hidden = desktop && !hid.includes(a.getAttribute('href') ?? '');
      });
      const v = hid.join(' ');
      if (bar.dataset.navhid !== v) bar.dataset.navhid = v;
      if (cur) bar.dataset.navcur = ''; else delete bar.dataset.navcur;
    };
    // Measure in the next frame: changing the links inside a size callback would make the browser report a loop.
    let raf = 0; const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    ro?.observe(row); ro?.observe(nav);
    const me = row.querySelector<HTMLElement>('.hdr-me'); if (me) ro?.observe(me);
    window.addEventListener('resize', later);
    document.fonts?.ready.then(later).catch(() => {});
    return () => { ro?.disconnect(); cancelAnimationFrame(raf); window.removeEventListener('resize', later); };
  }, [path]);
  return null;
}
