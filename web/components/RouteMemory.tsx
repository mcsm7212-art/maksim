'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Remembers the pages of this tab, one key per browser history entry, so "Back to results" on a pro page can tell
 * whether the browser's previous entry really is the list of pros (then the browser's Back returns to it with its
 * filters and scroll) or not (a #part link on the page, another site in between, Back and forward): then the link
 * simply opens the list again (navigation checks 19/23, Codex review of the navigation fixes).
 *
 * history.state.nfk = this entry's key; sessionStorage nf_hist = { key: { u: page, p: key of the entry before, y: scroll } };
 * nf_curk = key of the entry shown last (to link a new page load to it); nf_list = the last list of pros of this tab.
 *
 * Scroll on Back and forward: Next.js draws the page of the entry only after the browser has restored the scroll, so the
 * browser restores it on the page being left. When that page is shorter (a pro page on a computer), the list came back
 * higher than the person left it. This keeps each entry's scroll and puts it back once its page is drawn.
 */
export type HistEnt = { u: string; p: string | null; y?: number };
export const LIST_RE = /^\/(search|compare|online|services|near)(\/|$|\?)/;
let cur: string | null = null; let pop = false;
const ys: Record<string, number> = {}; let lastH = 0;
let want: { k: string; y: number; at: number } | null = null;

export function readHist(): Record<string, HistEnt> {
  try { return JSON.parse(sessionStorage.getItem('nf_hist') || '{}') as Record<string, HistEnt>; } catch { return {}; }
}
function saveHist(m: Record<string, HistEnt>, keep: string) {
  const keys = Object.keys(m);
  // Keep the newest 60 entries (and always the current one): enough for any way back from a pro page.
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) if (k !== keep) delete m[k];
  try { sessionStorage.setItem('nf_hist', JSON.stringify(m)); } catch { /* storage full or blocked */ }
}

if (typeof window !== 'undefined' && !(window as unknown as { __nfHist?: boolean }).__nfHist) {
  (window as unknown as { __nfHist?: boolean }).__nfHist = true;
  // Replacing an entry's state (a filter on the list, a refresh after a saved form) keeps it the same entry: keep its
  // key. Next.js later wraps this function with its own, which calls it for every replace.
  const rep = history.replaceState.bind(history);
  history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    try {
      const k = (history.state as { nfk?: string } | null)?.nfk;
      if (k && data && typeof data === 'object' && (data as { nfk?: string }).nfk === undefined) data = { ...(data as object), nfk: k };
    } catch { /* leave the call as it was */ }
    return rep(data, unused, url);
  };
  // Back or forward to an entry of the app: if it has no key (opened before this code), its previous entry is unknown.
  // Its scroll is read now, before the browser restores it against the page being left.
  window.addEventListener('popstate', (e) => {
    const st = e.state as { __NA?: boolean; nfk?: string } | null; if (!st?.__NA) return;
    // Back from a #part link of the same page: the page stays, the browser keeps its scroll, and no page follows.
    const here = location.pathname + (location.search ? `?${new URLSearchParams(location.search)}` : '');
    if (cur && readHist()[cur]?.u === here) return;
    pop = true; want = null;
    const k = st.nfk; const y = k ? ys[k] ?? readHist()[k]?.y : undefined;
    if (k && typeof y === 'number') want = { k, y, at: Date.now() };
  });
  // The scroll of the entry shown (an entry gets its key once its page is drawn, so a new page's scroll to the top is
  // never written to the entry it came from). Not when the page got shorter under the scroll: the next page being drawn
  // (before its entry exists) or a list cut by a filter pulled the scroll up, not the person.
  let tick = 0;
  window.addEventListener('scroll', () => {
    if (tick) return;
    tick = requestAnimationFrame(() => {
      tick = 0; const H = document.documentElement.scrollHeight; const y = Math.round(scrollY);
      const cut = H < lastH - 1 && y >= H - innerHeight - 1; lastH = H;
      const k = (history.state as { nfk?: string } | null)?.nfk; if (k && !cut) ys[k] = y;
    });
  }, { passive: true });
}

/** Puts the scroll back once the page is tall enough (parts of it can still be arriving); the person scrolling wins. */
function restore(y: number) {
  if (Math.abs(scrollY - y) <= 2) return;
  let n = 0; let done = false;
  const quit = () => { done = true; for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown']) removeEventListener(t, quit); };
  for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(t, quit, { passive: true });
  const step = () => {
    if (done) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    if (max >= y - 2 || n++ >= 60) { window.scrollTo(0, Math.min(y, Math.max(0, max))); quit(); return; }
    requestAnimationFrame(step);
  };
  step();
}

export default function RouteMemory() {
  const path = usePathname(); const sp = useSearchParams();
  useEffect(() => {
    const now = path + (sp.size ? `?${sp}` : '');
    try {
      const m = readHist(); const st = history.state as ({ nfk?: string; __NA?: boolean } & Record<string, unknown>) | null;
      let k = st?.nfk;
      if (!k && st?.__NA) {
        k = Math.random().toString(36).slice(2, 10);
        let p: string | null = pop ? null : cur;
        if (cur === null) {
          // First page of this document. A reload keeps its key, so this is a new entry: it follows the last page of this
          // tab only when the browser came from there (a full page load inside the site), not from another site or a new tab.
          const last = sessionStorage.getItem('nf_curk'); let ref = '';
          try { const r = new URL(document.referrer); if (r.origin === location.origin) ref = r.pathname + r.search; } catch { /* no referrer */ }
          p = last && history.length > 1 && m[last]?.u === ref ? last : null;
        }
        history.replaceState({ ...st, nfk: k }, '');
        m[k] = { u: now, p };
      } else if (k) {
        m[k] = { ...m[k], u: now, p: m[k]?.p ?? null };
      }
      // Back or forward to this entry: its scroll (only right after the popstate, never on a later filter change).
      const w = want; want = null;
      if (pop && w && k === w.k && Date.now() - w.at < 5000) restore(w.y);
      pop = false;
      for (const [kk, y] of Object.entries(ys)) { if (m[kk]) m[kk].y = y; else if (kk !== k) delete ys[kk]; }
      lastH = document.documentElement.scrollHeight;
      if (k) { cur = k; sessionStorage.setItem('nf_curk', k); saveHist(m, k); }
      if (LIST_RE.test(now)) sessionStorage.setItem('nf_list', now);
    } catch { /* storage blocked: the back link falls back to "Find other pros" */ }
  }, [path, sp]);
  return null;
}
