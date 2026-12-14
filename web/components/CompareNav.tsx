'use client';
import { useEffect, useState } from 'react';

/** Phone: two pros side by side, the third one swipe or tap away (audit p6 "two side by side, third as replacement").
 *  Arrows and a name list work alongside the swipe; names stay pinned over the columns by the sticky table head. */
export default function CompareNav({ names, prev, next }: { names: string[]; prev: string; next: string }) {
  const [shown, setShown] = useState<number[]>([0, 1]);
  const box = () => document.getElementById('cmp-scroll');
  const cols = () => Array.from(box()?.querySelectorAll<HTMLElement>('thead th[data-col]') ?? []);
  useEffect(() => {
    const el = box(); if (!el) return;
    const upd = () => {
      const first = el.querySelector<HTMLElement>('thead th:first-child')?.offsetWidth ?? 0;
      const left = el.scrollLeft + first; const right = el.scrollLeft + el.clientWidth;
      setShown(cols().map((c, i) => (c.offsetLeft + c.offsetWidth / 2 > left && c.offsetLeft + c.offsetWidth / 2 < right ? i : -1)).filter((i) => i >= 0));
    };
    upd(); el.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd);
    return () => { el.removeEventListener('scroll', upd); window.removeEventListener('resize', upd); };
  }, []);
  const go = (i: number) => {
    const el = box(); const c = cols()[Math.max(0, Math.min(names.length - 1, i))]; if (!el || !c) return;
    const first = el.querySelector<HTMLElement>('thead th:first-child')?.offsetWidth ?? 0;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Bring the column in; if it is the last one, keep the one before it beside it.
    const target = i >= names.length - 1 ? el.scrollWidth : c.offsetLeft - first;
    el.scrollTo({ left: target, behavior: reduce ? 'auto' : 'smooth' });
  };
  if (names.length < 3) return null;
  const lo = Math.min(...shown, 9);
  return (
    <div className="cmp-nav phone-only" role="group">
      <button type="button" aria-label={prev} disabled={lo <= 0} onClick={() => go(lo - 1)}>‹</button>
      {names.map((n, i) => <button type="button" key={i} className="chip" aria-pressed={shown.includes(i)} onClick={() => go(i)}>{n}</button>)}
      <button type="button" aria-label={next} disabled={shown.includes(names.length - 1)} onClick={() => go(Math.max(...shown, 0) + 1)}>›</button>
    </div>
  );
}
