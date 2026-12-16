/* eslint-disable @next/next/no-img-element */
'use client';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  /** The pro's prices by job id, as the request form counts them (priceFor): a photo with no price is judged by them */
  ownPrices?: Record<string, number>;
  /** The pro is not taking new jobs right now: a note stands in place of the ask button */
  paused?: boolean;
  /** The pro's name: the end card's button and the text that goes with a shared link */
  proName?: string;
  /** The current step in the browser history is already this viewer's (Back from a page opened from it, or a reload) */
  adopt?: boolean;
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
const FIT: View = { s: 1, x: 0, y: 0 };
const DOUBLE = 300; // ms between two taps or clicks that make a double tap (zoom)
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
 *  drag to look around, arrows and swipe between photos, a strip of thumbnails, and the job details under the photo. */
export default function PhotoViewer({ photos, start, onClose, askSlug, licensed = true, ownPrices, paused = false, proName, adopt = false }: Props) {
  const t = useT(); const lang = useLang();
  const n = photos.length;
  // Paging stops at the ends (no wrap-around). After the last photo comes an end card: "you have seen all the photos".
  const [i, setI] = useState(Math.min(Math.max(start, 0), n - 1));
  const end = n > 1 && i >= n;
  const [v, setV] = useState<View>(FIT);
  // Size of the photo once it has loaded, remembered with its id: a new photo is "not loaded" at once, with no reset step.
  const [ld, setLd] = useState<{ id: string; w: number; h: number } | null>(null);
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
  const [fullFor, setFullFor] = useState('');
  const wantFull = Boolean(p) && (!med || fullFor === p.id || sharpFull(p, v.s));
  useEffect(() => { if (p && med && wantFull && fullFor !== p.id) setFullFor(p.id); }, [p, med, wantFull, fullFor]); // once wanted, it stays
  const pick = Boolean(area) || !med; // the copy is known
  const [ldM, setLdM] = useState(''); // the photo whose screen-size copy has loaded
  const loadedFull = Boolean(p && ld?.id === p.id);
  const loaded = loadedFull || Boolean(p && med && ldM === p.id);
  // The photo's size: the loaded full photo's own; before that, the size in its file name (newer uploads: known at once).
  const dims = useMemo(() => (p ? dimsOf(p.url) : null), [p?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const nat = loadedFull ? ld : dims;
  // A photo that did not load: a message and "Try again" (a fresh request), not an endless blur.
  const [retry, setRetry] = useState({ id: '', n: 0 }); const tries = p && retry.id === p.id ? retry.n : 0;
  // The full photo alone can be tried again (the screen copy stays): its own count, in its address and key.
  const [fullRetry, setFullRetry] = useState({ id: '', n: 0 }); const fTries = p && fullRetry.id === p.id ? fullRetry.n : 0;
  const [failed, setFailed] = useState(''); const broke = Boolean(p) && failed === `${p.id}:${tries}:${fTries}`;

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
  /** Zoom to `s` keeping the screen point (px, py) (relative to the stage's top-left) in place. Not on the end card. */
  const zoomAt = useCallback((s: number, px?: number, py?: number) => {
    const st = stage.current; if (!st || endRef.current) return;
    const cur = vRef.current; const cx = (px ?? st.clientWidth / 2) - st.clientWidth / 2, cy = (py ?? st.clientHeight / 2) - st.clientHeight / 2;
    const s2 = Math.min(Math.max(s, 1), maxS()); const r = s2 / cur.s;
    setV(clamp({ s: s2, x: cx - r * (cx - cur.x), y: cy - r * (cy - cur.y) }));
  }, [clamp, maxS]);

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
    if (k === iRef.current) return; setI(k); setV(FIT); setMore(false);
    setFailed(''); setFullRetry({ id: '', n: 0 }); // a photo that failed is tried afresh when it comes back
  }, [n]);

  // ---- open/close: page scroll locked, phone "back" closes the viewer, focus goes to the last photo looked at.
  const pushed = useRef(false); const closeRef = useRef(onClose); closeRef.current = onClose;
  const shut = useCallback((leave: boolean, back = false) => closeRef.current(Math.min(iRef.current, n - 1), leave, back), [n]);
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
    const onPop = () => { pushed.current = false; shut(false); };
    window.addEventListener('popstate', onPop);
    const onFs = () => setFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('popstate', onPop); document.removeEventListener('fullscreenchange', onFs);
      document.body.style.overflow = ov; document.documentElement.style.overscrollBehavior = ob; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      for (const e of inerted.current) e.inert = false; // first, so the photo you opened can take the focus back
      inerted.current = [];
      before?.focus?.({ preventScroll: true }); // no jump: Safari may have left the focus on something far down the page
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per viewer
  useEffect(() => {
    if (!mounted) return; const host = box.current; if (!host) return;
    inerted.current = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== host && !e.inert);
    for (const e of inerted.current) e.inert = true;
    host.focus();
  }, [mounted]);
  const close = useCallback(() => { const back = pushed.current; if (back) { pushed.current = false; window.history.back(); } shut(false, back); }, [shut]);
  // A link in the viewer opens another page: the viewer's own step stays, so Back from that page shows this photo again.
  const leave = () => shut(true);
  // Each photo has its own address while it is shown.
  useEffect(() => {
    if (!pushed.current || end || !p) return; const url = photoUrl(p.id);
    if (url !== window.location.pathname + window.location.search) try { window.history.replaceState({ nfViewer: 1 }, '', url); } catch { /* old browser */ }
  }, [p?.id, end]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab' && box.current) { // Tab goes round inside the viewer
        const f = [...box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
        if (!f.length) return; const first = f[0], last = f[f.length - 1]; const at = document.activeElement;
        if (e.shiftKey && (at === first || at === box.current || !box.current.contains(at))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (at === last || !box.current.contains(at))) { e.preventDefault(); first.focus(); }
      }
      else if (e.key.startsWith('Arrow') && vRef.current.s > 1.02 && !end) { // zoomed in: the arrows move around the photo (Shift: further)
        e.preventDefault(); const step = e.shiftKey ? 240 : 60;
        const dx = e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0, dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
        setV((cur) => clamp({ ...cur, x: cur.x + dx, y: cur.y + dy }));
      }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(i + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(i - 1); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(n - 1); }
      else if (end) return;
      else if (e.key === '+' || e.key === '=') zoomAt(vRef.current.s * 1.5);
      else if (e.key === '-' || e.key === '_') zoomAt(vRef.current.s / 1.5);
      else if (e.key === '0') setV(FIT);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [i, n, end, go, zoomAt, close, clamp]);

  // the full photo did not load while the screen copy shows: try it again quietly (twice, two seconds apart)
  useEffect(() => {
    if (!p || !broke || !wantFull || !loaded || loadedFull || fTries >= 2) return;
    const id = window.setTimeout(() => setFullRetry({ id: p.id, n: fTries + 1 }), 2000); return () => window.clearTimeout(id);
  }, [p, broke, wantFull, loaded, loadedFull, fTries]);

  // ---- neighbours load in the background, so flipping is instant (in the copy they will be shown in)
  useEffect(() => {
    if (!area) return;
    for (const d of [1, -1, 2]) { const q = photos[i + d]; if (q) { const m = mediumOf(q.url); const im = new Image(); im.src = m && !sharpFull(q, 1) ? m : q.url; } }
  }, [i, photos, area, sharpFull]);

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

  // ---- pointers on the photo: drag to look around when zoomed, two fingers to zoom, swipe to change photo, double tap
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x0: number; y0: number; moved: boolean; pinch?: { d: number; s: number }; t0: number } | null>(null);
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
  const onDown = (e: React.PointerEvent) => {
    swiped.current = 0;
    // Buttons and links work as usual. On the end card they fill the middle of the screen, so a swipe may also start on them.
    const ctl = (e.target as HTMLElement).closest('button,a'); if (ctl && !(endRef.current && ctl.closest('.phv-endcard'))) return;
    setTouchHint(false); // the first touch: the hint has done its job
    cancelTap(); // a new touch: the tap before it does not hide the details in the middle of a pinch or drag
    if (!ctl) stage.current?.setPointerCapture(e.pointerId);
    else { // no capture here (it would take the click from the button): the gesture still ends if the mouse is let go elsewhere
      const id = e.pointerId;
      const end = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return; window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
        if (ptrs.current.delete(id) && ptrs.current.size === 0) { gesture.current = null; setPanning(false); }
      };
      window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    }
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) lastTap.current = null;
    if (ptrs.current.size === 1) gesture.current = { x0: e.clientX, y0: e.clientY, moved: false, t0: Date.now() };
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; gesture.current = { ...(gesture.current ?? { x0: 0, y0: 0, t0: 0 }), moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), s: vRef.current.s } }; }
    if (vRef.current.s > 1) setPanning(true);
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
    if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 6) { g.moved = true; lastTap.current = null; }
    if (vRef.current.s > 1) setV((cur) => clamp({ ...cur, x: cur.x + e.clientX - prev.x, y: cur.y + e.clientY - prev.y }));
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current; ptrs.current.delete(e.pointerId);
    if (ptrs.current.size > 0) return;
    setPanning(false); gesture.current = null; if (!g) return;
    if (vRef.current.s > 1 && vRef.current.s <= 1.02) setV(FIT); // just above "whole photo": snap back, so a drag is clearly a swipe
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.pinch && vRef.current.s <= 1.02 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { swiped.current = Date.now(); go(i + (dx < 0 ? 1 : -1)); return; }
    if (g.moved || g.pinch) { lastTap.current = null; return; }
    if (e.pointerType !== 'mouse') { // double tap zooms, a single tap makes the photo big
      const now = Date.now(); const lt = lastTap.current;
      if (lt && now - lt.t < DOUBLE && Math.hypot(lt.x - e.clientX, lt.y - e.clientY) < 30) { lastTap.current = null; tapZoomed.current = now; cancelTap(); toggleZoom(local(e)); }
      else { lastTap.current = { t: now, x: e.clientX, y: e.clientY }; singleTap(); }
    } else if (e.button === 0) singleTap(); // a double-click cancels it and zooms instead
  };
  // The system took the touch away (a call, a system gesture): forget it, it is not a tap.
  const onCancel = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId); lastTap.current = null;
    if (ptrs.current.size === 0) { setPanning(false); gesture.current = null; }
  };
  const toggleZoom = (pt?: { x: number; y: number }) => { if (endRef.current) return; if (vRef.current.s > 1.05) setV(FIT); else zoomAt(Math.max(2.5, Math.min(maxS(), 1 / fitK())), pt?.x, pt?.y); };

  const toggleFs = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); else box.current?.requestFullscreen?.().catch(() => {}); };
  const canFs = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const oneToOne = () => { const k = fitK(); if (p) setFullFor(p.id); setV((cur) => (Math.abs(cur.s - 1 / k) < 0.05 ? FIT : clamp({ s: Math.max(1, 1 / k), x: 0, y: 0 }))); };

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
  // by the usual price of that kind of job and by the pro's own price for it.
  const ownPrice = svc && p.price == null ? ownPrices?.[svc.id] ?? roundPrice(marketMid(svc)) : null;
  const why = askSlug && !licensed ? licenseReason(p, svc) ?? (svc && ownPrice != null && licenseNeeded(svc, ownPrice) ? 'price' : null) : null;
  const noLicense = Boolean(why);
  const askHref = askSlug ? `/book?pro=${encodeURIComponent(askSlug)}&ref=photo:${p.id}${svc ? `&svc=${svc.id}` : ''}` : '';
  // The details panel and the big-photo bar stay for every photo when any photo has them, so the photo keeps its size.
  const own = detailsOf(p); const ask = Boolean(askSlug || paused);
  const hasInfo = ask || photos.some((q) => detailsOf(q).any);
  const hasMini = ask || photos.some((q) => detailsOf(q).head);
  const panel = info && hasInfo && !end; // the details panel is on screen (beside the photo on a wide screen)
  // A screen reader says the number and the job on every move.
  const said = end ? t("That's all {n} photos", { n }) : [t('Photo {n} of {m}', { n: at + 1, m: n }), [kind, title].filter(Boolean).join(' · ')].filter(Boolean).join(': ');
  const withTry = (u: string, k = tries) => (k ? `${u}${u.includes('?') ? '&' : '?'}try=${k}` : u);
  const tf = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}?photo=${encodeURIComponent(p.id)}`;
    const text = [title, p.price != null ? usd(p.price) : '', proName].filter(Boolean).join(' · ');
    if (navigator.share) { try { await navigator.share({ title: text || t('Work photos'), url }); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); setToast(t('Link copied')); } catch { setToast(url); }
  };

  return createPortal(
    <div ref={box} className={`phv${focus ? ' big' : ''}${panel ? ' panel' : ''}`} role="dialog" aria-modal="true" aria-label={t('Work photos')} tabIndex={-1}
      onPointerDownCapture={() => { if (touchHint) setTouchHint(false); }}>
      <span className="phv-sr" aria-live="polite">{said}</span>
      <div className="phv-top">
        <span className="phv-count" aria-hidden>{!end && <><span className="phv-c-long">{t('Photo {n} of {m}', { n: at + 1, m: n })}</span><span className="phv-c-short">{at + 1} / {n}</span></>}</span>
        {!end && <>
          <button type="button" className="phv-b" onClick={() => zoomAt(v.s / 1.5)} disabled={v.s <= 1} aria-label={t('Zoom out')} title={t('Zoom out')}>{SVG(I.minus)}</button>
          <button type="button" className="phv-b phv-zoom" onClick={() => setV(FIT)} aria-label={t('Fit the photo to the screen')} title={t('Fit the photo to the screen')}>{zoomPct}%</button>
          <button type="button" className="phv-b" onClick={() => zoomAt(v.s * 1.5)} disabled={v.s >= maxS() - 0.01} aria-label={t('Zoom in')} title={t('Zoom in')}>{SVG(I.plus)}</button>
          <button type="button" className="phv-b phv-wide" onClick={oneToOne} aria-label={t('Actual size')} title={t('Actual size')}>1:1</button>
        </>}
        {canFs && <button type="button" className="phv-b phv-wide" onClick={toggleFs} aria-label={t(fs ? 'Exit full screen' : 'Full screen')} title={t(fs ? 'Exit full screen' : 'Full screen')}>{SVG(fs ? I.unfull : I.full)}</button>}
        {!end && <button type="button" className="phv-b" onClick={share} aria-label={t('Share this photo')} title={t('Share this photo')}>{SVG(I.share)}</button>}
        {hasInfo && !end && <button type="button" className="phv-b" onClick={() => setFocus((x) => !x)} aria-pressed={info} aria-label={t('Job details')} title={t('Job details')}>{SVG(I.info)}</button>}
        <button type="button" className="phv-b" onClick={close} aria-label={t('Close')} title={t('Close')}>{SVG(I.close)}</button>
      </div>

      <div ref={stage} className={`phv-stage${v.s > 1 ? ' zoomed' : ''}${panning ? ' panning' : ''}${end ? ' at-end' : ''}`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
        onClickCapture={(e) => { if (swiped.current && Date.now() - swiped.current < 400) { swiped.current = 0; e.preventDefault(); e.stopPropagation(); } }}
        onDoubleClick={(e) => { if ((e.target as HTMLElement).closest('button,a')) return; cancelTap(); if (Date.now() - tapZoomed.current > 700) { undoTap(); toggleZoom(local(e)); } }}>
        {end ? (
          // After the last photo: the end, with the main button. Paging does not wrap round to the first photo.
          <div className="phv-endcard">
            <b>{t("That's all {n} photos", { n })}</b>
            {askSlug ? <Link className="phv-ask" href={`/book?pro=${encodeURIComponent(askSlug)}`} onNavigate={leave} draggable={false}>{proName ? t('Book {name}', { name: proName }) : t('Ask for a job like this')}</Link>
              : paused ? <p className="phv-off" role="note">{t('This pro is not taking new jobs right now.')}</p> : null}
            <div className="phv-endcard-row">
              <button type="button" className="phv-b" onClick={() => go(0)}>{t('Back to the first photo')}</button>
              <button type="button" className="phv-b" onClick={close}>{t('Close')}</button>
            </div>
          </div>
        ) : <>
          {!loaded && <img className="phv-img phv-ph" src={thumbOf(p.url)} alt="" aria-hidden />}
          {/* the screen-size copy; once the full photo is wanted, a loaded copy stays underneath until the full one is in */}
          {pick && med && (!wantFull || ldM === p.id) && <img key={`m:${p.id}:${tries}`} className="phv-img" src={withTry(med)} alt={wantFull ? '' : alt} aria-hidden={wantFull || undefined} draggable={false}
            style={{ transform: tf, opacity: ldM === p.id ? 1 : 0 }}
            ref={(el) => { if (el && el.complete && el.naturalWidth && ldM !== p.id) setLdM(p.id); }}
            onLoad={() => setLdM(p.id)}
            onError={() => { setLdM((cur) => (cur === p.id ? '' : cur)); setFullFor(p.id); }} />}
          {pick && wantFull && <img key={`${p.id}:${tries}:${fTries}`} className="phv-img" src={withTry(p.url, tries + fTries)} alt={alt} draggable={false}
            style={{ transform: tf, opacity: loadedFull ? 1 : 0 }}
            ref={(el) => { if (el && el.complete && el.naturalWidth && ld?.id !== p.id) setLd({ id: p.id, w: el.naturalWidth, h: el.naturalHeight }); }}
            onLoad={(e) => { setLd({ id: p.id, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }); setFailed((f) => (f.startsWith(`${p.id}:`) ? '' : f)); }}
            onError={() => { setFailed(`${p.id}:${tries}:${fTries}`); setLd((cur) => (cur?.id === p.id ? null : cur)); }} />}
          {broke && wantFull && loaded && !loadedFull && fTries >= 2 && <div className="phv-fail low" role="status"><span>{t('The full-size photo did not load.')}</span>
            <button type="button" className="phv-b" onClick={() => setFullRetry({ id: p.id, n: fTries + 1 })}>{t('Try again')}</button></div>}
          {broke && !loaded && <div className="phv-fail" role="alert"><span>{t('This photo did not load.')}</span>
            <button type="button" className="phv-b" onClick={() => { setFullFor(''); setRetry({ id: p.id, n: tries + 1 }); }}>{t('Try again')}</button></div>}
        </>}
        {n > 1 && i > 0 && <button type="button" className="phv-nav prev" onClick={() => go(i - 1)} aria-label={t('Previous photo')}>{SVG(I.prev, 26)}</button>}
        {n > 1 && !end && <button type="button" className="phv-nav next" onClick={() => go(i + 1)} aria-label={t('Next photo')}>{SVG(I.next, 26)}</button>}
        {v.s <= 1 && !end && !broke && (touchHint
          ? <span className="phv-hint touch" aria-hidden>{t('Tap: bigger photo · double tap or two fingers: zoom · swipe: next photo')}</span>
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
            {p.caption && (cut || more) && <button type="button" className="phv-more" onClick={() => setMore((x) => !x)}>{t(more ? 'Show less' : 'Show more')}</button>}
            {svc && <div className="phv-links">
              <Link href={`/services/${svc.id}`} onNavigate={leave}>{t('Typical Bay Area price for this job')}: {usd(svc.lo)}–{usd(svc.hi)} →</Link>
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
