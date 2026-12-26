/** No answer came: the action may have done its work, or not. (Apart from lib/careful, which belongs to the browser: a server action
 *  says the same when the database gave it no answer.) */
export const LOST = 'The site did not answer, so this may not have been sent. Check your connection and press the button again: what you typed is still here.';
/** The same for a press with nothing typed (a step of the visit, "Running late"): the second press does its work or changes nothing. */
export const LOST_PRESS = 'The site did not answer, so this may not have gone through. Check your connection and press again: nothing goes out twice.';
