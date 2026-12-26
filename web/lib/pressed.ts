import { newKey, unsent } from './drafts';

/** A press that goes out as its page is closed: a step of a visit ("On my way", "Start work", "Job done"), "Delete photo". Both wait some
 *  seconds for "Undo", and somebody who leaves meanwhile has them sent at once. The browser loses some of those requests: with the site's
 *  service worker about one in seven never left it when the page was reloaded or another address was opened. So each is written down here
 *  first and taken away with its answer, and what is left is sent again by the next page (components/Pressed.tsx). The same step, or a photo
 *  that is gone already, changes nothing the second time. Forgotten on sign-out with the drafts (lib/drafts). */
type Step = Record<string, unknown>;
type Press = { at: number; /** what /api/job-step is sent */ step?: Step; /** the address that takes a photo away */ photo?: string };
const PRE = 'nf_draft_press_', WEEK = 7 * 864e5;
/** The window hears that a press has no answer and no button that waits for one any more. */
export const WAKE = 'nf-pressed';
const ours = new Set<string>(); // those whose button is still on this page and asks again itself

/** Writes a press down. '' : this browser keeps nothing. */
export function keepPress(p: Omit<Press, 'at'>, mine = false): string {
  const k = PRE + newKey(); if (!unsent.setQuiet(k, JSON.stringify({ at: Date.now(), ...p }))) return '';
  if (mine) ours.add(k); return k;
}
const drop = (k: string) => { ours.delete(k); try { if (k) unsent.removeItem(k); } catch { /* storage off */ } };
const inSight = () => new Promise<void>((ok) => {
  if (document.visibilityState === 'visible') { ok(); return; }
  const on = () => { if (document.visibilityState !== 'visible') return; document.removeEventListener('visibilitychange', on); window.removeEventListener('pageshow', on); ok(); };
  document.addEventListener('visibilitychange', on); window.addEventListener('pageshow', on);
});

/** Sends a step as its page is left. No answer (null): once more when the page is in sight again. `here`: is the button still there? What it
 *  says then has been read, and the press is done with; without it the next page sends the press and says what came of it. */
export async function sendLeaving<R extends { ok?: boolean; error?: string; lost?: boolean }>(step: Step, post: (b: Step, leaving?: boolean) => Promise<R>, here: () => boolean): Promise<R | null> {
  const at = Date.now(), k = keepPress({ step }, true);
  const ask = (b: Step, leaving?: boolean) => post(b, leaving).then((r) => (r.lost ? null : r), () => null);
  let r = await ask(step, true);
  if (!r && here()) { await inSight(); if (here()) r = await ask({ ...step, again: Math.max(1, Date.now() - at) }); }
  if (r?.ok) drop(k);
  else if (here()) void inSight().then(() => drop(k));
  else { ours.delete(k); window.dispatchEvent(new Event(WAKE)); }
  return r;
}

/** What is left of earlier pages. `went`: something went out now, so the page shows the state of before. `told`: steps that could not be done
 *  any more, with the site's word why. `wait`: there was no answer to some of them, they stay. */
export type Left = { went: boolean; told: { id: string; to: string; at: number; error: string }[]; wait: boolean };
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
    const age = p ? Math.max(1, Date.now() - Number(p.at)) : NaN;
    if (!p || !(age < WEEK) || !(p.step || p.photo)) { drop(k); continue; }
    const r = await ask(p.photo ?? '/api/job-step', p.step ? { ...p.step, again: age } : undefined);
    if (r === 'out') continue; // the sign-in ran out: after the next one
    if (!r) { out.wait = true; continue; }
    drop(k);
    if (r.ok) out.went = true; else if (p.step) out.told.push({ id: String(p.step.id), to: String(p.step.to), at: Number(p.at), error: r.error ?? '' });
  }
  return out;
}
/** null: no answer, or one that says nothing about the press. */
async function ask(url: string, body?: Step): Promise<{ ok?: boolean; error?: string } | 'out' | null> {
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), 20000);
  try {
    const r = await fetch(url, { method: 'POST', signal: stop.signal, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (r.status === 401) return 'out'; if (r.status === 410) return { ok: true }; if (r.status >= 500) return null;
    const j = (await r.json()) as { ok?: boolean; error?: string }; return r.ok && !j.error ? { ok: true } : { error: j.error };
  } catch { return null; } finally { clearTimeout(late); }
}
