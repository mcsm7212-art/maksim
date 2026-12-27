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
export const forgetKept = (id: string) => { drop(keyOf(id)); dropTab(id); bases.get(keyOf(id))?.(); };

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
