import { dropForeign, formPics, formWords, keepInTab, unsent, writer } from './drafts';
import { fingerprint } from './fingerprint';
import { LOST, LOST_PRESS, WENT_FIRST } from './lost';

// A form with words keeps them in this browser under its name until it is sent (components/KeepForm, app/questions/QuestionForm), and beside them,
// as long as nobody has answered, what its first press sent.

/** Where the words of a form stand. */
export const keyOf = (id: string) => `nf_draft_${id}`;
/** What this page wrote down last, or found there when it was opened, by its key. */
export const mine = new Map<string, string>();
/** Forgets the words of this page. Those that the same form in another tab has written there since have not been sent: they stay. */
export const drop = (key: string) => { try { if (mine.has(key) && unsent.getItem(key) === mine.get(key)) unsent.removeItem(key); } catch { /* storage off */ } mine.delete(key); };
/** The words of a form with photos, for this tab alone, beside its photos (lib/drafts formWords), and which words of the browser they were (`of`). null: this tab holds no photo of
 *  the form. (A photo and no words: then there are none, whatever another tab has written.) */
export function inTab(id: string): { w: Record<string, string>; of: string } | null {
  const k = formWords(id); for (const x of [k, formPics(id)]) dropForeign(x);
  try { if (sessionStorage.getItem(formPics(id)) === null) return null; const { _uid, _of, ...w } = (JSON.parse(sessionStorage.getItem(k) ?? 'null') ?? {}) as Record<string, string>; void _uid; return { w, of: _of ?? '' }; } catch { return null; }
}
export function keepTab(id: string, now: Record<string, string>) {
  try { if (Object.keys(now).length) keepInTab(formWords(id), JSON.stringify({ ...now, _uid: writer(), _of: fingerprint(mine.get(keyOf(id)) ?? '') })); else sessionStorage.removeItem(formWords(id)); } catch { /* storage off */ }
}
/** Are the words that the browser keeps the ones of this tab? */
export const ours = (raw: string, tab: { of: string } | null) => !tab || fingerprint(raw) === tab.of;
/** The form goes on under another name (the same one about another visit): its words went along. */
export const dropWords = (id: string) => { drop(keyOf(id)); try { sessionStorage.removeItem(formWords(id)); } catch { /* storage off */ } };
const dropTab = (id: string) => { for (const k of [formPics(id), formWords(id)]) try { sessionStorage.removeItem(k); } catch { /* storage off */ } };
/** The forms on this page, by their key: what stands in one now is what was sent, and only what is typed after it is new. */
export const bases = new Map<string, () => void>();
/** What was kept is forgotten: the form was sent. */
export const forgetKept = (id: string) => { drop(keyOf(id)); dropTab(id); cameBack(keyOf(id)); bases.get(keyOf(id))?.(); };

/** What the last press of a form of settings sent, field by field, beside what the page had said before it (and of a profile the parts with a draft of their own). The page may be left at once,
 *  and then nobody here hears whether it went through: the next page of the form can tell by what it says itself (`stillOpen`). */
export type Went = { f: Record<string, [before: unknown, sent: unknown]>; p?: Record<string, string | null> };
export const sends = (key: string, w: Went) => { unsent.setQuiet(`${key}_went`, JSON.stringify(w)); };
export const cameBack = (key: string) => { try { unsent.removeItem(`${key}_went`); } catch { /* storage off */ } };
export function wentOut(key: string): Went | null {
  try { const w = JSON.parse(unsent.getItem(`${key}_went`) ?? 'null') as Went | null; return w && w.f && typeof w.f === 'object' ? w : null; } catch { return null; }
}
type At = (k: string) => unknown;
/** A form that is saved in several steps, one after another (components/FormDraft): in which of them a field is written. Any other form is saved in one. */
export type Step = (k: string, sent: unknown) => number;
const ONE: Step = () => 0;
/** A changed profile is saved step by step, and stops where one fails (app/join/actions updatePro): the pro's own texts with photo and area, the jobs taken off, the jobs with their prices, the own
 *  jobs, the hours. A company page is saved in one. */
