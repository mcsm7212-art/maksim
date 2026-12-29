import { draftOwner, newKey, tabName, unsent } from '@/lib/drafts';
import { fingerprint } from '@/lib/fingerprint';
import { INV_KINDS, MAX_LINES, sameBill, sameForm, type BillWords, type InvLine, type Made } from '@/lib/invoices';
export type { Made };
import { parseMoney, parseQty } from '@/lib/money';

/** A line as typed: the quantity and the price stay text while typing ("12." is fine until the next key). */
export type Row = { kind: InvLine['kind']; description: string; qty: string; price: string };
/** Prices in the form are unsigned. A stored credit can have either sign, and the kind already carries it. */
export const invoiceRows = (lines: InvLine[], editing: boolean): Row[] => lines.map((l) => ({
  kind: l.kind, description: l.description, qty: l.qty ? String(l.qty) : '',
  price: Number(l.price) || (editing && l.description) ? Math.abs(Number(l.price)).toFixed(2) : '',
}));
/** What is typed into one form of a bill and not on the site yet, kept in this browser as the quote form keeps its own: it comes back
 *  after a reload or a look at another page. Every open form writes a place of its own, so two tabs with the same bill never write over
 *  each other. With the lines go the account that wrote them, the agreed price they were written for, and the bill they are for: the
 *  save key (a new one), or the draft with its edit number. `was`: the words of the presses that got no answer, a save that had
 *  arrived all the same is known by them. `from`: where they began: one name for all that is typed on from there, also in another tab that
 *  went on from it; "Start over" begins anew. `took`: the words of other forms these go on from (markOf). `tab`, `time`: where and when. */
export type Kept = { uid: string; rows: Row[]; rate: string; note: string; pay: string; due: string; seen: number | null; key?: string; bill?: string; rev?: number; was?: BillWords[]; from?: string; took?: string[]; tab: string; time: number };
/** Where words stand in this browser, and as which text (another tab may have typed since it was read). */
export type Place = { place: string; raw: string | null };
/** `m`: what they are known by (markOf). `old`: the draft was changed since they were typed, in another tab or by a teammate: they are shown
 *  beside it, never put over it unasked. */
export type Held = Kept & { place: string; raw: string; m: string; old: boolean };

const PLACE = 'nf_draft_bill_', OVER = `${PLACE}over`;
/** The place of one form (`form`: its own random name) for a bill of this job. */
export const placeOf = (booking: string, form: string) => `${PLACE}${booking}_${form}`;
/** Another place for the same job, when somebody else's words stand in this one. */
const another = (place: string) => place.slice(0, place.lastIndexOf('_') + 1) + newKey();
/** The kept words of this account, when nothing of them is missing. */
const whole = (raw: string | null, uid: string): Kept | null => {
  let d: Kept | null; try { d = JSON.parse(raw ?? 'null'); } catch { return null; }
  return d && d.uid === uid && Array.isArray(d.rows) && d.rows.length > 0 && d.rows.length <= MAX_LINES && d.rows.every((r) => INV_KINDS.includes(r?.kind) && [r.description, r.qty, r.price].every((x) => typeof x === 'string'))
    && [d.rate, d.note, d.pay, d.due].every((x) => typeof x === 'string') && (d.seen === null || typeof d.seen === 'number')
    && [d.key, d.bill].every((x) => x == null || typeof x === 'string') && (d.rev == null || Number.isInteger(d.rev))
    && (d.was === undefined || (Array.isArray(d.was) && d.was.every((w) => Array.isArray(w?.items)
      && w.items.every((l) => typeof l?.description === 'string' && INV_KINDS.includes(l.kind))
      && [w.notes, w.payment_instructions].every((x) => x == null || typeof x === 'string'))))
    && (d.from === undefined || typeof d.from === 'string') && (d.took === undefined || (Array.isArray(d.took) && d.took.every((x) => typeof x === 'string'))) ? d : null;
};
/** What the words of a form say, and for which bill. */
const says = (k: Pick<Kept, 'rows' | 'rate' | 'note' | 'pay' | 'due' | 'key' | 'bill'>): string =>
  JSON.stringify([k.bill ?? k.key?.slice(0, 32) ?? '', k.rows.map((r) => [r.kind, r.description, r.qty, r.price]), k.rate, k.note, k.pay, k.due]);
/** What they are known by: what they say, and where they began. The same words in another tab that went on from them, or in the same one after
 *  a reload, are the same; typed on they are others, and so are the very same ones typed again after "Start over": those are not over when
 *  that other tab saves what it made of the first ones. */
