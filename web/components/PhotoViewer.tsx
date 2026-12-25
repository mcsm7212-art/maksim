/* eslint-disable @next/next/no-img-element */
'use client';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { LICENSE_WHY, licenseNeeded, licenseReason, marketMid, roundPrice, serviceById, usd } from '@/lib/catalog';
import { svcName } from '@/lib/i18n-base';
import { dimsOf, DURATIONS, MEDIUM_PX, mediumOf, monthLabel, thumbOf, WARRANTIES, type WorkPhoto } from '@/lib/photo-info';
import { useLang, useT } from './I18n';

type Props = {
  photos: WorkPhoto[];
  start: number;
  /** Closed. `last`: the photo looked at last; `leave`: a link in the viewer took the visitor to another page;
   *  `back`: the viewer itself stepped back in the history (Close, Esc), and the browser will now restore the page's scroll. */
  onClose: (last: number, leave: boolean, back?: boolean) => void;
  /** The pro's page slug: adds "Ask for a job like this" */
  askSlug?: string | null;
  /** false: the pro has no CSLB license, so a job of $1,000+ or with a permit cannot be asked for */
  licensed?: boolean;
  /** The prices the pro set, by job id: a photo with no price is judged by them, or by the usual price of its job */
  ownPrices?: Record<string, number>;
  /** The pro is not taking new jobs right now: a note stands in place of the ask button */
  paused?: boolean;
  /** The pro's name: the end card's button and the text that goes with a shared link */
  proName?: string;
  /** The current step in the browser history is already this viewer's (Back from a page opened from it, or a reload) */
  adopt?: boolean;
  /** Opened by a tap on its tile: the photo grows out of the tile (and goes back into its tile when the viewer closes) */
  grow?: boolean;
  /** The picture in photo k's tile on the page, if there is one */
  tile?: (k: number) => HTMLImageElement | null;
};
/** This page's address with ?photo=<id>, or without it: each photo has its own link. */
export const photoUrl = (id: string | null) => {
  const u = new URL(window.location.href); u.hash = '';
  if (id) u.searchParams.set('photo', id); else u.searchParams.delete('photo');
  return u.pathname + u.search;
};
/** What a photo has to show: `head` = a title, kind or price (the big-photo bar); `any` = anything for the details panel. */
const detailsOf = (q: WorkPhoto) => {
  const head = Boolean(q.title || q.serviceId || q.kind === 'before' || q.kind === 'after' || q.price != null);
  return { head, any: head || Boolean(q.city || q.doneMonth || (q.duration && DURATIONS[q.duration]) || (q.warranty && WARRANTIES[q.warranty]) || q.permit || q.materials || q.caption) };
};
type View = { s: number; x: number; y: number };
type Size = { w: number; h: number };
type Box = { x: number; y: number; w: number; h: number };
const FIT: View = { s: 1, x: 0, y: 0 };
const DOUBLE = 300; // ms between two taps or clicks that make a double tap (zoom)
const GAP = 16; // px between two photos while they slide
const SLOP = 10; // px a finger moves before the move counts as a swipe or a pull
const omit = <T,>(o: Record<string, T>, k: string): Record<string, T> => { if (!(k in o)) return o; const c = { ...o }; delete c[k]; return c; };
/** Pulling where there is nothing more: the photo goes less and less far, as in a phone's gallery. */
const rubber = (d: number, dim: number) => { const m = Math.max(dim, 1); return Math.sign(d) * (1 - 1 / ((Math.abs(d) * 0.55) / m + 1)) * m; };
/** The visitor asked their device for less motion: fades only, nothing flies or slides on its own. */
const calm = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
/** The finger's speed at the end of a gesture, px per ms, over its last 100 ms (a finger that stopped first: none). */
const speedOf = (pts: { t: number; x: number; y: number }[], tUp: number) => {
  const last = pts[pts.length - 1]; if (!last || tUp - last.t > 80) return { vx: 0, vy: 0 };
  let first = last; for (let k = pts.length - 2; k >= 0 && last.t - pts[k].t <= 100; k--) first = pts[k];
  const dt = last.t - first.t; return dt < 5 ? { vx: 0, vy: 0 } : { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
};
/** The transform and the cut that make a picture drawn whole in `b` look like it does in its tile `tile` (filling it, round corners). */
const coverAt = (b: Box, tile: DOMRect, r = 12) => {
  const sc = Math.max(tile.width / b.w, tile.height / b.h);
  const dx = tile.left + tile.width / 2 - (b.x + b.w / 2), dy = tile.top + tile.height / 2 - (b.y + b.h / 2);
  const ix = Math.max(0, (b.w - tile.width / sc) / 2), iy = Math.max(0, (b.h - tile.height / sc) / 2);
  return { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, clipPath: `inset(${iy}px ${ix}px round ${r / sc}px)` };
};
const WHOLE = { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0px 0px round 0px)' };
/** A copy of the picture over everything, for its flight between the tile and the viewer. */
const flyer = (src: string, b: Box) => {
  const f = document.createElement('img'); f.src = src; f.alt = ''; f.draggable = false; f.className = 'phv-fly'; f.setAttribute('aria-hidden', 'true');
  Object.assign(f.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  document.body.appendChild(f); return f;
};
// One html object per icon, kept: React compares it by identity, and a new one on every render rewrote the icon's
// insides each time, so a press that started on the old drawing lost its click (the first tap while the hint showed).
const html = new Map<string, { __html: string }>();
const SVG = (d: string, size = 20) => { let h = html.get(d); if (!h) html.set(d, (h = { __html: d }));
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={h} />; };
const I = {
  prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  unfull: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>',
};

/** Full-screen photo viewer: the photo as big as the screen allows, zoom (wheel, double-click, +/−, two fingers),
 *  drag to look around, arrows and swipe between photos (the photo follows the finger), pull down to close,
 *  a strip of thumbnails, and the job details under the photo. */
export default function PhotoViewer({ photos, start, onClose, askSlug, licensed = true, ownPrices, paused = false, proName, adopt = false, grow = false, tile }: Props) {
  const t = useT(); const lang = useLang();
  const n = photos.length;
  // Paging stops at the ends (no wrap-around). After the last photo comes an end card: "you have seen all the photos".
  const [i, setI] = useState(Math.min(Math.max(start, 0), n - 1));
  const end = n > 1 && i >= n;
  const [v, setV] = useState<View>(FIT);
  // What has loaded, by photo id: the screen-size copy, and the full photo with its size. A photo is "not loaded"
  // until its own entry is there, so moving to another photo needs no reset step.
  const [okM, setOkM] = useState<Record<string, true>>({});
  const [okF, setOkF] = useState<Record<string, Size>>({});
  // One tap on the photo: details and thumbnails hide, the photo gets the whole screen (zoom still works);
  // the price and "Ask for a job like this" stay in a slim bar. Another tap brings the details back.
  const [focus, setFocus] = useState(false);
  const info = !focus;
  const [more, setMore] = useState(false);
  // The description shows 2-3 lines; "Show more" appears whenever the text is really cut, whatever its length.
  const descRef = useRef<HTMLParagraphElement>(null); const [cut, setCut] = useState(false);
  const [fs, setFs] = useState(false);
  const [mounted, setMounted] = useState(false);
  const box = useRef<HTMLDivElement>(null); const stage = useRef<HTMLDivElement>(null);
  // The row that slides (this photo with the one before and the one after it) and this photo's own place in it.
  const track = useRef<HTMLDivElement>(null); const curSlide = useRef<HTMLDivElement | null>(null);
  const vRef = useRef(v); vRef.current = v;
  const p = photos[Math.min(i, n - 1)];
  // Which copy shows. Newer uploads have a screen-size copy (".m.jpg", 1280 px): it shows while it is sharp enough for
  // the screen. The full photo loads only when it would look sharper (zoomed in, or a big sharp screen) and then stays
  // for that photo. Older photos have only the full one.
  const med = p ? mediumOf(p.url) : null;
  // The stage's size, measured before the first paint: the copy is picked before any photo starts loading.
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const st = stage.current; if (!mounted || !st) return;
    const read = () => { const w = st.clientWidth, h = st.clientHeight; setArea((b) => (b && b.w === w && b.h === h ? b : { w, h })); };
    read();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', read); return () => window.removeEventListener('resize', read); }
    const ro = new ResizeObserver(read); ro.observe(st); return () => ro.disconnect();
  }, [mounted]);
  /** The photo at zoom `s` is bigger on screen than the screen-size copy can show sharply (device pixels, counted up
   *  to 2 per CSS pixel; a little enlarging is fine). */
  const sharpFull = useCallback((q: WorkPhoto, s: number) => {
    const d = dimsOf(q.url); if (!d || !area) return false;
    const k = Math.min(area.w / d.w, area.h / d.h);
    return Math.max(d.w, d.h) * k * s * Math.min(window.devicePixelRatio || 1, 2) > MEDIUM_PX * 1.25;
  }, [area]);
  // Photos whose full size is wanted (zoomed in, 1:1, or the screen copy did not load): once wanted, it stays.
  const [fullOf, setFullOf] = useState<Record<string, true>>({});
  const wantFull = Boolean(p) && (!med || Boolean(fullOf[p.id]) || sharpFull(p, v.s));
  useEffect(() => { if (p && med && wantFull && !fullOf[p.id]) setFullOf((o) => (o[p.id] ? o : { ...o, [p.id]: true })); }, [p, med, wantFull, fullOf]);
  const loadedFull = Boolean(p && okF[p.id]);
  const loaded = loadedFull || Boolean(p && med && okM[p.id]);
  // The photo's size: the loaded full photo's own; before that, the size in its file name (newer uploads: known at once).
  const dims = useMemo(() => (p ? dimsOf(p.url) : null), [p?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const nat: Size | null = (p ? okF[p.id] : undefined) ?? dims;
  // A photo that did not load: a message and "Try again" (a fresh request), not an endless blur.
  const [retry, setRetry] = useState({ id: '', n: 0 }); const triesOf = (q: WorkPhoto) => (retry.id === q.id ? retry.n : 0); const tries = p ? triesOf(p) : 0;
  // The full photo alone can be tried again (the screen copy stays): its own count, in its address and key.
  const [fullRetry, setFullRetry] = useState({ id: '', n: 0 }); const fTries = p && fullRetry.id === p.id ? fullRetry.n : 0;
  // Full photos that did not load, by id (which try). One that failed gets new elements, so a new request, when it comes back.
  const [failed, setFailed] = useState<Record<string, string>>({}); const failedRef = useRef(failed); failedRef.current = failed;
  const [fresh, setFresh] = useState<Record<string, number>>({});
  const broke = Boolean(p) && failed[p.id] === `${tries}:${fTries}`;
  // The photo opened from its tile shows the tile's picture sharp (not blurred) until the photo itself is in.
  const [crisp] = useState(grow ? photos[Math.min(Math.max(start, 0), n - 1)]?.id ?? '' : '');

  // ---- geometry: the photo is drawn "contain" inside the stage; zoom 1 = the whole photo fits.
  const fitK = useCallback(() => {
    const st = stage.current; if (!st || !nat) return 1;
    return Math.min(st.clientWidth / nat.w, st.clientHeight / nat.h);
  }, [nat]);
  const maxS = useCallback(() => Math.max(5, 2.5 / fitK()), [fitK]);
  const clamp = useCallback((nv: View): View => {
    const st = stage.current; if (!st) return FIT;
    // Before the photo has loaded its size is unknown: treat it as filling the stage, so a quick double tap still zooms.
    const s = Math.min(Math.max(nv.s, 1), maxS()); const k = fitK();
    const w = nat ? nat.w * k : st.clientWidth, h = nat ? nat.h * k : st.clientHeight;
    const mx = Math.max(0, (w * s - st.clientWidth) / 2), my = Math.max(0, (h * s - st.clientHeight) / 2);
    return { s, x: Math.min(mx, Math.max(-mx, nv.x)), y: Math.min(my, Math.max(-my, nv.y)) };
  }, [nat, fitK, maxS]);
  const iRef = useRef(i); iRef.current = i; const endRef = useRef(end); endRef.current = end;

  // ---- motion: the sliding row, the pulled photo, the glide after a flick, the flight out of the tile.
  // These change the page directly (not through React) while a finger moves, so they stay smooth.
  const trackX = useRef(0); const drop = useRef({ x: 0, y: 0 });
  const [dropping, setDropping] = useState(false); // a photo is being pulled down: it may leave the stage
  const anim = useRef<{ raf: number; kind: 'track' | 'drop' | 'glide'; done?: () => void } | null>(null);
  const stopAnim = () => { const a = anim.current; if (a) { cancelAnimationFrame(a.raf); anim.current = null; } };
  const still = () => { if (anim.current?.kind === 'glide') stopAnim(); };
  /** Runs `step` from 0 to 1 (easing out) over `ms`, then `done`. One motion at a time. */
  const run = (kind: 'track' | 'drop', ms: number, step: (k: number) => void, done?: () => void) => {
    stopAnim(); const a = { raf: 0, kind, done }; anim.current = a; const t0 = performance.now();
    const tick = (now: number) => {
      if (anim.current !== a) return; const k = Math.min(1, (now - t0) / ms); step(1 - (1 - k) ** 3);
      if (k < 1) a.raf = requestAnimationFrame(tick); else { anim.current = null; done?.(); }
    };
    a.raf = requestAnimationFrame(tick);
  };
  const setTrack = (x: number) => { trackX.current = x; const el = track.current; if (el) el.style.transform = x ? `translate3d(${x}px,0,0)` : ''; };
  /** How far a photo pulled down `y` px has gone (0..1): it gets smaller and the page behind shows through. */
  const pulled = (y: number) => { const st = stage.current; return y > 0 && st ? Math.min(1, y / (st.clientHeight * 0.6)) : 0; };
  const setDrop = (x: number, y: number) => {
    drop.current = { x, y }; const el = curSlide.current, root = box.current; const f = pulled(y);
    if (el) el.style.transform = x || y ? `translate3d(${x}px,${y}px,0) scale(${1 - 0.3 * f})` : '';
    if (!root) return;
    if (f > 0) { root.style.setProperty('--phv-fade', String(1 - f)); root.style.setProperty('--phv-chrome', String(Math.max(0, 1 - f * 2.5))); }
    else { root.style.removeProperty('--phv-fade'); root.style.removeProperty('--phv-chrome'); }
  };
  const fly = useRef<{ el: HTMLImageElement; anims: Animation[]; timer: number; hid: HTMLElement | null } | null>(null);
  /** The flight out of the tile is over (or cut short by a touch, a key or another photo): the photo itself shows. */
  const land = () => {
    const f = fly.current; if (!f) return; fly.current = null;
    window.clearTimeout(f.timer); for (const a of f.anims) a.cancel(); f.el.remove();
    if (f.hid) f.hid.style.visibility = '';
  };
  /** A slide of the row still under way ends at once: the photo it was going to is in place (before a zoom or a key).
   *  True when that changed the photo shown. */
  const rest = () => { const a = anim.current; if (a?.kind !== 'track') return false; stopAnim(); setTrack(0); const was = iRef.current; a.done?.(); return iRef.current !== was; };
  /** Everything back in place at once: no slide, pull, glide or flight under way. */
  const settle = () => { stopAnim(); land(); setTrack(0); if (drop.current.x || drop.current.y) setDrop(0, 0); setDropping(false); };

  /** Zoom to `s` keeping the screen point (px, py) (relative to the stage's top-left) in place. Not on the end card. */
  const zoomAt = useCallback((s: number, px?: number, py?: number) => {
    const st = stage.current; if (!st || endRef.current) return; still(); if (unhold()) return;
    const c0 = vRef.current; const cx = (px ?? st.clientWidth / 2) - st.clientWidth / 2, cy = (py ?? st.clientHeight / 2) - st.clientHeight / 2;
    const s2 = Math.min(Math.max(s, 1), maxS()); const r = s2 / c0.s;
    setV(clamp({ s: s2, x: cx - r * (cx - c0.x), y: cy - r * (cy - c0.y) }));
  }, [clamp, maxS]); // eslint-disable-line react-hooks/exhaustive-deps
  const fit = () => { still(); setV(FIT); };

  // Share: the phone's share menu, or the link copied on a computer. A short note says what happened.
  const [toast, setToast] = useState('');
  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(''), 2600); return () => window.clearTimeout(id); }, [toast]);
  // Phones: a one-time hint about the gestures, the first time the viewer opens on this device.
  const [touchHint, setTouchHint] = useState(false); const hinted = useRef(false);
  useEffect(() => {
    if (!hinted.current) {
      hinted.current = true; let show = false;
      try { show = Boolean(window.matchMedia?.('(hover: none)').matches) && !localStorage.getItem('nf-pv-hint'); if (show) localStorage.setItem('nf-pv-hint', '1'); } catch { /* storage blocked: no hint */ }
      if (show) setTouchHint(true);
    }
    const id = window.setTimeout(() => setTouchHint(false), 6000); return () => window.clearTimeout(id);
  }, []);
  const go = useCallback((to: number) => {
    if (n < 2) return; const k = Math.min(Math.max(to, 0), n); // n = the end card
    if (k === iRef.current) return; settle(); setI(k); setV(FIT); setMore(false);
    if (gesture.current) { gesture.current = null; ptrs.current.clear(); setPanning(false); } // a drag still under way: it is over
    setFullRetry({ id: '', n: 0 });
    const q = photos[k]; // a photo that failed is tried afresh when it comes back
    if (q && failedRef.current[q.id] != null) { setFailed((o) => omit(o, q.id)); setFresh((o) => ({ ...o, [q.id]: (o[q.id] ?? 0) + 1 })); }
  }, [n, photos]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- open/close: page scroll locked, phone "back" closes the viewer, focus goes to the last photo looked at.
  const pushed = useRef(false); const closeRef = useRef(onClose); closeRef.current = onClose;
  const over = useRef(false); // the viewer has told the page it is closed: once only
  const shut = useCallback((leave: boolean, back = false) => { if (over.current) return; over.current = true; closeRef.current(Math.min(iRef.current, n - 1), leave, back); }, [n]);
  const closing = useRef(false); const outFly = useRef<HTMLImageElement | null>(null); const closeTimer = useRef(0);
  // false once the viewer is gone: a closing animation that ends after that does nothing (no step back in the history)
  const alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; window.clearTimeout(closeTimer.current); }; }, []);
  // While the viewer is open the page behind it is "inert": Tab, clicks and screen readers stay in the viewer.
  const inerted = useRef<HTMLElement[]>([]);
  useEffect(() => {
    setMounted(true);
    const before = document.activeElement as HTMLElement | null; const ov = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const ob = document.documentElement.style.overscrollBehavior; document.documentElement.style.overscrollBehavior = 'none'; // no pull-to-refresh under the viewer
    // The viewer has its own step in the browser history, at this photo's own address (?photo=…): Back closes the viewer,
    // and Back from a page opened from the viewer comes back to the same photo. The step is pushed the way Next.js
    // documents (our own state object), so the router keeps its address in step. Once per viewer, even in Strict Mode.
    if (!pushed.current) {
      if (adopt) pushed.current = true;
      else try { window.history.pushState({ nfViewer: 1 }, '', photoUrl(photos[Math.min(Math.max(start, 0), n - 1)].id)); pushed.current = true; } catch { /* old browser */ }
    }
    const onPop = () => {
      // Forward again while it is closing after Back: back on the viewer's own step, so it stays open
      if (closing.current && window.history.state?.nfViewer) { pushed.current = true; unclose.current?.(); return; }
      pushed.current = false; closeImpl.current(false); // Back: the same closing as the X (its step is gone already)
    };
    window.addEventListener('popstate', onPop);
    const onFs = () => setFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('popstate', onPop); document.removeEventListener('fullscreenchange', onFs);
      stopAnim(); land(); outFly.current?.remove(); outFly.current = null;
      document.body.style.overflow = ov; document.documentElement.style.overscrollBehavior = ob; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      for (const e of inerted.current) e.inert = false; // first, so the photo you opened can take the focus back
      inerted.current = [];
      before?.focus?.({ preventScroll: true }); // no jump: Safari may have left the focus on something far down the page
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per viewer
  useEffect(() => {
    if (!mounted) return; const host = box.current; if (!host) return;
    inerted.current = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== host && !e.inert && !e.classList.contains('phv-fly'));
    for (const e of inerted.current) e.inert = true;
    host.focus();
  }, [mounted]);
  const closeNow = () => {
    if (over.current || !alive.current) return; // closed already (or left by a link): no step back
    const back = pushed.current; if (back) { pushed.current = false; window.history.back(); } shut(false, back);
  };
  const closeImpl = useRef<(pull: boolean) => void>(() => {});
  const unclose = useRef<(() => void) | null>(null); // stops a closing under way: the viewer stays as it was
  /** Close: the photo goes back into its tile when the tile is on the screen; otherwise the viewer fades out. */
  const close = useCallback((pull = false) => closeImpl.current(pull), []);
  // A link in the viewer opens another page: the viewer's own step stays, so Back from that page shows this photo again.
  const leave = () => shut(true);
  // Each photo has its own address while it is shown.
  useEffect(() => {
    if (!pushed.current || end || !p) return; const url = photoUrl(p.id);
    if (url !== window.location.pathname + window.location.search) try { window.history.replaceState({ nfViewer: 1 }, '', url); } catch { /* old browser */ }
  }, [p?.id, end]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- opened by a tap on its tile: the photo grows out of the tile while the viewer fades in (only a fade for less motion)
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current || !mounted || !area || !grow) return; opened.current = true;
    const root = box.current, st = stage.current, slide = curSlide.current; if (!root || !st) return;
    const k0 = Math.min(Math.max(start, 0), n - 1); const el = tile?.(k0) ?? null;
    const tr = el && el.complete && el.naturalWidth ? el.getBoundingClientRect() : null;
    if (!el || !tr || calm() || tr.width < 4 || tr.bottom < 0 || tr.top > window.innerHeight) { root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }); return; }
    const sr = st.getBoundingClientRect(); const sz = dimsOf(photos[k0].url) ?? { w: el.naturalWidth, h: el.naturalHeight };
    const k = Math.min(sr.width / sz.w, sr.height / sz.h); const w = sz.w * k, h = sz.h * k;
    const to = { x: sr.left + (sr.width - w) / 2, y: sr.top + (sr.height - h) / 2, w, h };
    const f = flyer(el.currentSrc || el.src, to); const ms = 280;
    const a1 = f.animate([coverAt(to, tr), WHOLE], { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' });
    const a2 = root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms * 0.8, easing: 'ease-out' });
    if (slide) slide.style.visibility = 'hidden';
    fly.current = { el: f, anims: [a1, a2], timer: window.setTimeout(land, ms + 400), hid: slide };
    a1.finished.then(land, () => {});
  }, [mounted, area]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (closing.current) { if (!e.metaKey && !e.ctrlKey && !e.altKey) e.preventDefault(); return; } // closing: Tab, Enter, Space do nothing
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select')) return;
      still();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab' && box.current) { // Tab goes round inside the viewer
        const f = [...box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null && !x.closest('[inert]'));
        if (!f.length) return; const first = f[0], last = f[f.length - 1]; const at = document.activeElement;
        if (e.shiftKey && (at === first || at === box.current || !box.current.contains(at))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (at === last || !box.current.contains(at))) { e.preventDefault(); first.focus(); }
      }
      else if (e.key.startsWith('Arrow') && vRef.current.s > 1.02 && !end) { // zoomed in: the arrows move around the photo (Shift: further)
        e.preventDefault(); const step = e.shiftKey ? 240 : 60;
        const dx = e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0, dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
        setV((cur) => clamp({ ...cur, x: cur.x + dx, y: cur.y + dy }));
      }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); rest(); go(iRef.current + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); rest(); go(iRef.current - 1); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(n - 1); }
      else if (end) return;
      else if (e.key === '+' || e.key === '=') zoomAt(vRef.current.s * 1.5);
      else if (e.key === '-' || e.key === '_') zoomAt(vRef.current.s / 1.5);
      else if (e.key === '0') setV(FIT);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [i, n, end, go, zoomAt, close, clamp]); // eslint-disable-line react-hooks/exhaustive-deps

  // the full photo did not load while the screen copy shows: try it again quietly (twice, two seconds apart)
  useEffect(() => {
    if (!p || !broke || !wantFull || !loaded || loadedFull || fTries >= 2) return;
    const id = window.setTimeout(() => setFullRetry({ id: p.id, n: fTries + 1 }), 2000); return () => window.clearTimeout(id);
  }, [p, broke, wantFull, loaded, loadedFull, fTries]);

  // ---- the photo after next loads in the background too (the ones right before and after are already in the row),
  // in the copy it will be shown in
  useEffect(() => {
    if (!area) return; const q = photos[i + 2]; if (!q) return;
    const m = mediumOf(q.url); const im = new Image(); im.src = m && !fullOf[q.id] && !sharpFull(q, 1) ? m : q.url;
  }, [i, photos, area, sharpFull]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- wheel zoom (the page itself does not scroll under the viewer)
  useEffect(() => {
    const st = stage.current; if (!st) return;
    const onWheel = (e: WheelEvent) => {
      if (endRef.current) return; // the end card scrolls as usual
      e.preventDefault(); const r = st.getBoundingClientRect();
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
      zoomAt(vRef.current.s * k, e.clientX - r.left, e.clientY - r.top);
    };
    st.addEventListener('wheel', onWheel, { passive: false }); return () => st.removeEventListener('wheel', onWheel);
  }, [zoomAt, mounted]);
  useEffect(() => { const onR = () => setV((cur) => clamp(cur)); window.addEventListener('resize', onR); return () => window.removeEventListener('resize', onR); }, [clamp]);
  // the photo has loaded and its real size is known: a zoom made before that is kept inside the photo
  useEffect(() => { setV((cur) => clamp(cur)); }, [nat?.w, nat?.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- pointers on the photo: one finger swipes to the next photo (the photo follows it), pulls down to close or up for
  // the details; when zoomed it moves around the photo (and glides on after a flick); two fingers zoom; taps.
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  type Gesture = { x0: number; y0: number; moved: boolean; pinch?: { d: number; s: number }; t0: number;
    /** '' until the finger has moved SLOP px; 'x' slides the row; 'y' pulls the photo; 'none': a mouse moved up or down */
    axis: '' | 'x' | 'y' | 'none'; bx: number; touch: boolean; zoomed: boolean; pts: { t: number; x: number; y: number }[];
    /** the touch stopped a row that was still sliding, or a glide: it is not a tap */
    caught: '' | 'row' | 'glide' };
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const tapZoomed = useRef(0); // some phones also send a double-click after a double tap: don't zoom back out
  // A single tap waits a moment: a second tap within DOUBLE ms makes it a double tap (zoom) instead.
  // The wait is a little longer than the double-tap window, so a double tap never also hides the details.
  const tapTimer = useRef<number | null>(null);
  const focusRef = useRef(focus); focusRef.current = focus;
  const tapFired = useRef<{ t: number; prev: boolean } | null>(null); // a slow double-click: undo the single click it started with
  const cancelTap = () => { if (tapTimer.current) { window.clearTimeout(tapTimer.current); tapTimer.current = null; } };
  const singleTap = () => {
    cancelTap(); if (endRef.current) return; const at = Date.now();
    tapTimer.current = window.setTimeout(() => { tapTimer.current = null; const prev = focusRef.current; tapFired.current = { t: at, prev }; setFocus(!prev); }, DOUBLE + 40);
  };
  // a double-click slower than DOUBLE (the computer's own setting can be up to ~500 ms): put the details back as they were
  const undoTap = () => { const f = tapFired.current; tapFired.current = null; if (f && Date.now() - f.t < 550) setFocus(f.prev); };
  useEffect(() => () => cancelTap(), []);
  useEffect(() => { cancelTap(); lastTap.current = null; tapFired.current = null; }, [i]); // another photo: no tap carries over
  // the stage changes size when the details hide or show: keep the zoomed photo inside it
  useEffect(() => { setV((cur) => clamp(cur)); }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const d = descRef.current; if (!d) { setCut(false); return; } if (more) return;
    const check = () => setCut(d.scrollHeight > d.clientHeight + 1); check();
    window.addEventListener('resize', check); return () => window.removeEventListener('resize', check);
  }, [i, more, focus, mounted]);
  // Another photo: its details start at the top, not where the last photo's were scrolled to.
  const infoBox = useRef<HTMLDivElement>(null); const bodyBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (infoBox.current) infoBox.current.scrollTop = 0; if (bodyBox.current) bodyBox.current.scrollTop = 0; }, [i]);
  // "Why?" in the big-photo bar shows the details: move keyboard focus to the license note
  const licNote = useRef<HTMLDivElement>(null); const toLicNote = useRef(false);
  useEffect(() => { if (!focus && toLicNote.current) { toLicNote.current = false; licNote.current?.focus(); } }, [focus]);
  const [panning, setPanning] = useState(false);
  const local = (e: { clientX: number; clientY: number }) => { const r = stage.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // The click that may follow a swipe (a mouse let go over a button) does nothing; the next press of a button works as usual.
  const swiped = useRef(0);
  const hasInfoNow = () => Boolean(askSlug || paused) || photos.some((q) => detailsOf(q).any);
  const hasMiniNow = () => Boolean(askSlug || paused) || photos.some((q) => detailsOf(q).head);
  /** A slide or a pull given up (a second finger, or the system took the touch): back in place. */
  const unswipe = (g: Gesture | null, now = false) => {
    const from = trackX.current;
    if (from) { if (now || calm()) setTrack(0); else run('track', 200, (k) => setTrack(from * (1 - k))); }
    if (g?.axis === 'y') springDrop(now);
  };
  const springDrop = (now = false) => {
    const { x, y } = drop.current; if (!x && !y) { setDropping(false); return; }
    if (now || calm()) { setDrop(0, 0); setDropping(false); return; }
    run('drop', 200, (k) => setDrop(x * (1 - k), y * (1 - k)), () => setDropping(false));
  };
  /** On to the photo before (-1) or after (1): it is the one shown from now on (its counter, details and buttons too),
   *  and the row goes on from where the finger left it, at about the finger's speed, until that photo is in place. */
  const commit = (dir: 1 | -1, vx: number) => {
    const W = stage.current?.clientWidth ?? 0, P = W + GAP, x = trackX.current; const to = () => flushSync(() => go(iRef.current + dir));
    const ms = (d: number) => Math.min(320, Math.max(160, (Math.abs(d) / Math.max(Math.abs(vx), 1)) * 1.6));
    // To or from the end card the details under (or beside) the photo come or go, so the photo area changes size: no slide
    const relayout = (endRef.current || iRef.current + dir >= n) && (focusRef.current ? hasMiniNow() : hasInfoNow());
    if (!W || calm() || relayout) { to(); return; }
    // A second swipe while the photo before is still partly in view: the row slides on as it is, then the photo is shown
    // (switching first would take the photo still in view out of the row)
    if (x * dir > GAP) { run('track', ms(P + x * dir), (k) => setTrack(x - dir * (P + x * dir) * k), to); return; }
    const from = x + dir * P; to(); setTrack(from); run('track', ms(from), (k) => setTrack(from * (1 - k)));
  };
  /** A flick while zoomed: the photo glides on and slows down, stopping at its edges. */
  const glide = (vx: number, vy: number) => {
    if (Math.hypot(vx, vy) < 0.3 || calm()) return; // less motion: the photo stops with the finger
    stopAnim(); const a = { raf: 0, kind: 'glide' as const }; anim.current = a; let last = performance.now();
    const tick = (now: number) => {
      if (anim.current !== a) return; const dt = Math.min(34, now - last); last = now; const sx = vx * dt, sy = vy * dt;
      setV((c) => { const want = { s: c.s, x: c.x + sx, y: c.y + sy }; const got = clamp(want); if (got.x !== want.x) vx = 0; if (got.y !== want.y) vy = 0; return got; });
      const f = Math.pow(0.995, dt); vx *= f; vy *= f;
      if (Math.hypot(vx, vy) < 0.02) { anim.current = null; return; }
      a.raf = requestAnimationFrame(tick);
    };
    a.raf = requestAnimationFrame(tick);
  };
  /** Before a zoom: a slide under way ends, and a finger or mouse still holding the row (or pulling the photo down) lets go
   *  of it and moves the zoomed photo instead. True when the photo changed: then that press only ended the slide. */
  const unhold = () => {
    const g = gesture.current;
    if (g && !g.pinch) {
      if (g.axis === 'x' || g.axis === 'y' || g.caught === 'row') { unswipe(g, true); setDropping(false); }
      g.axis = ''; g.caught = ''; g.zoomed = true; g.moved = true; // it moves the zoomed photo now, and it is not a tap
    }
    return rest();
  };
  const onDown = (e: React.PointerEvent) => {
    swiped.current = 0;
    // Buttons and links work as usual. On the end card they fill the middle of the screen, so a swipe may also start on them.
    const ctl = (e.target as HTMLElement).closest('button,a'); if (ctl && !(endRef.current && ctl.closest('.phv-endcard'))) return;
    if (closing.current) return;
    setTouchHint(false); // the first touch: the hint has done its job
    cancelTap(); // a new touch: the tap before it does not hide the details in the middle of a pinch or drag
    land(); // the photo that grew out of its tile is in place at once
    // A row still sliding is caught where it is; a pulled photo still springing back is put in place; a glide stops.
    const was = anim.current?.kind; if (was === 'drop') { stopAnim(); setDrop(0, 0); setDropping(false); } else if (was) stopAnim();
    if (!ctl) stage.current?.setPointerCapture(e.pointerId);
    else { // no capture here (it would take the click from the button): the gesture still ends if the mouse is let go elsewhere
      const id = e.pointerId;
      const end = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return; window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
        if (ptrs.current.delete(id) && ptrs.current.size === 0) { const g = gesture.current; gesture.current = null; setPanning(false); unswipe(g); }
      };
      window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    }
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) lastTap.current = null;
    const s0 = vRef.current.s;
    if (ptrs.current.size === 1) {
      if (s0 > 1 && s0 <= 1.02) setV(FIT); // just above "whole photo": it counts as the whole photo
      gesture.current = { x0: e.clientX, y0: e.clientY, moved: false, t0: Date.now(), axis: '', bx: trackX.current, touch: e.pointerType !== 'mouse', zoomed: s0 > 1.02, pts: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
        caught: was === 'track' ? 'row' : was === 'glide' ? 'glide' : '' };
    }
    if (ptrs.current.size === 2) { // a second finger: a slide or a pull gives way to the pinch
      const g = gesture.current; unswipe(g, true); setDropping(false); const [a, b] = [...ptrs.current.values()];
      gesture.current = { ...(g ?? { x0: 0, y0: 0, t0: 0, bx: 0, touch: true, zoomed: false, pts: [] }), axis: '', moved: true, caught: '', pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), s: s0 } };
    }
    if (s0 > 1.02) setPanning(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = ptrs.current.get(e.pointerId); if (!prev) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current; if (!g) return;
    if (ptrs.current.size >= 2 && g.pinch) {
      const [a, b] = [...ptrs.current.values()]; const r = stage.current!.getBoundingClientRect();
      zoomAt(g.pinch.s * (Math.hypot(a.x - b.x, a.y - b.y) / g.pinch.d), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      return;
    }
    g.pts.push({ t: e.timeStamp, x: e.clientX, y: e.clientY }); if (g.pts.length > 8) g.pts.shift();
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (Math.hypot(dx, dy) > 6) { g.moved = true; lastTap.current = null; }
    // zoomed in (or after a pinch): the finger moves around the photo, it never changes photo or closes
    if (g.zoomed || g.pinch) { if (vRef.current.s > 1) setV((cur) => clamp({ ...cur, x: cur.x + e.clientX - prev.x, y: cur.y + e.clientY - prev.y })); return; }
    if (!g.axis) {
      const row = g.caught === 'row'; if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP && !row) return;
      g.axis = row || Math.abs(dx) >= Math.abs(dy) ? 'x' : g.touch && !endRef.current ? 'y' : 'none';
      if (g.axis === 'y') setDropping(true);
    }
    const st = stage.current; if (!st) return;
    if (g.axis === 'x') { // the row follows the finger; where there is no photo it gives less and less
      const W = st.clientWidth, x = g.bx + dx; const can = x > 0 ? iRef.current > 0 : n > 1 && iRef.current < n;
      setTrack(can ? Math.max(-(W + GAP), Math.min(W + GAP, x)) : rubber(x, W));
    } else if (g.axis === 'y') setDrop(dy > 0 ? dx : 0, dy > 0 ? dy : rubber(dy, st.clientHeight)); // down: the photo follows the finger
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current; ptrs.current.delete(e.pointerId);
    if (ptrs.current.size > 0) return;
    setPanning(false); gesture.current = null; if (!g) return;
    if (vRef.current.s > 1 && vRef.current.s <= 1.02) setV(FIT); // just above "whole photo": snap back, so a drag is clearly a swipe
    const sp = speedOf(g.pts, e.timeStamp); const st = stage.current;
    if (g.caught === 'row' && (g.zoomed || g.pinch)) unswipe(g); // (cannot happen: a zoom ends the slide first) the row back in place
    else if (g.axis === 'x' || (g.caught === 'row' && !g.axis)) { // each swipe is one photo on; a row only stopped by a touch settles on the photo most in view
      if (g.axis === 'x' && g.moved) swiped.current = Date.now(); const x = trackX.current, W = st?.clientWidth ?? 0, dx = e.clientX - g.x0;
      const fl = sp.vx < -0.35 ? 1 : sp.vx > 0.35 ? -1 : 0; // a quick flick: on to the next photo (1) or back (-1)
      const way = dx < -20 ? 1 : dx > 20 ? -1 : 0; // the way the finger went
      const dir = fl && fl === way ? fl // a flick the way the finger went: one photo that way
        : fl && way ? (fl === 1 ? (x < 0 ? 1 : 0) : x > 0 ? -1 : 0) // a flick back: the photo on that side, if it is in view
        : Math.abs(dx) > W / 3 ? (dx < 0 ? 1 : -1) // dragged past a third of the screen
        : x < -(W + GAP) / 2 ? 1 : x > (W + GAP) / 2 ? -1 : 0; // otherwise the photo most in view
      if (dir === 1 && n > 1 && iRef.current < n) commit(1, sp.vx); else if (dir === -1 && iRef.current > 0) commit(-1, sp.vx); else unswipe(g);
      return;
    }
    if (g.axis === 'y') { // pulled down far enough (or quickly): close; pushed up while the details are hidden: show them
      swiped.current = Date.now(); const dy = e.clientY - g.y0, H = st?.clientHeight ?? 1;
      if (dy > 0 && (dy > Math.max(80, H * 0.2) || (sp.vy > 0.45 && dy > 30))) { close(true); return; }
      if (dy < 0 && focusRef.current && hasInfoNow() && (dy < -50 || (sp.vy < -0.35 && dy < -20))) setFocus(false);
      springDrop(); return;
    }
    if (g.axis === 'none') return;
    if (g.zoomed && !g.pinch && g.touch && vRef.current.s > 1.02) glide(sp.vx, sp.vy);
    if (g.moved || g.pinch) { lastTap.current = null; return; }
    if (g.caught) return; // a touch that only stopped a glide is not a tap
    if (e.pointerType !== 'mouse') { // double tap zooms, a single tap makes the photo big
      const now = Date.now(); const lt = lastTap.current;
      if (lt && now - lt.t < DOUBLE && Math.hypot(lt.x - e.clientX, lt.y - e.clientY) < 30) { lastTap.current = null; tapZoomed.current = now; cancelTap(); toggleZoom(local(e)); }
      else { lastTap.current = { t: now, x: e.clientX, y: e.clientY }; singleTap(); }
    } else if (e.button === 0) singleTap(); // a double-click cancels it and zooms instead
  };
  // The system took the touch away (a call, a system gesture): forget it, it is not a tap; a slide or pull goes back.
  const onCancel = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId); lastTap.current = null;
    if (ptrs.current.size === 0) { const g = gesture.current; setPanning(false); gesture.current = null; unswipe(g); }
  };
  const toggleZoom = (pt?: { x: number; y: number }) => { if (endRef.current) return; still(); if (vRef.current.s > 1.05) setV(FIT); else zoomAt(Math.max(2.5, Math.min(maxS(), 1 / fitK())), pt?.x, pt?.y); };

  const toggleFs = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); else box.current?.requestFullscreen?.().catch(() => {}); };
  const canFs = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const oneToOne = () => { still(); if (unhold()) return; const k = fitK(); if (p) setFullOf((o) => (o[p.id] ? o : { ...o, [p.id]: true })); setV((cur) => (Math.abs(cur.s - 1 / k) < 0.05 ? FIT : clamp({ s: Math.max(1, 1 / k), x: 0, y: 0 }))); };

  closeImpl.current = (pull) => {
    if (closing.current || over.current) return; closing.current = true;
    if (gesture.current) { gesture.current = null; ptrs.current.clear(); setPanning(false); } // a drag still under way: it is over
    cancelTap(); if (pull) { stopAnim(); land(); setTrack(0); } else settle();
    const root = box.current, st = stage.current, slide = curSlide.current;
    if (!root || !st) { closeNow(); return; }
    root.style.pointerEvents = 'none'; // nothing can be pressed while it closes; nor with the keys:
    if (document.activeElement !== root && root.contains(document.activeElement)) root.focus({ preventScroll: true });
    let done = false; const anims: Animation[] = []; let hid: HTMLElement | null = null;
    const finish = () => { if (done) return; done = true; unclose.current = null; outFly.current?.remove(); outFly.current = null; closeNow(); };
    unclose.current = () => {
      if (done) return; done = true; unclose.current = null; window.clearTimeout(closeTimer.current);
      for (const a of anims) a.cancel(); outFly.current?.remove(); outFly.current = null; if (hid) hid.style.visibility = '';
      root.style.pointerEvents = ''; closing.current = false; settle();
    };
    const fade = (ms: number) => { const a = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' }); anims.push(a); a.finished.then(finish, () => {}); closeTimer.current = window.setTimeout(finish, ms + 250); };
    if (calm() || document.fullscreenElement) { fade(calm() ? 150 : 220); return; }
    // The photo shrinks back into its own tile when that tile is on the screen (clear of the page's top and bottom bars).
    const at = Math.min(iRef.current, n - 1); const el = !endRef.current && vRef.current.s <= 1.02 ? tile?.(at) ?? null : null;
    const tr = el && el.complete && el.naturalWidth ? el.getBoundingClientRect() : null; const mid = tr ? tr.top + tr.height / 2 : -1;
    const sz = nat ?? (el?.naturalWidth ? { w: el.naturalWidth, h: el.naturalHeight } : null);
    const src = slide ? [...slide.querySelectorAll('img')].filter((x) => x.complete && x.naturalWidth > 0 && x.style.opacity !== '0').pop()?.currentSrc : '';
    if (!tr || !sz || !src || !slide || tr.width < 4 || mid < 72 || mid > window.innerHeight - 110 || tr.right < 0 || tr.left > window.innerWidth) {
      if (pull) { const { x, y } = drop.current; const H = st.clientHeight; run('drop', 220, (k) => setDrop(x, y + H * 0.3 * k)); } // a pulled photo goes on down
      fade(220); return;
    }
    const sr = st.getBoundingClientRect(); const k = Math.min(sr.width / sz.w, sr.height / sz.h);
    const { x: dx, y: dy } = drop.current; const sc = 1 - 0.3 * pulled(dy); const w = sz.w * k * sc, h = sz.h * k * sc;
    const from = { x: sr.left + sr.width / 2 + dx - w / 2, y: sr.top + sr.height / 2 + dy - h / 2, w, h };
    const f = flyer(src, from); outFly.current = f; slide.style.visibility = 'hidden'; hid = slide; const ms = 260;
    const a = f.animate([WHOLE, coverAt(from, tr)], { duration: ms, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
    anims.push(a, root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms * 0.85, easing: 'ease-out', fill: 'forwards' }));
    a.finished.then(finish, () => {}); closeTimer.current = window.setTimeout(finish, ms + 300);
  };

  if (!mounted || !p) return null;
  const svc = p.serviceId ? serviceById(p.serviceId) : null;
  const title = p.title || (svc ? svcName(svc, lang) : '');
  const kind = p.kind === 'before' ? t('Before') : p.kind === 'after' ? t('After') : '';
  const facts = [
    p.city && `📍 ${p.city}`, p.doneMonth && monthLabel(p.doneMonth, lang), p.duration && DURATIONS[p.duration] && `⏱ ${t(DURATIONS[p.duration])}`,
    p.warranty && WARRANTIES[p.warranty] && `🛡 ${t(WARRANTIES[p.warranty])}`, p.permit && `✓ ${t('Permit pulled')}`,
  ].filter(Boolean) as string[];
  const zoomPct = Math.round(v.s * 100);
  const at = Math.min(i, n - 1);
  const alt = [kind, title, p.caption].filter(Boolean).join(' · ') || t('Work photo {n} of {m}', { n: at + 1, m: n });
  // The job needs a CSLB license this pro does not have. A photo with no price is judged like the request form judges it:
  // by the usual price of that kind of job and by the pro's own price for it. "This job costs" is said only of a price
  // the pro set; the usual one is called usual.
  const setPrice = svc ? ownPrices?.[svc.id] : undefined;
  const judged = svc && p.price == null ? setPrice ?? roundPrice(marketMid(svc)) : null;
  const why = askSlug && !licensed ? licenseReason(p, svc) ?? (svc && judged != null && licenseNeeded(svc, judged) ? (setPrice != null ? 'price' : 'usual') : null) : null;
  const noLicense = Boolean(why);
  const askHref = askSlug ? `/book?pro=${encodeURIComponent(askSlug)}&ref=photo:${p.id}${svc ? `&svc=${svc.id}` : ''}` : '';
  // The details panel and the big-photo bar stay for every photo when any photo has them, so the photo keeps its size.
  const own = detailsOf(p); const ask = Boolean(askSlug || paused);
  const hasInfo = ask || photos.some((q) => detailsOf(q).any);
  const hasMini = ask || photos.some((q) => detailsOf(q).head);
  const panel = info && hasInfo && !end; // the details panel is on screen (beside the photo on a wide screen)
  // A screen reader says the number and the job on every move.
  const said = end ? t("That's all {n} photos", { n }) : [t('Photo {n} of {m}', { n: at + 1, m: n }), [kind, title].filter(Boolean).join(' · ')].filter(Boolean).join(': ');
  const withTry = (u: string, k: number) => (k ? `${u}${u.includes('?') ? '&' : '?'}try=${k}` : u);
  const tf = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}?photo=${encodeURIComponent(p.id)}`;
    const text = [title, p.price != null ? usd(p.price) : '', proName].filter(Boolean).join(' · ');
    if (navigator.share) { try { await navigator.share({ title: text || t('Work photos'), url }); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); setToast(t('Link copied')); } catch { setToast(url); }
  };
  /** A photo in the row. The one shown (`on`) has the zoom and its own message when it does not load; the ones before and
   *  after it sit at the whole-photo size, ready to slide in. The same elements stay when a photo slides in, so it does
   *  not load or blink again. */
  const layers = (q: WorkPhoto, on: boolean) => {
    const m = mediumOf(q.url); const tq = triesOf(q), fq = on ? fTries : 0, again = fresh[q.id] ?? 0;
    const wf = !m || Boolean(fullOf[q.id]) || sharpFull(q, on ? v.s : 1); const known = Boolean(area) || !m; // the copy is known
    const lm = Boolean(m && okM[q.id]), lf = Boolean(okF[q.id]);
    const cls = on ? 'phv-img' : 'phv-nimg'; const look = (shown: boolean) => ({ transform: on ? tf : undefined, opacity: shown ? 1 : 0 });
    return <>
      {!lm && !lf && <img key="ph" className={`${cls} phv-ph${crisp === q.id ? ' crisp' : ''}`} src={thumbOf(q.url)} alt="" aria-hidden />}
      {/* the screen-size copy; once the full photo is wanted, a loaded copy stays underneath until the full one is in */}
      {known && m && (!wf || lm) && <img key={`m:${q.id}:${tq}:${again}`} className={cls} src={withTry(m, tq)} alt={on && !wf ? alt : ''} aria-hidden={!on || wf || undefined} draggable={false}
        style={look(lm)}
        ref={(el) => { if (el && el.complete && el.naturalWidth && !okM[q.id]) setOkM((o) => (o[q.id] ? o : { ...o, [q.id]: true })); }}
        onLoad={() => setOkM((o) => (o[q.id] ? o : { ...o, [q.id]: true }))}
        onError={() => { setOkM((o) => omit(o, q.id)); setFullOf((o) => (o[q.id] ? o : { ...o, [q.id]: true })); }} />}
      {known && wf && <img key={`${q.id}:${tq}:${fq}:${again}`} className={cls} src={withTry(q.url, tq + fq)} alt={on ? alt : ''} aria-hidden={!on || undefined} draggable={false}
        style={look(lf)}
        ref={(el) => { if (el && el.complete && el.naturalWidth && !okF[q.id]) setOkF((o) => (o[q.id] ? o : { ...o, [q.id]: { w: el.naturalWidth, h: el.naturalHeight } })); }}
        onLoad={(e) => { const w = e.currentTarget.naturalWidth, h = e.currentTarget.naturalHeight; setOkF((o) => (o[q.id]?.w === w && o[q.id]?.h === h ? o : { ...o, [q.id]: { w, h } })); setFailed((o) => omit(o, q.id)); }}
        onError={() => { setFailed((o) => ({ ...o, [q.id]: `${tq}:${fq}` })); setOkF((o) => omit(o, q.id)); }} />}
    </>;
  };
  // After the last photo: the end, with the main button. Paging does not wrap round to the first photo.
  const endCard = (
    <div className="phv-endcard">
      <b>{t("That's all {n} photos", { n })}</b>
      {askSlug ? <Link className="phv-ask" href={`/book?pro=${encodeURIComponent(askSlug)}`} onNavigate={leave} draggable={false}>{proName ? t('Book {name}', { name: proName }) : t('Ask for a job like this')}</Link>
        : paused ? <p className="phv-off" role="note">{t('This pro is not taking new jobs right now.')}</p> : null}
      <div className="phv-endcard-row">
        <button type="button" className="phv-b" onClick={() => go(0)}>{t('Back to the first photo')}</button>
        <button type="button" className="phv-b" onClick={() => close()}>{t('Close')}</button>
      </div>
    </div>
  );
  // The row: the photo shown first (it loads first), then the one before and the one after it (or the end card).
  const row: { key: string; k: number; q: WorkPhoto | null }[] = [];
  for (const k of [0, -1, 1]) { const j = i + k; if (j >= 0 && j < n) row.push({ key: photos[j].id, k, q: photos[j] }); else if (j === n && n > 1) row.push({ key: 'end', k, q: null }); }

  return createPortal(
    <div ref={box} className={`phv${focus ? ' big' : ''}${panel ? ' panel' : ''}${dropping ? ' dropping' : ''}`} role="dialog" aria-modal="true" aria-label={t('Work photos')} tabIndex={-1}
      onPointerDownCapture={() => { if (touchHint) setTouchHint(false); }}>
      <span className="phv-sr" aria-live="polite">{said}</span>
      <div className="phv-top">
        <span className="phv-count" aria-hidden>{!end && <><span className="phv-c-long">{t('Photo {n} of {m}', { n: at + 1, m: n })}</span><span className="phv-c-short">{at + 1} / {n}</span></>}</span>
        {!end && <>
          <button type="button" className="phv-b" onClick={() => zoomAt(v.s / 1.5)} disabled={v.s <= 1} aria-label={t('Zoom out')} title={t('Zoom out')}>{SVG(I.minus)}</button>
          <button type="button" className="phv-b phv-zoom" onClick={fit} aria-label={t('Fit the photo to the screen')} title={t('Fit the photo to the screen')}>{zoomPct}%</button>
          <button type="button" className="phv-b" onClick={() => zoomAt(v.s * 1.5)} disabled={v.s >= maxS() - 0.01} aria-label={t('Zoom in')} title={t('Zoom in')}>{SVG(I.plus)}</button>
          <button type="button" className="phv-b phv-wide" onClick={oneToOne} aria-label={t('Actual size')} title={t('Actual size')}>1:1</button>
        </>}
        {canFs && <button type="button" className="phv-b phv-wide" onClick={toggleFs} aria-label={t(fs ? 'Exit full screen' : 'Full screen')} title={t(fs ? 'Exit full screen' : 'Full screen')}>{SVG(fs ? I.unfull : I.full)}</button>}
        {!end && <button type="button" className="phv-b" onClick={share} aria-label={t('Share this photo')} title={t('Share this photo')}>{SVG(I.share)}</button>}
        {hasInfo && !end && <button type="button" className="phv-b" onClick={() => setFocus((x) => !x)} aria-pressed={info} aria-label={t('Job details')} title={t('Job details')}>{SVG(I.info)}</button>}
        <button type="button" className="phv-b" onClick={() => close()} aria-label={t('Close')} title={t('Close')}>{SVG(I.close)}</button>
      </div>

      <div ref={stage} className={`phv-stage${v.s > 1 ? ' zoomed' : ''}${panning ? ' panning' : ''}${end ? ' at-end' : ''}`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
        onClickCapture={(e) => { if (swiped.current && Date.now() - swiped.current < 400) { swiped.current = 0; e.preventDefault(); e.stopPropagation(); } }}
        onDoubleClick={(e) => { if ((e.target as HTMLElement).closest('button,a')) return; cancelTap(); if (Date.now() - tapZoomed.current > 700) { undoTap(); toggleZoom(local(e)); } }}>
        <div ref={track} className="phv-track">
          {row.map(({ key, k, q }) => (
            <div key={key} ref={k === 0 ? curSlide : undefined} className={`phv-slide${k === 0 ? ' cur' : ''}`} style={{ left: k ? `calc(${k * 100}% + ${k * GAP}px)` : 0 }}
              aria-hidden={k !== 0 || undefined} inert={k !== 0 || undefined}>
              {!q ? endCard : <>
                {layers(q, k === 0)}
                {k === 0 && broke && wantFull && loaded && !loadedFull && fTries >= 2 && <div className="phv-fail low" role="status"><span>{t('The full-size photo did not load.')}</span>
                  <button type="button" className="phv-b" onClick={() => setFullRetry({ id: p.id, n: fTries + 1 })}>{t('Try again')}</button></div>}
                {k === 0 && broke && !loaded && <div className="phv-fail" role="alert"><span>{t('This photo did not load.')}</span>
                  <button type="button" className="phv-b" onClick={() => { setFullOf((o) => omit(o, p.id)); setRetry({ id: p.id, n: tries + 1 }); }}>{t('Try again')}</button></div>}
              </>}
            </div>
          ))}
        </div>
        {n > 1 && i > 0 && <button type="button" className="phv-nav prev" onClick={() => { rest(); go(iRef.current - 1); }} aria-label={t('Previous photo')}>{SVG(I.prev, 26)}</button>}
        {n > 1 && !end && <button type="button" className="phv-nav next" onClick={() => { rest(); go(iRef.current + 1); }} aria-label={t('Next photo')}>{SVG(I.next, 26)}</button>}
        {v.s <= 1 && !end && !broke && (touchHint
          ? <span className="phv-hint touch" aria-hidden>{t('Tap: bigger photo · double tap or two fingers: zoom · swipe: next photo · pull down: close')}</span>
          : <span className="phv-hint" aria-hidden>{t(focus ? 'Click: show the details · double-click or scroll: zoom' : 'Click: bigger photo · double-click or scroll: zoom')}</span>)}
        {toast && <div className="phv-toast" role="status">{toast}</div>}
      </div>

      {panel && (
        <div className="phv-info" ref={infoBox}>
          <div className="phv-head">
            <div>
              {kind && <span className="phv-kind">{kind}</span>}
              {title && <b className="phv-title">{title}</b>}
            </div>
            {p.price != null && <div className="phv-price"><b>{usd(p.price)}</b><span>{t('job price')}</span></div>}
          </div>
          {/* Title, price and the ask button stay in view; only the details in between scroll. */}
          <div className="phv-body" ref={bodyBox}>
            {!own.any && !ask && <p className="phv-none">{t('No job details for this photo yet.')}</p>}
            {facts.length > 0 && <div className="phv-facts">{facts.map((f) => <span key={f}>{f}</span>)}</div>}
            {p.materials && <p className="phv-mat"><span>{t('Materials')}:</span> {p.materials}</p>}
            {p.caption && <p ref={descRef} className={`phv-desc${more ? ' open' : ''}`}>{p.caption}</p>}
            {p.caption && (cut || more) && <button type="button" className="phv-more" onClick={() => setMore((x) => !x)}>{t(more ? 'Show less' : 'Read more')}</button>}
            {svc && <div className="phv-links">
              {/* The usual price is nobody's offer: it stays on the job's own page, not beside a pro's work as a number. */}
              <Link href={`/services/${svc.id}`} onNavigate={leave}>{t('What this job usually costs')} →</Link>
            </div>}
          </div>
          {/* California: a job of $1,000+ or with a permit needs a CSLB license; such a photo of an unlicensed pro cannot be booked from here. */}
          {askSlug && (noLicense
            ? <div className="phv-lic" role="note" ref={licNote} tabIndex={-1}><span>{t(LICENSE_WHY[why!])}</span>
                {svc && <Link href={`/search?svc=${svc.id}&f=lic`} onNavigate={leave}>{t('Find a licensed pro for this job')} →</Link>}</div>
            : <Link className="phv-ask" href={askHref} onNavigate={leave}>{t('Ask for a job like this')}</Link>)}
          {!askSlug && paused && <p className="phv-off" role="note">{t('This pro is not taking new jobs right now.')}</p>}
        </div>
      )}
      {/* Big-photo mode: only what the client needs to decide stays on screen. */}
      {focus && hasMini && !end && (
        <div className="phv-mini">
          <div className="phv-mini-t">{kind && <span className="phv-kind">{kind}</span>}{title && <b>{title}</b>}{p.price != null && <span className="phv-mini-p">{usd(p.price)}</span>}</div>
          {askSlug && (noLicense
            ? <button type="button" className="phv-mini-lic" onClick={() => { toLicNote.current = true; setFocus(false); }}>⚠ {t('Needs a CSLB license')} · {t('Why?')}</button>
            : <Link className="phv-ask" href={askHref} onNavigate={leave}>{t('Ask for a job like this')}</Link>)}
          {!askSlug && paused && <span className="phv-off">{t('This pro is not taking new jobs right now.')}</span>}
        </div>
      )}

      {n > 1 && !focus && <Strip photos={photos} i={i} go={go} t={t} />}
    </div>,
    document.body,
  );
}


/** Thumbnails under the photo. With a mouse: hold and pull left or right — the further you pull, the faster it scrolls.
 *  The end arrows scroll too (hold them to keep going); the wheel scrolls sideways; on a phone it scrolls with a finger. */
function Strip({ photos, i, go, t }: { photos: WorkPhoto[]; i: number; go: (n: number) => void; t: ReturnType<typeof useT> }) {
  const sc = useRef<HTMLDivElement>(null);
  const joy = useRef<{ x0: number; speed: number; moved: boolean; raf: number; last: number } | null>(null);
  const [pull, setPull] = useState<{ x: number; dir: number; level: number } | null>(null);
  const skipClick = useRef(false);

  // Keep the current photo's thumbnail in the middle of the strip.
  const iNow = useRef(i); iNow.current = i;
  const center = (k: number, smooth: boolean) => {
    const s = sc.current; const el = s?.querySelector<HTMLElement>(`[data-i="${k}"]`); if (!s || !el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    s.scrollTo({ left: el.offsetLeft - (s.clientWidth - el.clientWidth) / 2, behavior: smooth && !reduce ? 'smooth' : 'auto' });
  };
  useEffect(() => center(i, true), [i]); // eslint-disable-line react-hooks/exhaustive-deps
  // The strip changes width (it was hidden in a very low window and shows again, or the phone turned):
  // the current thumbnail goes back to the middle at once.
  useEffect(() => {
    const s = sc.current; if (!s || typeof ResizeObserver === 'undefined') return;
    let w = -1;
    const ro = new ResizeObserver(() => { const nw = s.clientWidth; if (nw !== w) { w = nw; if (nw > 0) center(iNow.current, false); } });
    ro.observe(s); return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The wheel scrolls the strip sideways.
  useEffect(() => {
    const s = sc.current; if (!s) return;
    const onWheel = (e: WheelEvent) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); s.scrollLeft += e.deltaY; } };
    s.addEventListener('wheel', onWheel, { passive: false }); return () => s.removeEventListener('wheel', onWheel);
  }, []);

  const speedFor = (off: number) => { const d = Math.max(0, Math.abs(off) - 10); return Math.sign(off) * (d * 7 + d * d * 0.09); }; // px per second
  const loop = (now: number) => {
    const j = joy.current; if (!j || !sc.current) return;
    const dt = Math.min(0.05, (now - j.last) / 1000); j.last = now;
    sc.current.scrollLeft += j.speed * dt; j.raf = requestAnimationFrame(loop);
  };
  const start = (x0: number, speed = 0) => {
    stop(); joy.current = { x0, speed, moved: false, raf: 0, last: performance.now() }; joy.current.raf = requestAnimationFrame(loop);
  };
  const stop = () => { if (joy.current) cancelAnimationFrame(joy.current.raf); joy.current = null; setPull(null); };
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return; // fingers scroll the strip natively
    e.preventDefault(); sc.current?.setPointerCapture(e.pointerId); start(e.clientX);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const j = joy.current; if (!j || e.pointerType !== 'mouse') return;
    const off = e.clientX - j.x0; if (Math.abs(off) > 6) j.moved = true;
    j.speed = speedFor(off);
    const r = sc.current!.getBoundingClientRect();
    const level = Math.abs(j.speed) < 1 ? 0 : Math.abs(j.speed) < 500 ? 1 : Math.abs(j.speed) < 2000 ? 2 : 3;
    setPull({ x: j.x0 - r.left, dir: Math.sign(off), level });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const j = joy.current; if (!j || e.pointerType !== 'mouse') return;
    const moved = j.moved; stop();
    if (!moved) { // a plain click picks the photo under the pointer
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-i]');
      if (el) go(Number(el.dataset.i));
    }
    skipClick.current = true; setTimeout(() => { skipClick.current = false; }, 0);
  };
  // End arrows: a click moves by most of a screen; holding keeps scrolling faster and faster.
  const hold = useRef<{ t: number; raf: number; dir: number; last: number } | null>(null);
  const holdLoop = (now: number) => {
    const h = hold.current; if (!h || !sc.current) return;
    const dt = Math.min(0.05, (now - h.last) / 1000); h.last = now; const held = (now - h.t) / 1000;
    if (held > 0.25) sc.current.scrollLeft += h.dir * (400 + held * 1600) * dt;
    h.raf = requestAnimationFrame(holdLoop);
  };
  const holdStart = (dir: number) => { holdStop(); const now = performance.now(); hold.current = { t: now, raf: requestAnimationFrame(holdLoop), dir, last: now }; };
  /** Stops the held arrow; tells whether it was held long enough to scroll on its own. */
  const holdStop = () => { const h = hold.current; if (h) cancelAnimationFrame(h.raf); hold.current = null; return Boolean(h && performance.now() - h.t > 250); };
  const page = (dir: number) => {
    const s = sc.current; if (!s) return; const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    s.scrollBy({ left: dir * s.clientWidth * 0.8, behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <div className="phv-strip-wrap">
      <EndBtn dir={-1} label={t('Scroll thumbnails left')} start={holdStart} stop={holdStop} page={page} />
      <div className="phv-strip-in">
        <div ref={sc} className={`phv-strip${pull ? ' pulling' : ''}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => stop()}
          title={t('Hold and pull left or right: the further you pull, the faster it scrolls')}>
          {photos.map((q, k) => (
            <button key={q.id} type="button" data-i={k} className="phv-th" aria-current={k === i} aria-label={t('Photo {n} of {m}', { n: k + 1, m: photos.length })}
              onClick={() => { if (!skipClick.current) go(k); }}>
              <img src={thumbOf(q.url)} alt="" loading="lazy" draggable={false} onError={(e) => { if (e.currentTarget.src !== q.url) e.currentTarget.src = q.url; }} />
            </button>
          ))}
        </div>
        {pull && pull.level > 0 && <span className="phv-pull" style={{ left: pull.x }} aria-hidden>{(pull.dir > 0 ? '›' : '‹').repeat(pull.level)}</span>}
      </div>
      <EndBtn dir={1} label={t('Scroll thumbnails right')} start={holdStart} stop={holdStop} page={page} />
      <span className="phv-tip">{t('Hold and pull left or right: the further you pull, the faster it scrolls')}</span>
    </div>
  );
}

function EndBtn({ dir, label, start, stop, page }: { dir: number; label: string; start: (d: number) => void; stop: () => boolean; page: (d: number) => void }) {
  // A click (mouse, finger, keyboard or screen reader) moves the strip by a screen; holding scrolls on its own,
  // and the click that ends a long hold does not move it again. Only the main button counts.
  const held = useRef(false);
  return (
    <button type="button" className="phv-b phv-end" aria-label={label} title={label}
      onPointerDown={(e) => { if (e.button === 0) start(dir); }}
      onPointerUp={() => { held.current = stop(); }}
      onPointerLeave={() => { stop(); }} onPointerCancel={() => { stop(); }}
      onClick={() => { if (held.current) { held.current = false; return; } page(dir); }}>
      {SVG(dir < 0 ? I.prev : I.next, 18)}
    </button>
  );
}
