'use client';
import { useEffect, type RefObject } from 'react';

/** The menu opened last: Escape gives focus back to its button only (two menus can be open while one waits to close). */
let lastOpened: HTMLDetailsElement | null = null;

/**
 * Opens a <details> menu when the mouse rests on it and closes it a moment after the mouse leaves.
 * Small delays stop accidental opening while the mouse passes by, and keep the menu open when the mouse
 * slips off for a split second on the way to an item. Only for a real mouse: touch screens keep tap to open.
 * On every device, Escape closes the open menu and puts focus back on its button (WCAG 1.4.13 for a menu that opens
 * on hover; keyboard users), also cancelling a hover that is about to open it; moving focus out with Tab closes it.
 */
export function useHoverIntent(ref: RefObject<HTMLDetailsElement | null>, openDelay = 140, closeDelay = 420) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined; let byHover = false;
    const toggled = () => { if (el.open) lastOpened = el; else if (lastOpened === el) lastOpened = null; };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      clearTimeout(t); // a menu waiting to open on hover stays closed
      if (!el.open) return;
      // One menu only takes the focus back: the open menu opened last, or (if that one is closed already) the one the
      // focus is in. Two menus can be open at once while one waits to close.
      const owner = lastOpened?.open ? lastOpened : null;
      const mine = owner ? owner === el : el.contains(document.activeElement);
      byHover = false; el.open = false;
      if (mine) el.querySelector('summary')?.focus();
    };
    const out = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (el.open && to && !el.contains(to)) el.open = false; };
    el.addEventListener('toggle', toggled); document.addEventListener('keydown', key); el.addEventListener('focusout', out);
    const offs = [() => { el.removeEventListener('toggle', toggled); document.removeEventListener('keydown', key); el.removeEventListener('focusout', out); }];
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      const enter = () => { clearTimeout(t); if (!el.open) t = setTimeout(() => { el.open = true; byHover = true; }, openDelay); };
      const leave = () => { clearTimeout(t); t = setTimeout(() => { if (byHover) el.open = false; byHover = false; }, closeDelay); };
      // A click on the button while the hover already opened it keeps it open (instead of closing it again).
      const sum = el.querySelector('summary');
      const click = (e: Event) => { if (byHover && el.open) { e.preventDefault(); byHover = false; } };
      el.addEventListener('pointerenter', enter); el.addEventListener('pointerleave', leave); sum?.addEventListener('click', click);
      offs.push(() => { el.removeEventListener('pointerenter', enter); el.removeEventListener('pointerleave', leave); sum?.removeEventListener('click', click); });
    }
    return () => { clearTimeout(t); offs.forEach((f) => f()); if (lastOpened === el) lastOpened = null; };
  }, [ref, openDelay, closeDelay]);
}
