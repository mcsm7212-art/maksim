import { signedInUid } from './today-offline';

/** Unsent texts kept in this browser: chat messages, quotes and profile forms (keys nf_msg_*, nf_quote_*, nf_draft_*), and
 * the list of a chat's quote sends of the last 2 minutes (nf_qsent_*: keys and fingerprints, no text). */
export const DRAFT_KEY = /^nf_(draft|msg|quote|qsent)_/;
/** The booking form's unsent request in this tab (sessionStorage nf_book_<pro|company>…: job, notes, address, phone, name, photos). */
export const BOOK_KEY = /^nf_book_/;
/** The draft of one booking form (`who`: the slug of the pro or the company), and beside it its photos (components/PhotoPicker). */
export const bookKey = (who: string, estimate: boolean) => `nf_book_${who}${estimate ? '_e' : ''}`;
export const picsKey = (draft: string) => `${draft}_pics`;
/** Whose account this browser is in: '' for a guest, and still the account after a sign-in that only ran out (components/DraftOwner,
 *  components/SignOut). */
export const draftOwner = (): string => { try { return localStorage.getItem('nf_owner') ?? ''; } catch { return ''; } };
/** What a form keeps in this tab carries the account whose page it was (`_uid`: draftOwner() when the page was opened; a guest's
 *  belongs to whoever signs in next). Somebody else is here now, signed in in another tab maybe: the draft and its photos are
 *  forgotten, and the answer is true. */
export function dropForeign(key: string): boolean {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { _uid?: string } | null; if (!d?._uid || d._uid === draftOwner()) return false;
    sessionStorage.removeItem(key); sessionStorage.removeItem(picsKey(key)); return true;
  } catch { return false; }
}
// Whose page stands in this tab: the account it was made for, '' for a guest, null while nobody has said it (components/DraftOwner).
let page: string | null = null;
export const pageUid = (): string | null => page;
export const pageFor = (uid: string) => { page = uid; };
/** Who is here now: the account of the site's sign-in cookie, else the one whose sign-in ran out here last. */
const here = () => signedInUid() || draftOwner();
/** Another account has signed in in this browser since this page was made: nothing is sent from it (components/OtherAccount covers it). */
export const otherHere = (): boolean => { const now = here(); return Boolean(page && now) && page !== now; };
/** The account of this page has signed out since: the site took its cookie away and components/SignOut the mark (a sign-in that
 *  only ran out leaves the mark; a browser that keeps no marks cannot tell, and nothing is said). Asked again when a page comes
 *  back from the browser's history, or into view. */
export const signedOut = (): boolean => { try { return Boolean(page) && !localStorage.getItem('nf_owner') && !signedInUid(); } catch { return false; } };
/** Somebody has signed in: with a new page (components/DraftOwner), or in the middle of this one (a guest's code). What another
 *  account left unsent in this browser is forgotten, and the forms of a guest's page keep their drafts for this one from now on
 *  (not those of a page that was another account's until now: the words in them are still that person's). */
export function cameIn(uid: string) {
  const was = page; page = uid;
  try {
    const prev = localStorage.getItem('nf_owner');
    if (prev && prev !== uid) { forgetDrafts(); document.cookie = 'nf_mode=; path=/; max-age=0'; }
    if (prev !== uid) localStorage.setItem('nf_owner', uid);
  } catch { /* storage off */ }
  if (!was || was === uid) window.dispatchEvent(new CustomEvent('nf-owner', { detail: uid }));
}
/** For a form with a draft of its own: `f` runs when somebody signs in on its page. Gives back how to stop it. */
export function onCameIn(f: (uid: string) => void): () => void {
  const on = (e: Event) => f(String((e as CustomEvent).detail)); window.addEventListener('nf-owner', on); return () => window.removeEventListener('nf-owner', on);
}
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