export const PROFILE_STEPS: Step = (k, sent) => (k.startsWith('svc_') ? (sent === false ? 1 : 2) : k.startsWith('price_') ? 2 : k === '_custom' ? 3 : /^(day|start|end)_/.test(k) ? 4 : 0);
/** A field says just what was sent, and did not before: that press went through, with everything that is written in the same step or in one before it (`from`: is the step of this number done?). The
 *  steps after it may have failed. */
export const through = (at: At, w: Went | null, from = 0, step: Step = ONE): boolean => Boolean(w && Object.entries(w.f).some(([k, [before, sent]]) => before !== sent && at(k) === sent && step(k, sent) >= from));
/** Of the words that were kept, those that still wait to be saved. The page says the same: they are saved. They were sent, and the page says something else by now than it did before that press: they went
 *  through and were changed since, on another device maybe, and the older ones would come back over the newer. `at`: what the page says of a field (undefined: it has no such field). */
export const stillOpen = <V>(kept: Record<string, V>, at: At, w: Went | null, step: Step = ONE): Record<string, V> => Object.fromEntries(Object.entries(kept).filter(([k, v]) => {
  const now = at(k), x = w?.f[k], done = Boolean(x && x[1] === v) && (now !== undefined && now !== x![0] || through(at, w, step(k, v), step));
  return now !== v && !done;
}));
/** Nothing is to be told from that press any more: it went through to its last step, or the page says something else by now of the rest than it did before it. (The same words typed once more are new ones.) */
export const settled = (at: At, w: Went, step: Step = ONE): boolean => Object.keys(w.f).length > 0 && Object.entries(w.f).every(([k, [before, sent]]) => ![undefined, before].includes(at(k) as undefined) || through(at, w, step(k, sent), step));

/** A press that nobody has answered yet: when it was, and what it sent. The page may be left meanwhile (a weak line, a look at the chat, a reload),
 *  and then nobody here knows whether it went through. The next page of the form says so (PRESSED_BEFORE), and the next press tells the server what the
 *  first one said and how long ago that was (`nf_again`; lib/lost pressedAgain, firstPress): the same words are not saved twice. */
type First = { at: number; w: [string, string][] };
export const PRESSED_BEFORE = 'You pressed the button before, and the answer never reached this page. It may have gone through: if you do not see it on the site, press again. The same words do not go out twice.';
const firstKey = (id: string) => `${keyOf(id)}_first`, held = new Map<string, First>(); // (`held`: where the browser keeps nothing, for as long as this page stands)
export function firstOf(id: string): First | null {
  try { const x = JSON.parse(unsent.getItem(firstKey(id)) ?? 'null') as First | null; if (x && Number.isFinite(x.at) && Array.isArray(x.w)) return x; } catch { /* none, or storage off */ }
  return held.get(id) ?? null;
}
export const forgetPress = (id: string) => { held.delete(id); try { unsent.removeItem(firstKey(id)); } catch { /* storage off */ } };
/** Right before the form goes out (lib/careful). Answers whether an earlier press of it still waits for its answer. */
export function pressing(id: string, f: FormData): boolean {
  const was = firstOf(id); if (was) { f.set('nf_again', JSON.stringify({ ago: Math.max(0, Date.now() - was.at), w: was.w })); return true; }
  const now: First = { at: Date.now(), w: [...f.entries()].filter((x): x is [string, string] => typeof x[1] === 'string' && !/^(nf_|\$ACTION)/.test(x[0])) };
  held.set(id, now); unsent.setQuiet(firstKey(id), JSON.stringify(now)); return false;
}
/** Its answer is here (`error`: what it was refused for). "The site did not answer" is none: the mark stays. So it does when this press was refused and an
 *  earlier one still waits (`earlier`): that one may have done its work. */
export function answered(id: string, error: string | undefined, earlier: boolean) {
  if (error === LOST || error === LOST_PRESS || (error && error !== WENT_FIRST && earlier)) return;
  forgetPress(id);
}
