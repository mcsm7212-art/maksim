/**
 * The open page asks for its data again by itself (AutoRefresh, the chat every few seconds) and after a press. When such a request
 * fails, Next.js leaves the page for the browser's "No connection" or for "This page did not load": whoever stands in a basement
 * loses the address on it, and a hiccup of the database of one second takes a chat away. Here a refresh that fails changes nothing:
 * the page stays as it is, it is asked again a little later, and when that goes on it says since when it has not been renewed
 * (components/Unseen.tsx). Opening another page is left to the browser, as before. An answer that breaks off in the middle (the signal goes
 * while it is read) is no answer: the router would have begun to draw it, and the page with everything typed on it would be gone.
 */

/** Is this request a refresh of the open page? (the router writes "refetch" at the root of the tree it sends) */
function isRefresh(init?: RequestInit): boolean {
  const tree = init?.headers && !(init.method && init.method !== 'GET') ? new Headers(init.headers).get('next-router-state-tree') : null;
  if (!tree || !tree.includes('refetch')) return false;
  try { return JSON.parse(decodeURIComponent(tree))[3] === 'refetch'; } catch { return false; }
}

const text = new TextDecoder(), LONG = new Set([...'TAOoUSsLlGgMmV'].map((c) => c.charCodeAt(0)));
/** Did the page itself fail in this answer: a row "id:E{…}" (a redirect and "not found" are answers, not failures)? The rows are read as
 *  React reads them: the long ones carry their length, so nobody's words can pass for a row. */
export function pageFailed(b: Uint8Array): boolean {
  const end = (sign: number, from: number) => { const j = b.indexOf(sign, from); return j < 0 ? b.length : j; };
  for (let i = 0; i < b.length;) {
    const at = end(58, i) + 1; // (after "id:")
    if (LONG.has(b[at])) { const comma = end(44, at); const n = parseInt(text.decode(b.subarray(at + 1, comma)), 16); if (Number.isNaN(n)) return false; i = comma + 1 + n; continue; }
    const nl = end(10, at);
    if (b[at] === 69 && !text.decode(b.subarray(at + 1, nl)).includes('"digest":"NEXT_')) return true;
    i = nl + 1;
  }
  return false;
}
/** The build the page was made by, from the page's own data (its row 0; a script of the page holds one row or several): an answer of another
 *  build is refused by the router. */
export const buildOf = (s: string) => /(?:^|\n|"|\\n)0:\{[^\n]{0,400}?\\?"b\\?":\\?"([\w-]+)\\?"/.exec(s)?.[1];

/** AutoRefresh says with it that it did not even ask: there is no signal. */
export const MISSED = 'nf-missed';
/** For components/Unseen: the page is not renewed. `detail`: the moment its data are from (0: nobody knows), null: it is renewed again. */
export const OLD_PAGE = 'nf-old-page';
const SOON = [3000, 6000, 12000, 30000], CALM = 120e3, LATE = 45e3, OLD = 600e3, GIVE_UP = 300e3;
/** `ask`: draws the page again (router.refresh). `old`: see OLD_PAGE. Installed once, by the layout, which tells with `opened` that another
 *  page stands there. */
export function keepPage(ask: () => void, old: (since: number | null) => void = () => {}): { stop: () => void; opened: () => void } {
  const real = window.fetch, now = () => Date.now(), where = () => location.pathname + location.search;
  let build: string | undefined, missed = 0, broken = 0, since = 0, timer: ReturnType<typeof setTimeout> | undefined;
  let good = now(), first = 0, typed = 0, came = 0, at = where(); // the page is from `good`; the first failure in a row; the last page the router got
  const id = () => (build ??= [...document.scripts].map((x) => buildOf(x.textContent ?? '')).find(Boolean));
  // Not in a hidden tab (it is asked when it is in sight again), not while something is typed there or a press is on its way (as in AutoRefresh).
  const soon = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => {
    if (document.visibilityState === 'visible') { if (now() - typed > CALM && !document.querySelector('[aria-busy="true"]')) ask(); else soon(5000); } }, ms); };
  const failed = () => {
    first ||= now(); if (now() - first >= LATE || (missed && now() - good > OLD)) old(good);
    soon(SOON[Math.min(missed++, SOON.length - 1)]);
  };
  const renewed = (when: number) => { good = when; clearTimeout(timer); missed = broken = 0; if (first) { first = 0; old(null); } };
  const online = () => { if (missed) soon(0); }, seen = () => { if (missed && document.visibilityState === 'visible') soon(1500); };
  const unasked = () => { if (id()) failed(); }, input = () => { typed = now(); };
  const same = (b: string) => { failed(); return new Response(`0:{"b":"${b}","f":[],"S":false}\n`, { status: 200, headers: { 'content-type': 'text/x-component' } }); };
  /** An answer that has come to its end, for the router. */
  const whole = (r: Response, body: ArrayBuffer) => {
    const w = new Response([204, 205, 304].includes(r.status) ? null : body, { status: r.status, statusText: r.statusText, headers: r.headers });
    return Object.defineProperties(w, { url: { value: r.url }, redirected: { value: r.redirected } });
  };
  const mine: typeof fetch = async (to, init) => {
    if (!isRefresh(init) || !id()) {
      const h = new Headers(init?.headers), press = h.has('next-action'), page = h.has('rsc') && !h.has('next-router-prefetch');
      if (!press && !page) return real(to, init);
      const r = await real(to, init), a = whole(r, await r.arrayBuffer());
      // both bring the page's data: another page the router opens, a press that drew this one again or leads to another
      if (!press) { if (r.ok) came = now(); } else if (r.headers.has('x-action-redirect') || (r.ok && /,1\b/.test(r.headers.get('x-action-revalidated') ?? ''))) renewed(came = now());
      return a;
    }
    const b = id()!; let r: Response, body: ArrayBuffer;
    try { r = await real(to, init); if (r.status < 500) body = await r.arrayBuffer(); else throw new Error(String(r.status)); }
    catch (e) { if (init?.signal?.aborted) throw e; return same(b); } // no signal, or the site is not there
    if (r.ok && pageFailed(new Uint8Array(body))) { if (!broken++) since = now(); if (broken < 6 || now() - since < GIVE_UP) return same(b); } // (a page that fails on and on is broken: then it says so)
    else renewed(now());
    return whole(r, body);
  };
  id(); window.fetch = mine; window.addEventListener('online', online); window.addEventListener(MISSED, unasked);
  document.addEventListener('visibilitychange', seen); document.addEventListener('input', input, true);
  return {
    stop: () => {
      clearTimeout(timer); if (window.fetch === mine) window.fetch = real; window.removeEventListener('online', online); window.removeEventListener(MISSED, unasked);
      document.removeEventListener('visibilitychange', seen); document.removeEventListener('input', input, true);
    },
    opened: () => { if (where() === at) return; at = where(); renewed(came); came = 0; }, // (from the router's memory, with "Back": nobody knows from when)
  };
}
