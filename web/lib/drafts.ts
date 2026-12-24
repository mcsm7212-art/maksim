/** Unsent texts kept in this browser: chat messages, quotes and profile forms (keys nf_msg_*, nf_quote_*, nf_draft_*), and
 * the list of a chat's quote sends of the last 2 minutes (nf_qsent_*: keys and fingerprints, no text). */
export const DRAFT_KEY = /^nf_(draft|msg|quote|qsent)_/;
/** The booking form's unsent request in this tab (sessionStorage nf_book_<pro|company>…: job, notes, address, phone, name). */
export const BOOK_KEY = /^nf_book_/;

/** Forgets every unsent text kept in this browser (on sign-out, or when another account signs in here): the next person on
 *  a shared phone never finds the last one's address, phone or notes already filled in. */
export function forgetDrafts() {
  try { for (const k of Object.keys(localStorage)) if (DRAFT_KEY.test(k)) localStorage.removeItem(k); } catch { /* storage off */ }
  try { for (const k of Object.keys(sessionStorage)) if (BOOK_KEY.test(k)) sessionStorage.removeItem(k); } catch { /* storage off */ }
}
