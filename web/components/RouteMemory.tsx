'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Remembers the pages of this tab, one key per browser history entry, so "Back to results" on a pro page or a company
 * page can tell whether the browser's previous entry really is the list of pros (then the browser's Back returns to it
 * with its filters and scroll) or not (a #part link on the page, another site in between, Back and forward): then the
 * link simply opens the list again (navigation checks 19/23, Codex review of the navigation fixes).
 *
 * history.state.nfk = this entry's key; sessionStorage nf_hist = { key: { u: page, p: key of the entry before, y: scroll,
 * i: the entry's place in the tab's history } }; nf_curk = key of the entry shown last (to link a new page load to it);
 * nf_list = the last list of pros of this tab.
 *
 * i is known for an entry made by opening a page (it is the newest entry then: history.length - 1). Entries without a key
 * between two pages (a #part link followed on the page) are counted by the difference of the two places, so Back to
 * results goes back the right number of entries (navigation review 2). Browsers keep about 50 entries per tab and drop
 * the oldest after that, which shifts every place: from then on the link opens the list instead (nf_hcap).
 *
 * Scroll on Back and forward: Next.js draws the page of the entry only after the browser has restored the scroll, so the
 * browser restores it on the page being left. When that page is shorter (a pro page on a computer), the list came back
 * higher than the person left it. This keeps each entry's scroll and puts a list's scroll back once its page is drawn.
 */
export type HistEnt = { u: string; p: string | null; y?: number; i?: number };
/** The lists a pro page or a company page is opened from (the list of companies is one of them). */
export const LIST_RE = /^\/(search|compare|online|services|near|companies)(\/|$|\?)/;
export const HIST_CAP = 48;
let cur: string | null = null; let pop = false;
const ys: Record<string, number> = {}; let lastH = 0;
let want: { k: string; y: number; at: number } | null = null;
let stopRestore: (() => void) | null = null;
const keyNow = () => (history.state as { nfk?: string } | null)?.nfk;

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
    stopRestore?.();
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
      const k = keyNow(); if (k && !cut) ys[k] = y;
    });
  }, { passive: true });
  // Leaving the document (a full page load, closing the tab): the latest scroll of each entry is saved too, so a return
  // without the browser's page cache still finds it.
  window.addEventListener('pagehide', () => {
    const m = readHist(); let changed = false;
    for (const [kk, y] of Object.entries(ys)) if (m[kk] && m[kk].y !== y) { m[kk].y = y; changed = true; }
    if (changed) { try { sessionStorage.setItem('nf_hist', JSON.stringify(m)); } catch { /* storage full or blocked */ } }
  });
}

/** Puts a list's scroll back once the page is tall enough (parts of it can still be arriving). It stops when the person
 *  scrolls, when another entry is shown (Back, then Forward at once) and when another restore starts. */
function restore(y: number, k: string) {
  stopRestore?.();
  if (Math.abs(scrollY - y) <= 2) return;
  let n = 0; let done = false;
  const quit = () => { done = true; if (stopRestore === quit) stopRestore = null; for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown']) removeEventListener(t, quit); };
  stopRestore = quit;
  for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(t, quit, { passive: true });
  const step = () => {
    if (done) return;
    if (keyNow() !== k) { quit(); return; }
    const max = document.documentElement.scrollHeight - innerHeight;
    if (max >= y - 2 || n++ >= 60) { window.scrollTo(0, Math.min(y, Math.max(0, max))); quit(); return; }
    requestAnimationFrame(step);
  };
  step();
}

export default function RouteMemory() {
  const path = usePathname(); const sp = useSearchParams();
  useEffect(() => {
    const query = sp.toString();
    const now = path + (query ? `?${query}` : '');
    stopRestore?.();
    try {
      const m = readHist(); const st = history.state as ({ nfk?: string; __NA?: boolean } & Record<string, unknown>) | null;
      if (history.length >= HIST_CAP) sessionStorage.setItem('nf_hcap', '1');
      let k = st?.nfk;
      if (!k && st?.__NA) {
        k = Math.random().toString(36).slice(2, 10);
        let p: string | null = pop ? null : cur;
        // A page just opened is the newest entry of the tab; an entry reached by Back or forward has an unknown place.
        let opened = !pop;
        if (cur === null) {
          // First page of this document. A reload keeps its key, so this is a new entry: it follows the last page of this
          // tab only when the browser came from there (a full page load inside the site), not from another site or a new tab.
          const last = sessionStorage.getItem('nf_curk'); let ref = '';
          try { const r = new URL(document.referrer); if (r.origin === location.origin) ref = r.pathname + r.search; } catch { /* no referrer */ }
          p = last && history.length > 1 && m[last]?.u === ref ? last : null;
          opened = (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'navigate';
        }
        history.replaceState({ ...st, nfk: k }, '');
        m[k] = { u: now, p, ...(opened ? { i: history.length - 1 } : {}) };
      } else if (k) {
        m[k] = { ...m[k], u: now, p: m[k]?.p ?? null };
      }
      // Back or forward to a list: its scroll (only right after the popstate, never on a later filter change).
      const w = want; want = null;
      if (pop && w && k === w.k && Date.now() - w.at < 5000 && LIST_RE.test(now)) restore(w.y, k);
      pop = false;
      for (const [kk, y] of Object.entries(ys)) { if (m[kk]) m[kk].y = y; else if (kk !== k) delete ys[kk]; }
      lastH = document.documentElement.scrollHeight;
      if (k) { cur = k; sessionStorage.setItem('nf_curk', k); saveHist(m, k); }
      if (LIST_RE.test(now)) sessionStorage.setItem('nf_list', now);
    } catch { /* storage blocked: the back link falls back to "Find other pros" */ }
  }, [path, sp]);
  return null;
}
