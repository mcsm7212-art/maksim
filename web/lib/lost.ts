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
/** Pressed once more after "The site did not answer" (components/FormError sends the word along): the first press may have done its work already. */
export const pressedAgain = (f: FormData): boolean => f.get('nf_again') === '1';
/** …and what it has made is not older than this. */
export const justNow = (): string => new Date(Date.now() - 10 * 60_000).toISOString();
/** There is only one such record (a review, a reply, a report): what the first press sent is saved, what was changed after it is not. */
export const WENT_FIRST = 'Your first press did go through: what you sent then is saved. What you changed after it was not sent.';
/** Such a record stands there already. The very words that came now: done, whoever pressed how often (undefined). Else those of the first press,
 *  whose answer was lost, stand there, or older ones (`old`: what is said about them). `ask` finds the person's own record, `at`: when it came. */
export async function standing(ask: PromiseLike<{ data: unknown; error: unknown }>, same: (r: any) => boolean, f: FormData, old: string): Promise<string | undefined> {
  const { data, error } = await ask, r = data as { at?: string | null } | null;
  return error ? LOST : r && same(r) ? undefined : r && pressedAgain(f) && (!r.at || Date.parse(r.at) >= Date.parse(justNow())) ? WENT_FIRST : old;
}
/** The same for a press with nothing typed (a step of the visit, "Running late"): the second press does its work or changes nothing. */
export const LOST_PRESS = 'The site did not answer, so this may not have gone through. Check your connection and press again: nothing goes out twice.';
