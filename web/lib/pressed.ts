import { newKey, unsent } from './drafts';
import { NOT_YOURS } from './orders';

/** A step of a visit ("On my way", "Start work", "Job done") or "Delete photo" on its way to the site. Both wait some seconds for "Undo", and
 *  somebody who leaves meanwhile has them sent at once. The browser loses some requests of a page that goes away: with the site's service
 *  worker about one in seven never left it when the page was reloaded or another address was opened. So each is written down here first and
 *  taken away with its answer, and what is left is sent again by the next page (components/Pressed.tsx). The same step, or a photo that is
 *  gone already, changes nothing the second time. Forgotten on sign-out with the drafts (lib/drafts). */
type Step = Record<string, unknown>;
type Press = { at: number; /** what /api/job-step is sent */ step?: Step; /** the address that takes a photo away */ photo?: string;
  /** until when the page it was pressed on waits for the answer itself: another tab leaves it alone */ held?: number;
  /** the site said no, and nobody has read it yet */ no?: string };
const PRE = 'nf_draft_press_', WEEK = 7 * 864e5, HOLD = 25e3, READ = 2000;
/** The window hears that a press has no answer and no button that waits for one any more. */
export const WAKE = 'nf-pressed';
const ours = new Set<string>(); // those whose button is still on this page and says itself what came of them
let going = false; // the page is being left: from now on nobody waits here
const note = (k: string, more: Partial<Press>) => { try { const p = JSON.parse(unsent.getItem(k) ?? 'null') as Press | null; if (p) unsent.setQuiet(k, JSON.stringify({ ...p, ...more })); } catch { /* storage off */ } };
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { going = true; for (const k of ours) note(k, { held: 0 }); });
  window.addEventListener('pageshow', () => { going = false; });
}

/** Writes a press down. '' : this browser keeps nothing. */
export function keepPress(p: Omit<Press, 'at'>, mine = false): string {
  const k = PRE + newKey(); if (!unsent.setQuiet(k, JSON.stringify({ at: Date.now(), ...p, ...(mine && !going ? { held: Date.now() + HOLD } : {}) }))) return '';
  if (mine) ours.add(k); return k;
}
/** It has its answer. */
export const pressDone = (k: string) => { ours.delete(k); try { if (k) unsent.removeItem(k); } catch { /* storage off */ } };
/** No button waits for it any more: what got no answer is sent again, a "no" (`no`) is said at the foot of the screen. */
export const pressOn = (k: string, no?: string) => { ours.delete(k); if (k) note(k, { held: 0, no }); window.dispatchEvent(new Event(WAKE)); };
/** In sight, or as soon as it is again. */
const inSight = () => new Promise<void>((ok) => {
  if (document.visibilityState === 'visible') { ok(); return; }
  const on = () => { if (document.visibilityState !== 'visible') return; document.removeEventListener('visibilitychange', on); window.removeEventListener('pageshow', on); ok(); };
  document.addEventListener('visibilitychange', on); window.addEventListener('pageshow', on);
});

/** The button on this page says that it did not go through (`no`: the site's word why). Once that has been in sight for two seconds, the press is
 *  done with: time out of sight (another app, the locked phone) does not count, and where the button has gone by then, nobody has read it. A page
 *  that is being left gets its cut-off request back as a failed one as well: the timer never comes, and the next page goes on with it. */
export const pressSaid = (k: string, here: () => boolean, no?: string) => {
  if (!k) return; if (no) note(k, { no });
  let left = READ, from = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const end = () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('pageshow', look); if (here()) pressDone(k); else pressOn(k, no); };
  const look = () => {
    clearTimeout(timer); if (from) left -= Date.now() - from; from = 0;
    if (document.visibilityState === 'visible') { from = Date.now(); timer = setTimeout(end, Math.max(0, left)); }
  };
  document.addEventListener('visibilitychange', look); window.addEventListener('pageshow', look); look();
};

