/** The answer of a form's action when its sender is signed out by now (in another tab, or the sign-in has ended): no jump to
 *  the sign-in page, or what was typed would be lost. FormError puts a link to it beside these words, in a tab of its own. */
export const SIGNED_OUT = 'Your sign-in has ended. Sign in again, then try once more.';

/** The answer when somebody else signed in here since the page was opened, in another tab: its form still holds the words, the
 *  address and the photos of the account of before. */
export const OTHER_NOW = 'Another account is signed in on this browser now. Load the page again before you send.';
/** Was the page of this form made for another account than `uid`? Its hidden field `as` says for whom; a guest's page has none
 *  until somebody confirms a code on it (components/GuestGate, app/book/BookForm), and belongs to that account from then on. */
export const otherNow = (f: FormData, uid: string): boolean => Boolean(f.get('as')) && f.get('as') !== uid;
