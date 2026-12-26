import type { Piece } from './book-made';

/**
 * A request of the booking form had arrived with the first press, only the answer was lost, and by the next one the form said
 * something else. That order opens, and what it does not hold must not be gone: it waits in this tab for the order page, which
 * shows it with a button to take it into the chat (components/LaterWords). It goes with the other drafts at a sign-out, or when
 * another account signs in (lib/drafts BOOK_KEY).
 */
export type Later = { _uid: string; at: number; /** the job by its name */ job: string; t: string; day: string; notes: string; qa: string; address: string; phone: string; photos: string[]; /** photos added after it did not come back with the page */ lost?: boolean };
export const laterKey = (order: string) => `nf_book_later_${order}`;
export function keepLater(order: string, uid: string, job: string, get: (k: string) => string, photos: string[], lost = false) {
  const d: Later = { _uid: uid, at: Date.now(), job, t: get('t'), day: get('day'), notes: get('notes'), qa: get('qa'), address: get('address'), phone: get('phone'), photos, lost };
  try { sessionStorage.setItem(laterKey(order), JSON.stringify(d)); } catch { /* storage off */ }
}
/** The page of a request that had arrived already; `not`: what the form says and the request does not. */
export const madePage = (o: { id: string; not: Piece[] }) => `/orders/${o.id}?sent=${o.not.length ? `was&not=${o.not.join('.')}` : '1'}`;