/** Sends a step. `here`: is its button still there? Then the button says what came of it, and the press is done with. Without the button
 *  (another page was opened meanwhile) a refusal is said at the foot of the screen, and a step without an answer (null) is sent again.
 *  `leaving`: the page is being left, or has gone out of sight: without an answer once more when it is in sight again. */
export async function sendStep<R extends { ok?: boolean; error?: string; lost?: boolean; out?: boolean }>(step: Step, post: (b: Step, leaving?: boolean) => Promise<R>, here: () => boolean, leaving = false): Promise<R | null> {
  const at = Date.now(), k = keepPress({ step }, true);
  const ask = (b: Step) => post(b, leaving).then((r) => (r.lost ? null : r), () => null);
  let r = await ask(step);
  if (!r && leaving && here()) { await inSight(); if (here()) r = await ask({ ...step, again: Math.max(1, Date.now() - at) }); }
  if (r?.ok) pressDone(k);
  else if (here()) pressSaid(k, here, r?.out ? undefined : r?.error);
  else pressOn(k, r?.out ? undefined : r?.error); // (the sign-in ran out: after the next one)
  return r;
}

/** What is left of earlier pages. `went`: something went out now, so the page shows the state of before. `told`: steps that could not be done
 *  any more, with the site's word why. `wait`: there was no answer to some of them, they stay. */
export type Left = { went: boolean; told: { id: string; to: string; at: number; error: string; /** the visit is not theirs any more */ gone: boolean }[]; wait: boolean };
let run: Promise<Left> | null = null, more = false;
/** One at a time. Asked for again meanwhile (something else was written down), the same run looks once more before it ends. */
export const sendLeft = (): Promise<Left> => { if (run) more = true; return (run ??= all().finally(() => { run = null; })); };
async function all(): Promise<Left> {
  const out: Left = { went: false, told: [], wait: false };
  do { more = false; const r = await go(); out.went = out.went || r.went; out.told.push(...r.told); out.wait = r.wait; } while (more);
  return out;
}
async function go(): Promise<Left> {
  const out: Left = { went: false, told: [], wait: false };
  for (const k of unsent.keys(PRE)) {
    if (ours.has(k)) continue;
    let p: Press | null = null; try { p = JSON.parse(unsent.getItem(k) ?? 'null') as Press | null; } catch { /* not readable */ }
    const age = p ? Math.max(1, Date.now() - Number(p.at)) : NaN, held = Number(p?.held ?? 0) - Date.now();
    if (!p || !(age < WEEK) || !(p.step || p.photo)) { pressDone(k); continue; }
    if (held > 0 && held <= HOLD) { out.wait = true; continue; } // another tab still waits for its answer, or is saying it
    if (p.no && p.step) { pressDone(k); out.told.push(toldOf(p, p.no)); continue; }
    const r = await ask(p.photo ?? '/api/job-step', p.step ? { ...p.step, again: age } : undefined);
    if (r === 'out') continue; // the sign-in ran out: after the next one
    if (!r) { out.wait = true; continue; }
    pressDone(k);
    if (r.ok) out.went = true; else if (p.step) out.told.push(toldOf(p, r.error ?? ''));
  }
  return out;
}
/** The same without "reload the page": the line stands on another page, or where the visit is gone already. */
const NOT_YOURS_NOW = 'This visit is no longer yours.';
const toldOf = (p: Press, no: string): Left['told'][number] => ({ id: String(p.step?.id), to: String(p.step?.to), at: Number(p.at), error: no === NOT_YOURS ? NOT_YOURS_NOW : no, gone: no === NOT_YOURS });
/** null: no answer, or one that says nothing about the press. */
async function ask(url: string, body?: Step): Promise<{ ok?: boolean; error?: string } | 'out' | null> {
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), 20000);
  try {
    const r = await fetch(url, { method: 'POST', signal: stop.signal, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (r.status === 401) return 'out'; if (r.status === 410) return { ok: true }; if (r.status >= 500) return null;
    const j = (await r.json()) as { ok?: boolean; error?: string }; return r.ok && !j.error ? { ok: true } : { error: j.error };
  } catch { return null; } finally { clearTimeout(late); }
}
