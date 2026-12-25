/** Unsent texts kept in this browser: chat messages, quotes and profile forms (keys nf_msg_*, nf_quote_*, nf_draft_*), and
 * the list of a chat's quote sends of the last 2 minutes (nf_qsent_*: keys and fingerprints, no text). */
export const DRAFT_KEY = /^nf_(draft|msg|quote|qsent)_/;
/** The booking form's unsent request in this tab (sessionStorage nf_book_<pro|company>…: job, notes, address, phone, name, photos). */
export const BOOK_KEY = /^nf_book_/;
/** The draft of one booking form (`who`: the slug of the pro or the company), and beside it its photos (components/PhotoPicker). */
export const bookKey = (who: string, estimate: boolean) => `nf_book_${who}${estimate ? '_e' : ''}`;
export const picsKey = (draft: string) => `${draft}_pics`;
/** A key for one send, a random UUID (also where crypto.randomUUID is missing: older iPhones, a page opened over plain http). */
export const newKey = (): string => {
  try { return crypto.randomUUID(); } catch {
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
};

/** Forgets every unsent text kept in this browser (on sign-out, or when another account signs in here): the next person on
 *  a shared phone never finds the last one's address, phone or notes already filled in. */
export function forgetDrafts() {
  try { for (const k of Object.keys(localStorage)) if (DRAFT_KEY.test(k)) localStorage.removeItem(k); } catch { /* storage off */ }
  try { for (const k of Object.keys(sessionStorage)) if (BOOK_KEY.test(k)) sessionStorage.removeItem(k); } catch { /* storage off */ }
}
