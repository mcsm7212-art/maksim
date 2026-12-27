import { byBack, reopened } from './fields';
import { fingerprint } from './fingerprint';
import { signedInUid } from './today-offline';

/** Unsent texts kept in this browser: chat messages, quotes and profile forms (keys nf_msg_*, nf_quote_*, nf_draft_*), and
 * the list of a chat's quote sends of the last 2 minutes (nf_qsent_*: keys and fingerprints, no text). */
export const DRAFT_KEY = /^nf_(draft|msg|quote|qsent)_/;
/** Everything this tab keeps of what somebody typed here (sessionStorage): requests that are not sent yet, with job, notes, address, phone, name and
 *  photos (nf_book_<pro|company>…, nf_book_ask and the like), the guest's name and email, a guest's comment (components/CommentForm), the email a
 *  sign-in code went to (lib/code-kept), the picture of a search by photo. */
const TAB_KEY = /^nf_(book_|say_|code$|photo$)/;
/** The draft of one booking form (`who`: the slug of the pro or of the company; a pro and a company may have the same one), and beside it its
 *  photos (components/PhotoPicker). `from`: the order it follows ("Pick another time", "Book again"): the words, answers and photos of that
 *  one never come into the request after another. */
export const bookKey = (who: { pro?: string; company?: string }, estimate: boolean, from = '') => `nf_book_${who.pro ?? `co_${who.company ?? ''}`}${estimate ? '_e' : ''}${from ? `_${from}` : ''}`;
export const picsKey = (draft: string) => `${draft}_pics`;
/** Where the photos stay that were picked in a form which keeps its words under this name (components/KeepForm): in this tab, until it is sent. */
export const formPics = (id: string) => picsKey(formWords(id));
/** …and the words of a form with photos once more, beside them. The words of a form belong to the whole browser: another tab with the same form writes over them, and
 *  after a reload its words, with the pro chosen there, stood beside the photos of this one. */
export const formWords = (id: string) => `nf_book_form_${id}`;
/** What a booking request and an estimate request to the same pro have in common, the job, the words, the quick answers and the photos, as a short
 *  print. It stands in the draft of the booking (`_went`) once they went along into the estimate: the same ones do not go a second time, and what
 *  the client changes after that is new (components/CarryDraft, app/book/BookForm). '' when there is nothing of the kind. */
export function carryPrint(d: Record<string, string> | null, p: { urls?: string[]; pics?: string[] } | null): string {
  const words = [d?.svc, d?.qa, d?.notes].map((x) => (typeof x === 'string' ? x.trim() : '')), shots = [...(p?.urls ?? []), ...(p?.pics ?? []).map((x) => String(x.length))];
  return words.some(Boolean) || shots.length ? fingerprint(JSON.stringify([words, shots])) : '';
}
/** Marks in this tab that "Sign out" was pressed here, until the next page (components/SignOut, components/DraftOwner). */
export const LEFT = 'nf_left';
/** Whose account this browser is in: '' for a guest, and still the account after a sign-in that only ran out (components/DraftOwner,
 *  components/SignOut). */
export const draftOwner = (): string => { try { return localStorage.getItem('nf_owner') ?? ''; } catch { return ''; } };
/** What a form keeps in this tab carries the account whose page it was (`_uid`: writer() when the page was opened; a guest's
 *  belongs to whoever signs in next). Somebody else is here now, signed in in another tab maybe: the draft and its photos are
 *  forgotten, and the answer is true. */
