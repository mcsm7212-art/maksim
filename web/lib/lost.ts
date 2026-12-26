/** No answer came: the action may have done its work, or not. (Apart from lib/careful, which belongs to the browser: a server action
 *  says the same when the database gave it no answer.) */
export const LOST = 'The site did not answer, so this may not have been sent. Check your connection and press the button again: what you typed is still here.';
/** Did the database refuse in so many words? Without an answer of its own (a lost connection, a restart, a queue that is full) nobody
 *  knows whether the work was done. */
export const refused = (code: string | undefined) => /^(?!08|57P|PGRST00)([0-9A-Z]{5}|PGRST\d+)$/.test(code ?? '');
/** The same for a press with nothing typed (a step of the visit, "Running late"): the second press does its work or changes nothing. */
export const LOST_PRESS = 'The site did not answer, so this may not have gone through. Check your connection and press again: nothing goes out twice.';