const markOf = (k: Parameters<typeof says>[0] & Pick<Kept, 'from'>): string => fingerprint(`${says(k)} ${k.from ?? ''}`);
/** Words that are over (settle), the newest first: a form that still says them in another tab, or that comes back out of the history of the
 *  browser, does not keep them any more. */
const overs = (): string[] => { try { const x: unknown = JSON.parse(unsent.getItem(OVER) ?? '[]'); return Array.isArray(x) ? x.filter((m): m is string => typeof m === 'string') : []; } catch { return []; } };
const setOvers = (x: string[]) => { try { unsent.setItem(OVER, JSON.stringify([...new Set(x)].slice(0, 60))); } catch { /* full */ } };
/** Writes the words of a form into its place. Says where and how they stand now; null: the browser takes nothing (its storage is off or
 *  full), and what stood there before stays. Another form has written there since (two of them may share a place, see move): it keeps the
 *  place, and these words get a new one. */
export function write(at: Place, k: Omit<Kept, 'tab' | 'time'>): Place | null {
  const m = markOf(k), took = k.took?.filter((x) => x !== m); // (nothing goes on from itself)
  const raw = JSON.stringify({ ...k, took: took?.length ? took : undefined, tab: tabName(), time: Date.now() });
  let there: string | null = null; try { there = unsent.getItem(at.place); } catch { /* storage off: the write below fails too, and says so (lib/drafts.ts) */ }
  try {
    const place = there === null || there === at.raw ? at.place : another(at.place);
    unsent.setItem(place, raw); if (unsent.getItem(place) !== raw) return null;
    const x = overs(); if (x.includes(m)) setOvers(x.filter((y) => y !== m)); // typed anew
    return { place, raw };
  } catch { return null; }
}
/** Takes these words out of the place, if they still are the ones that were read or written here. */
export function forget({ place, raw }: Place): boolean {
  try { if (raw === null || unsent.getItem(place) !== raw) return false; unsent.removeItem(place); return true; } catch { return false; }
}
/** Takes these words out of this browser, every copy of them but the one in `not`. A form that is still open with them puts its own back
 *  (stay). */
export function clear(uid: string, marks: string[], not?: string) {
  if (marks.length) for (const place of unsent.keys(PLACE)) try { const k = whole(unsent.getItem(place), uid); if (k && place !== not && marks.includes(markOf(k))) unsent.removeItem(place); } catch { /* storage off */ }
}
/** These words go into a form, and from now on they are kept as the form's own. A browser that takes nothing more leaves them where they
 *  are, and the form goes on there. */
export function move(k: Held, own: Place, as: Omit<Kept, 'tab' | 'time'>): Place {
  const at = write(own, as); if (!at) return { place: k.place, raw: k.raw };
  clear(k.uid, [k.m, ...(k.took ?? [])], at.place);
  return at;
}
/** The form that wrote these words is still open, and another one took them over (a second tab with the same bill): they stand here as well,
 *  the very same text. Not when they are over by now (`raw`: null), and not when the pro has signed out since: then they are forgotten. */
export function stay(own: Place, uid: string): Place {
  try {
    const there = own.raw === null || draftOwner() !== uid ? own.raw : unsent.getItem(own.place); if (there === own.raw) return own;
    if (marksAt(own, uid).every((m) => overs().includes(m))) return { ...own, raw: null };
    const place = there === null ? own.place : another(own.place);
    unsent.setItem(place, own.raw!); return unsent.getItem(place) === own.raw ? { ...own, place } : own;
  } catch { return own; }
}
/** What the words that a form keeps are known by, if it keeps any. */
export const marksAt = (at: Place, uid: string): string[] => { const k = whole(at.raw, uid); return k ? [markOf(k)] : []; };
/** These words are over: they are on the site now, or the pro dropped them. Those typed on since stay. */
export function settle(uid: string, marks: string[]) { if (marks.length) { setOvers([...marks, ...overs()]); clear(uid, marks); } }
/** Takes these words away for good, if they still are the ones that were read here, wherever this browser has them, and the ones they go on
 *  from. */
export function drop(k: Held): boolean {
  try {
    const it = whole(unsent.getItem(k.place), k.uid); if (!it || unsent.getItem(k.place) !== k.raw) return false;
    const same = unsent.keys(PLACE).flatMap((place) => { const x = whole(unsent.getItem(place), k.uid); return x && says(x) === says(it) ? [markOf(x)] : []; });
    settle(k.uid, [...same, ...(k.took ?? [])]); return true;
  } catch { return false; }
}

