import { unsent } from '@/lib/drafts';
import { INV_KINDS, MAX_LINES, sameBill, type BillWords, type InvLine } from '@/lib/invoices';
import { parseMoney, parseQty } from '@/lib/money';

/** A line as typed: the quantity and the price stay text while typing ("12." is fine until the next key). */
export type Row = { kind: InvLine['kind']; description: string; qty: string; price: string };
/** What is typed into the form of a bill and not on the site yet, kept in this browser as the quote form keeps its own: it comes back
 *  after a reload or a look at another page. With the lines go the account that wrote them, the agreed price they were written for, and
 *  the save key (a new bill) or the edit number (a draft) they belong to. `was`: the words of the presses that got no answer, a save
 *  that had arrived all the same is known by them. */
export type Kept = { uid: string; rows: Row[]; rate: string; note: string; pay: string; due: string; seen: number | null; key?: string; rev?: number; was?: BillWords[] };
/** A bill of this job as it stands on the site. */
export type Made = { key: string | null; id: string; status: string; rev: number; words: BillWords };

export const placeOf = (what: string) => `nf_draft_bill_${what}`;
export const readKept = (at: string, uid: string): Kept | null => {
  const d = JSON.parse(unsent.getItem(at) ?? 'null') as Kept | null;
  return d && d.uid === uid && Array.isArray(d.rows) && d.rows.length > 0 && d.rows.length <= MAX_LINES && d.rows.every((r) => INV_KINDS.includes(r?.kind) && [r.description, r.qty, r.price].every((x) => typeof x === 'string'))
    && [d.rate, d.note, d.pay, d.due].every((x) => typeof x === 'string') && (d.seen === null || typeof d.seen === 'number') && (d.was === undefined || Array.isArray(d.was)) ? d : null;
};
export const forget = (at: string) => { try { unsent.removeItem(at); } catch { /* storage off */ } };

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

/** The words typed for this bill that are not in it: into its own form, or into the form of a new bill whose first save had arrived
 *  and only the answer to it was lost. Those that say the same as the site are over, and so are the ones for a draft that somebody
 *  else has changed since: they are not put over it. */
export function waiting(uid: string, booking: string, bill: Made): { at: string; kept: Kept } | null {
  const mine = placeOf(bill.id);
  for (const at of [mine, placeOf(booking), `${placeOf(booking)}_more`]) {
    const kept = readKept(at, uid); if (!kept || (at !== mine && (!kept.key || kept.key !== bill.key))) continue;
    if (!sameBill(typedWords(kept), bill.words) && (bill.status !== 'draft' || bill.rev === (at === mine ? kept.rev : 0) || byLost(kept.was, bill.words))) return { at, kept };
    forget(at);
  }
  return null;
}
