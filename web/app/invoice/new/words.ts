/** A bill went out (the answer to that press was lost, or it was sent from another page), and its form says something else by now.
 *  (Apart from actions.ts: a file of server actions gives out nothing but actions.) */
export const OUT = 'This invoice has already gone out without your last changes. If the client needs them, void it and create a new one: what you typed will be there.';
/** A save from a form that was opened before the change. */
export const CHANGED = 'This draft was changed in another tab or by a teammate after you opened it, so your changes were not saved. Open the draft again: it opens as it is now, and what you typed stands beside it.';
/** The first save of a form, and its bill is there already: another tab with the same form made it (or this one did, the answer was lost,
 *  and a teammate has changed the draft since). */
export const THERE = 'This invoice is already on the site as a draft that says something else: it was saved in another tab or changed by a teammate. So what you typed here was not saved. Open the draft: it opens as it is now, and what you typed stands beside it.';
/** Two tabs, and words typed in both. */
export const ALSO = 'You typed this too, in another tab or earlier. It is not in the form.';
/** Pressed "Drop" or "Put into the form" beside words that were typed on in another tab meanwhile. */
export const JUST = 'This was changed in another tab a moment ago. Look at it once more.';
/** The draft is another one than the words of this browser were typed for: a teammate or another tab has saved it since. */
export const OLD = 'This draft was changed after you typed here, in another tab or by a teammate, so what you typed is not in it.';
