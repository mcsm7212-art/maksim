/** No answer came: the action may have done its work, or not. (Apart from lib/careful, which belongs to the browser: a server action
 *  says the same when the database gave it no answer.) */
export const LOST = 'The site did not answer, so this may not have been sent. Check your connection and press the button again: what you typed is still here.';
/** Did the database refuse in so many words? Without an answer of its own (a lost connection, a restart, a queue that is full) nobody
 *  knows whether the work was done. */
export const refused = (code: string | undefined) => /^(?!08|57P|PGRST00)([0-9A-Z]{5}|PGRST\d+)$/.test(code ?? '');
/** No answer of the database at all. (Nothing is drawn anew then: a new drawing would find nothing either, and take the form away together with its words.) */
export const silent = (e: { code?: string } | null | undefined): boolean => Boolean(e && !refused(e.code));
/** What a form says when it did not do its work: `no` when the database refused, else that nobody knows (`typed`: false for a button alone). */
export const failed = (e: { code?: string }, no: string, typed = true): string => (refused(e.code) ? no : typed ? LOST : LOST_PRESS);
/** Pressed once more after "The site did not answer" (components/FormError sends the word along), or on a page of the form that was opened after such a
 *  press (lib/kept-words): the first press may have done its work already. */
export const pressedAgain = (f: FormData): boolean => f.has('nf_again');
/** What a form that keeps its words tells about its first press: how long ago it was (by the clock of that browser alone), and what it said. */
const first = (f: FormData): { ago?: unknown; w?: unknown } => { try { const x = JSON.parse(String(f.get('nf_again') ?? 'null')); return x && typeof x === 'object' ? x : {}; } catch { return {}; } };
/** When the first press was, at the earliest: ten minutes ago when nobody knows it (nothing is looked for further back than three months). */
export const firstAt = (f?: FormData): number => { const ago = f ? Number(first(f).ago) : NaN; return Date.now() - Math.min(90 * 864e5, Math.max(10 * 60_000, (Number.isFinite(ago) ? ago : 0) + 60_000)); };
/** …and what it has made is not older than this. */
export const justNow = (f?: FormData): string => new Date(firstAt(f)).toISOString();
/** The same words of the last day are not written twice: of the last day, or since the first press, when that was earlier. */
export const dayBack = (f: FormData): string => new Date(Math.min(Date.now() - 864e5, firstAt(f))).toISOString();
/** What the first press sent. null: the form does not keep its words, or was not pressed before. */
export function firstPress(f: FormData): FormData | null {
  const w = first(f).w; if (!Array.isArray(w)) return null;
  const was = new FormData(); for (const x of w.slice(0, 200)) if (Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string') was.append(x[0], x[1]);
  return was;
}
/** There is only one such record (a review, a reply, a report): what the first press sent is saved, what was changed after it is not. */
export const WENT_FIRST = 'Your first press did go through: what you sent then is saved. What you changed after it was not sent.';
/** Such a record stands there already. The very words that came now: done, whoever pressed how often (undefined). Else those of the first press,
 *  whose answer was lost, stand there, or older ones (`old`: what is said about them). `ask` finds the person's own record, `at`: when it came. */
export async function standing(ask: PromiseLike<{ data: unknown; error: unknown }>, same: (r: any) => boolean, f: FormData, old: string): Promise<string | undefined> {
  const { data, error } = await ask, r = data as { at?: string | null } | null;
  return error ? LOST : r && same(r) ? undefined : r && pressedAgain(f) && (!r.at || Date.parse(r.at) >= firstAt(f)) ? WENT_FIRST : old;
}
/** The same for a press with nothing typed (a step of the visit, "Running late"): the second press does its work or changes nothing. */
export const LOST_PRESS = 'The site did not answer, so this may not have gone through. Check your connection and press again: nothing goes out twice.';