/** A line with neither words nor a price is no line. */
export const emptyRow = (r: Row) => !r.description.trim() && (!r.price.trim() || parseMoney(r.price) === 0);
export const rateOf = (rate: string) => Number(rate.replace(',', '.') || 0);
/** What a form of a bill says, read as it is sent. */
export const typedWords = (k: Pick<Kept, 'rows' | 'rate' | 'note' | 'pay' | 'due'>): BillWords => ({
  items: k.rows.filter((r) => !emptyRow(r)).map((r) => ({ kind: r.kind, description: r.description.trim(), qty: parseQty(r.qty), price: parseMoney(r.price) })),
  tax_rate: rateOf(k.rate), due_days: Number(k.due) || 0, notes: k.note, payment_instructions: k.pay,
});
/** Is what stands on the site what a press without an answer had sent? */
export const byLost = (was: BillWords[] | undefined, site: BillWords) => Boolean(was?.some((w) => sameBill(w, site)));

/** Everything this browser keeps for the bills of a job: what was typed in this tab first, then the newest. Words of another tab that a form
 *  has gone on from are in there already. */
function held(uid: string, booking: string, include?: (k: Held) => boolean): Held[] {
  const tab = tabName(), own = (k: Kept) => Number(Boolean(tab) && k.tab === tab);
  const entries = unsent.keys(`${PLACE}${booking}_`).flatMap((place): Held[] => { const raw = unsent.getItem(place), k = whole(raw, uid); return k ? [{ ...k, place, raw: raw!, m: markOf(k), old: false }] : []; });
  // A copy that is already on the site must not conceal a different version still in another tab.
  const all = include ? entries.filter(include) : entries;
  const took = new Set(all.flatMap((k) => k.took ?? []));
  return all.filter((k) => own(k) || !took.has(k.m)).sort((a, b) => own(b) - own(a) || (b.time || 0) - (a.time || 0));
}
/** Two forms may say the same: it is shown once. */
const once = (all: Held[]) => all.filter((k, i) => all.findIndex((x) => says(x) === says(k)) === i);
/** The bill these words are for: the draft they were typed into, else the last one their form has made. `made`: the job's bills, the newest
 *  first. */
type Bill = Pick<Made, 'id' | 'key'>;
const billOf = (k: Kept, made: Bill[]) => made.find((b) => (k.bill ? b.id === k.bill : sameForm(k.key, b.key)));
/** The words typed for this bill that are not in it, also those from the form that made it (its save key), when only the answer to that
 *  save was lost. Words that say the same as the site are over. Those that go on from what the site says now stand first: typed for this
 *  version of the draft, or for one that a press without an answer has saved. */
export function waiting(uid: string, booking: string, b: Made, made: Bill[]): Held[] {
  const all = held(uid, booking, (k) => {
    if (billOf(k, made)?.id !== b.id) return false;
    if (!sameBill(typedWords(k), b.words)) return true;
    // A tab may be showing a previous revision. A correction back to the original text is still needed
    // when a different save got no answer and the page may predate that save.
    const beforeEdit = k.rev != null && b.rev < k.rev;
    const unresolved = k.was?.some((w) => !sameBill(w, b.words)) && (k.rev == null || b.rev <= k.rev);
    // Reading is not “Drop these changes”: forget only this exact copy, never the edits it started from.
    if (b.status !== 'draft' || (!beforeEdit && !unresolved)) forget(k);
    return false;
  }).map((k) => ({ ...k, old: b.status === 'draft' && !(k.bill === b.id && k.rev === b.rev) && !byLost(k.was, b.words) }));
  return once([...all.filter((k) => !k.old), ...all.filter((k) => k.old)]);
}
/** What the form of the draft `id`, or of a new bill of this job, finds in this browser, the words that go into it first. For a new one:
 *  what was typed for a bill that is not on the site (a teammate may have made another one meanwhile), then for one that was voided since:
 *  the new bill starts from those without the save key and the edit number they had. */
export function forForm(uid: string, booking: string, made: Made[], id?: string): Held[] {
  if (id) { const b = made.find((x) => x.id === id); return b ? waiting(uid, booking, b, made) : []; }
  const gone = made.filter((b) => b.status === 'void').flatMap((b) => waiting(uid, booking, b, made)).map(({ key: _k, bill: _b, rev: _r, was: _w, ...k }) => k);
  return once([...held(uid, booking).filter((k) => !billOf(k, made) && !k.bill), ...gone]);
}
/** Which parts of what was typed the site says in another way: only these are shown beside a bill. */
export function apart(typed: BillWords, site: BillWords): (keyof BillWords)[] {
  return (['items', 'tax_rate', 'due_days', 'payment_instructions', 'notes'] as const).filter((k) => !sameBill({ ...site, [k]: typed[k] }, site));
}
