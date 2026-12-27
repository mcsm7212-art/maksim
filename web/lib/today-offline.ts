/**
 * Today with no signal (Part 7, package 7). The pro's Today screen keeps today's and tomorrow's visits on the phone, in
 * this browser's storage under one key, so the "No connection" page (public/offline.html, shown by /sw.js) can list them
 * when a page cannot load. Only the pro's own confirmed visits and the job under way, as the pro sees them on the job's
 * page: time, job, the client's first name and initial, the address, the client's notes and the phone the client gave.
 * Forgotten on sign-out, when nobody or another account is signed in here, and after 3 days. It is saved and shown only
 * while this browser is signed in to the pro who saved it (signedInUid below): otherwise it is forgotten.
 */
export const TODAY_KEY = 'nf_today';

/** One visit as the "No connection" page shows it: every text is ready to show (the page adds nothing but the layout). */
export type OfflineJob = { /** the visit or the job invite behind the row, to take it out again (dropKept) */ id?: string; t: string; job: string; who: string; addr: string; notes: string; tel: string; telText: string; st: string };
export type OfflineDay = { label: string; jobs: OfflineJob[] };
/** What is kept: the pro's id, when the list was made ("at", ms: the moment Today was drawn, shown as "Saved"), the
 *  language the words are in, the words the page needs, the job under way (on the way or started: shown first on any day,
 *  so it does not drop off at midnight), and the confirmed visits by day (YYYY-MM-DD, Bay Area). */
export type OfflineToday = { v: 1; uid: string; at: number; lang: string; w: Record<'today' | 'tomorrow' | 'offline' | 'saved' | 'none' | 'call' | 'dir', string>;
  going: OfflineJob[]; days: Record<string, OfflineDay> };
/** A kept list is shown for 3 days at most, and forgotten after that. */
export const TODAY_KEEP_MS = 3 * 864e5;

/** The id of the account signed in on this browser, read from the site's sign-in cookie (sb-…-auth-token, written by
 *  @supabase/ssr: "base64-" and the session as base64url JSON, split into .0 .1 … when long); '' when nobody is signed in
 *  or it cannot be read. Only to tell whose kept visits may be saved or shown here, never to trust a sign-in. The
 *  "No connection" page (public/offline.html) reads it the same way. */
export function signedInUid(cookie: string = typeof document === 'undefined' ? '' : document.cookie): string {
  try {
    const parts: Record<string, string> = {};
    for (const kv of cookie.split(/;\s*/)) {
      const i = kv.indexOf('='); if (i < 0) continue;
      const m = /^sb-[\w-]+-auth-token(?:\.(\d+))?$/.exec(kv.slice(0, i));
      if (m) parts[m[1] ?? 'one'] = decodeURIComponent(kv.slice(i + 1));
    }
    let raw = parts.one ?? '';
    for (let n = 0; !parts.one && parts[n] !== undefined; n++) raw += parts[n];
    if (raw.startsWith('base64-')) raw = fromBase64Url(raw.slice(7));
    const s = JSON.parse(raw);
    let id = s?.user?.id;
    if (!id && typeof s?.access_token === 'string') id = JSON.parse(fromBase64Url(s.access_token.split('.')[1]))?.sub;
    return typeof id === 'string' ? id : '';
  } catch { return ''; }
}
/** Is there a sign-in on this browser at all, also one whose cookie cannot be read? */
export const hasSignIn = (cookie: string = typeof document === 'undefined' ? '' : document.cookie): boolean => /(?:^|;\s*)sb-[\w-]+-auth-token(?:\.\d+)?=/.test(cookie);
/** The sign-in leaves this browser without the site (components/SignOut with no line), and with it the mode and the place of the last search, as in app/auth/signout. */
export function leaveHere() {
  for (const c of document.cookie.split(/;\s*/)) { const n = c.split('=')[0]; if (/^sb-[\w-]+-auth-token/.test(n) || n === 'nf_mode' || n === 'nf_loc') document.cookie = `${n}=; path=/; max-age=0`; }
}
function fromBase64Url(b: string): string {
  const s = b.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Forgets the kept visits (sign-out, another account, nobody signed in). */
export function forgetToday() {
  try { localStorage.removeItem(TODAY_KEY); } catch { /* storage off */ }
}

/** A job that is off leaves the kept visits at once, with its address and phone. (Its page calls this; the time of the list
 *  goes up by a moment, so a Today page brought back from the browser's memory does not write the old list again.) */
export function dropKept(id: string) {
  try {
    const v = JSON.parse(localStorage.getItem(TODAY_KEY) || 'null') as OfflineToday | null;
    const has = (a?: OfflineJob[]) => Boolean(a?.some((j) => j.id === id)), rest = (a?: OfflineJob[]) => (a ?? []).filter((j) => j.id !== id);
    if (!v || !(has(v.going) || Object.values(v.days ?? {}).some((d) => has(d.jobs)))) return;
    localStorage.setItem(TODAY_KEY, JSON.stringify({ ...v, at: v.at + 1, going: rest(v.going), days: Object.fromEntries(Object.entries(v.days ?? {}).map(([k, d]) => [k, { ...d, jobs: rest(d.jobs) }])) }));
  } catch { /* storage off, or what is kept cannot be read */ }
}

/** The phone a client gave with a booking: the booking form adds it to the notes as the last line "📞 (650) 555-0123"
 *  (app/book/actions.ts). Only that last line counts (a number the client wrote in the notes themself stays in the text).
 *  Returns the notes without that line, and the number to call (digits, with a leading +). */
export function phoneOfNotes(notes: string | null | undefined): { text: string; tel: string; telText: string } {
  const all = String(notes ?? '').trimEnd();
  const cut = all.lastIndexOf('\n');
  const last = all.slice(cut + 1);
  const m = /^\s*📞\s*([+\d() .-]{7,30})\s*$/u.exec(last);
  const digits = m ? m[1].replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '') : '';
  if (!m || !/^\+?\d{7,15}$/.test(digits)) return { text: all.trim(), tel: '', telText: '' };
  return { text: (cut < 0 ? '' : all.slice(0, cut)).trim(), tel: digits, telText: m[1].trim() };
}