export function dropForeign(key: string): boolean {
  afterOut();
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
  // (components/Unseen answers for it; while the page is still coming alive nobody has heard it, and it is said with the next letter)
  try { where().setItem(k, v); } catch (e) { if (told !== location.pathname && !window.dispatchEvent(new CustomEvent(UNSEEN, { detail: NOT_KEPT, cancelable: true }))) told = location.pathname; throw e; }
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
const atKey = (id: string) => `nf_draft_${id}_at`;
/** A new profile or company (a form with components/FormDraft) that was begun in this browser and is not sent: words in its fields, or only a photo, an area on the map, a job of
 *  one's own. */
export const begun = (id: string): boolean => {
  const has = (part: string, sign: RegExp) => { try { return sign.test(unsent.getItem(`nf_draft_${id}${part}`) ?? ''); } catch { return false; } };
  return has('', /":/) || has('_photo', /http/) || has('_work', /http/) || has('_map', /\d/) || has('_custom', /"name":"[^"]/);
};
/** What the address of that form says beside its place: the invite, the trade. One that was begun with them and is opened again without them keeps them (`beganAt`: for the way back). */
export const standsAt = (id: string) => { try { if (location.search) unsent.setQuiet(atKey(id), location.search); else if (!begun(id)) unsent.removeItem(atKey(id)); } catch { /* storage off */ } };
export const beganAt = (id: string): string => { try { return unsent.getItem(atKey(id)) ?? ''; } catch { return ''; } };
/** A name for this tab, the same after a reload, '' where the browser keeps none. (A copied tab starts with the name of the other one:
 *  it only says whose words come first, never whose they are.) */
export const tabName = (): string => { try { const x = sessionStorage.getItem('nf_tab') ?? newKey(); sessionStorage.setItem('nf_tab', x); return x; } catch { return ''; } };
let changed = false;
/** This page came for somebody who signed in over another account here: what the site's cookies said of that one (the place of the search) stands on it once more. */
export const newPerson = () => changed;
/** Somebody has signed in: with a new page (components/DraftOwner), or in the middle of this one (a guest's code). What another
 *  account left unsent in this browser is forgotten, and the forms of a guest's page keep their drafts for this one from now on
 *  (not those of a page that was another account's until now: the words in them are still that person's). */
export function cameIn(uid: string) {
  const was = page; page = uid;
  try {
    const prev = localStorage.getItem('nf_owner');
    if (prev !== uid) localStorage.setItem('nf_owner', uid);
    if (prev && prev !== uid) { forgetDrafts(); changed = true; for (const c of ['nf_mode', 'nf_loc']) document.cookie = `${c}=; path=/; max-age=0`; }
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
 *  a shared phone never finds the last one's address, phone or notes already filled in, nor the pros they had ticked to compare. The mark of the account (nf_owner) goes before
 *  them: the form of a bill in another tab keeps what it says (app/invoice/new/kept.ts stay), but not for an account that has left. */
export function forgetDrafts() {
  try { for (const k of Object.keys(localStorage)) if (DRAFT_KEY.test(k) || k === 'nf_cmp') localStorage.removeItem(k); } catch { /* storage off */ }
  forgetTab();
  try { const x = newKey(); localStorage.setItem(OUT, x); sessionStorage.setItem(OUT, x); sessionStorage.setItem(OLD, '1'); } catch { /* storage off */ } // (for the other tabs: afterOut)
}
/** The last time this browser forgot (a new value each time), and in a tab the one it knows of ('': none yet). */
const OUT = 'nf_out';
/** Pages of somebody who has left lie in this tab's history. */
const OLD = 'nf_old';
/** By the name of an entry of this tab's history (components/RouteMemory): the last time of `OUT` that its page knew of when it was left. */
const GENS = 'nf_gens', gens = (): Record<string, string> => { try { return (JSON.parse(sessionStorage.getItem(GENS) ?? '{}') as Record<string, string> | null) ?? {}; } catch { return {}; } };
const entry = () => (history.state as { nfk?: string } | null)?.nfk ?? '';
/** The page is left now (components/DraftOwner). `out`: what it knew of. Before anybody has signed out here there is nothing to tell apart. */
export function leaves(out: string) {
  const k = entry(); if (!k || !out) return; const all = gens(); delete all[k]; all[k] = out;
  for (const x of Object.keys(all).slice(0, -60)) delete all[x];
  try { sessionStorage.setItem(GENS, JSON.stringify(all)); } catch { /* storage off */ }
}
export const lastOut = (): string => { try { return localStorage.getItem(OUT) ?? ''; } catch { return ''; } };
const forgetTab = () => { try { for (const k of Object.keys(sessionStorage)) if (TAB_KEY.test(k)) sessionStorage.removeItem(k); } catch { /* storage off */ } };
/** Somebody signed out in another tab of this browser, or another account came in there, since this tab looked last. What it keeps goes too, before
 *  anything reads it: the words, the name and the email of a guest carry no account, so nothing else tells them from the next person's. */
export function afterOut() {
  try {
    const x = localStorage.getItem(OUT) ?? '', was = sessionStorage.getItem(OUT); if (was === x) return;
    sessionStorage.setItem(OUT, x); if (!x) return; forgetTab(); if (was !== null) sessionStorage.setItem(OLD, '1'); // (null: a tab that has just been opened)
  } catch { /* storage off */ }
}
/** "Sign out" was pressed before this site's script was there: nothing here has forgotten anything. The site's answer leaves a mark (app/auth/signout),
 *  and the next page forgets in its place (components/DraftOwner). */
export const outMark = () => /(^|; )nf_left=/.test(document.cookie);
export const dropOutMark = () => { document.cookie = 'nf_left=; Max-Age=0; path=/; SameSite=Lax'; };
let old = false;
/** Are the words in the fields of this page those of somebody who has left? "Back" opens a page of theirs anew, for whoever is here now, and the browser
 *  itself fills in what was typed there; so may a tab that was open while somebody signed out in another one. (A page that was left after that is one of
 *  who is here now, and so is a page that is only loaded again.) Asked before afterOut, and once yes, it stays so for this page. */
export function oldWords(): boolean {
  if (old) return true;
  try { const x = lastOut(), was = sessionStorage.getItem(OUT); old = Boolean(x && was !== null && was !== x) || (reopened() && outMark()) || (byBack() && sessionStorage.getItem(OLD) === '1' && gens()[entry()] !== x); } catch { /* storage off */ }
  return old;
}
