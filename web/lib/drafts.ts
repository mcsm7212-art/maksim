import { signedInUid } from './today-offline';

/** Unsent texts kept in this browser: chat messages, quotes and profile forms (keys nf_msg_*, nf_quote_*, nf_draft_*), and
 * the list of a chat's quote sends of the last 2 minutes (nf_qsent_*: keys and fingerprints, no text). */
export const DRAFT_KEY = /^nf_(draft|msg|quote|qsent)_/;
/** The booking form's unsent request in this tab (sessionStorage nf_book_<pro|company>…: job, notes, address, phone, name, photos). */
export const BOOK_KEY = /^nf_book_/;
/** The draft of one booking form (`who`: the slug of the pro or of the company; a pro and a company may have the same one), and beside it its
 *  photos (components/PhotoPicker). `from`: the order it follows ("Pick another time", "Book again"): the words, answers and photos of that
 *  one never come into the request after another. */
export const bookKey = (who: { pro?: string; company?: string }, estimate: boolean, from = '') => `nf_book_${who.pro ?? `co_${who.company ?? ''}`}${estimate ? '_e' : ''}${from ? `_${from}` : ''}`;
export const picsKey = (draft: string) => `${draft}_pics`;
/** Where the photos stay that were picked in a form which keeps its words under this name (components/KeepForm): in this tab, until it is sent. */
export const formPics = (id: string) => picsKey(`nf_book_form_${id}`);
/** Marks in this tab that "Sign out" was pressed here, until the next page (components/SignOut, components/DraftOwner). */
export const LEFT = 'nf_left';
/** Whose account this browser is in: '' for a guest, and still the account after a sign-in that only ran out (components/DraftOwner,
 *  components/SignOut). */
export const draftOwner = (): string => { try { return localStorage.getItem('nf_owner') ?? ''; } catch { return ''; } };
/** What a form keeps in this tab carries the account whose page it was (`_uid`: writer() when the page was opened; a guest's
 *  belongs to whoever signs in next). Somebody else is here now, signed in in another tab maybe: the draft and its photos are
 *  forgotten, and the answer is true. */
export function dropForeign(key: string): boolean {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { _uid?: string } | null; if (!d?._uid || d._uid === draftOwner()) return false;
    sessionStorage.removeItem(key); sessionStorage.removeItem(picsKey(key)); return true;
  } catch { return false; }
}
// Whose page stands in this tab: the account it was made for, '' for a guest, null while nobody has said it (components/DraftOwner).
let page: string | null = null, form: string | null = null;
export const pageUid = (): string | null => page;
export const pageFor = (uid: string) => { page = uid; };
/** The form of a page says for whom the server made it (components/PageOf): for sure, and before its drafts are read. null: no such form. */
export const formFor = (uid: string | null) => { form = uid; if (uid) page = uid; };
export const formUid = (): string | null => form;
/** Whose words are typed on this page: the account's it was made for; on a guest's page, of the one whose sign-in ran out here, if any. */
export const writer = (): string => page || draftOwner();
/** Who is here now: the account of the site's sign-in cookie, else the one whose sign-in ran out here last. */
const here = () => signedInUid() || draftOwner();
/** Another account has signed in in this browser since this page was made: nothing is sent from it (components/OtherAccount covers it). */
export const otherHere = (): boolean => { const now = here(); return Boolean(page && now) && page !== now; };
/** The account of this page has signed out since: the site took its cookie away and components/SignOut the mark (a sign-in that
 *  only ran out leaves the mark; a browser that keeps no marks cannot tell, and nothing is said). Asked again when a page comes
 *  back from the browser's history, or into view. */
export const signedOut = (): boolean => { try { return Boolean(page) && !localStorage.getItem('nf_owner') && !signedInUid(); } catch { return false; } };
/** The unsent texts of this browser (localStorage, DRAFT_KEY), for the page of this tab. The page of an account that is not here any more
 *  (a slow one: somebody else signed in, in another tab, while it was on its way) neither reads nor changes them: they are the next
 *  person's by now. Named as in Storage; one that is switched off throws here as well. */
const mine = () => !otherHere() && !signedOut();
/** Said in a line at the foot of the page, once on each page: the browser took nothing, and what is typed there goes with the page. An older
 *  part of it may still stand there and come back (components/Unseen.tsx shows the line). */
export const UNSEEN = 'nf-unseen';
const NOT_KEPT = 'This browser does not keep what you type: its storage is full or switched off. Save or send it before you leave this page.';
let told = '';
const put = (where: () => Storage, k: string, v: string) => {
  try { where().setItem(k, v); } catch (e) { if (told !== location.pathname) { told = location.pathname; window.dispatchEvent(new CustomEvent(UNSEEN, { detail: NOT_KEPT })); } throw e; }
};
/** What a form keeps for this tab only (sessionStorage). */
export const keepInTab = (k: string, v: string) => put(() => sessionStorage, k, v);
export const unsent = {
  getItem: (k: string): string | null => (mine() ? localStorage.getItem(k) : null),
  setItem: (k: string, v: string) => { if (mine()) put(() => localStorage, k, v); },
  /** Not typed words (a press, lib/pressed.ts): nothing is said when the browser keeps nothing. */
  setQuiet: (k: string, v: string): boolean => { try { if (!mine()) return false; localStorage.setItem(k, v); return true; } catch { return false; } },
  removeItem: (k: string) => { if (mine()) localStorage.removeItem(k); },
  keys: (start: string): string[] => { try { return mine() ? Object.keys(localStorage).filter((k) => k.startsWith(start)) : []; } catch { return []; } },
};
/** A name for this tab, the same after a reload, '' where the browser keeps none. (A copied tab starts with the name of the other one:
 *  it only says whose words come first, never whose they are.) */
export const tabName = (): string => { try { const x = sessionStorage.getItem('nf_tab') ?? newKey(); sessionStorage.setItem('nf_tab', x); return x; } catch { return ''; } };
/** Somebody has signed in: with a new page (components/DraftOwner), or in the middle of this one (a guest's code). What another
 *  account left unsent in this browser is forgotten, and the forms of a guest's page keep their drafts for this one from now on
 *  (not those of a page that was another account's until now: the words in them are still that person's). */
export function cameIn(uid: string) {
  const was = page; page = uid;
  try {
    const prev = localStorage.getItem('nf_owner');
    if (prev !== uid) localStorage.setItem('nf_owner', uid);
    if (prev && prev !== uid) { forgetDrafts(); document.cookie = 'nf_mode=; path=/; max-age=0'; }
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
 *  a shared phone never finds the last one's address, phone or notes already filled in. The mark of the account (nf_owner) goes before
 *  them: the form of a bill in another tab keeps what it says (app/invoice/new/kept.ts stay), but not for an account that has left. */
export function forgetDrafts() {
  try { for (const k of Object.keys(localStorage)) if (DRAFT_KEY.test(k)) localStorage.removeItem(k); } catch { /* storage off */ }
  try { for (const k of Object.keys(sessionStorage)) if (BOOK_KEY.test(k)) sessionStorage.removeItem(k); } catch { /* storage off */ }
}
