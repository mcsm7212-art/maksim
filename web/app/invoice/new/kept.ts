import { unsent } from '@/lib/drafts';
import { INV_KINDS, MAX_LINES, sameBill, type BillWords, type InvLine, type Made } from '@/lib/invoices';
export type { Made };
import { parseMoney, parseQty } from '@/lib/money';

/** A line as typed: the quantity and the price stay text while typing ("12." is fine until the next key). */
export type Row = { kind: InvLine['kind']; description: string; qty: string; price: string };
/** What is typed into the form of a bill and not on the site yet, kept in this browser as the quote form keeps its own: it comes back
 *  after a reload or a look at another page. With the lines go the account that wrote them, the agreed price they were written for, and
 *  the save key (a new bill) or the edit number (a draft) they belong to. `was`: the words of the presses that got no answer, a save
 *  that had arrived all the same is known by them. `older`: what was typed before somebody changed the draft, while the pro has not
 *  said yet what becomes of it. */
export type Kept = { uid: string; rows: Row[]; rate: string; note: string; pay: string; due: string; seen: number | null; key?: string; rev?: number; was?: BillWords[]; older?: Kept };

export const placeOf = (what: string) => `nf_draft_bill_${what}`;
/** The kept words of this account, when nothing of them is missing. */
export const readKept = (at: string, uid: string): Kept | null => whole(JSON.parse(unsent.getItem(at) ?? 'null') as Kept | null, uid);
const whole = (d: Kept | null | undefined, uid: string): Kept | null =>
  d && d.uid === uid && Array.isArray(d.rows) && d.rows.length > 0 && d.rows.length <= MAX_LINES && d.rows.every((r) => INV_KINDS.includes(r?.kind) && [r.description, r.qty, r.price].every((x) => typeof x === 'string'))
    && [d.rate, d.note, d.pay, d.due].every((x) => typeof x === 'string') && (d.seen === null || typeof d.seen === 'number') && (d.was === undefined || Array.isArray(d.was)) ? { ...d, older: whole(d.older, uid) ?? undefined } : null;
/** Puts these words into the place; none: the place is empty from now on. Says how they stand there now. */
export const keepAt = (at: string, d: Kept | null | undefined): string | null => {
  const text = d ? JSON.stringify(d) : null;
  try { if (text === null) unsent.removeItem(at); else unsent.setItem(at, text); } catch { /* storage off */ }
  return text;
};
/** The words of this form are over (saved, or taken back to what the page opened with); those of before stay while nobody has decided
 *  about them. `mine`: how this form wrote them. Others stand there: another tab has typed since, and they stay as they are. */
export const wordsOver = (at: string, mine: string | null, older: Kept | null): string | null => {
  try { if (mine !== null && unsent.getItem(at) === mine) return keepAt(at, older); } catch { /* storage off */ }
  return mine;
};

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

/** The words typed for this bill that are not in it, in a place of its own: those typed into the form of a new bill whose first save had
 *  arrived, and only the answer to it was lost, are moved there first, so that the next new bill of the job starts with nothing of them.
 *  Words that say the same as the site are over. `old`: the draft was changed since they were typed, in another tab or by a teammate:
 *  they are shown beside it and never put over it unasked. */
export function waiting(uid: string, booking: string, bill: Made): { at: string; kept: Kept; old: boolean } | null {
  const at = placeOf(bill.id);
  for (const from of [placeOf(booking), `${placeOf(booking)}_more`]) {
    const k = readKept(from, uid); if (!k?.key || k.key !== bill.key) continue;
    // (typed in the form of the draft itself, in another tab: both are kept, the moved ones behind those)
    const own = readKept(at, uid), moved: Kept = { ...k, rev: 0 };
    keepAt(at, !own || own.key === k.key ? moved : behind(own, moved)); keepAt(from, null);
  }
  let kept = readKept(at, uid);
  while (kept && sameBill(typedWords(kept), bill.words)) { kept = kept.older ?? null; keepAt(at, kept); } // (on the site by now; those behind them are not decided about yet)
  return kept && { at, kept, old: bill.status === 'draft' && bill.rev !== (kept.rev ?? 0) && !byLost(kept.was, bill.words) };
}
/** `d`, and behind the words nobody has decided about yet these ones too. */
const behind = (d: Kept, last: Kept): Kept => ({ ...d, older: d.older ? behind(d.older, last) : last });
/** The words typed for a new bill of this job that no bill on the site holds: those of this form first, then those of the other one
 *  (typed for the first bill of the job, and a teammate made one meanwhile), then those for a bill that was voided since (`rest`: what
 *  stays in its place). They go into the form with the save key they had, if that is still free. */
export function forNew(uid: string, booking: string, made: Made[], another: boolean): { at: string; kept: Kept; rest?: Kept } | null {
  const all = made.map((b) => ({ b, x: waiting(uid, booking, b) })), first = placeOf(booking), more = `${first}_more`;
  for (const at of another ? [more, first] : [first, more]) { const kept = readKept(at, uid); if (kept) return { at, kept }; }
  const x = all.find((a) => a.b.status === 'void' && a.x)?.x; if (!x) return null;
  const { key: _k, rev: _r, older: rest, ...kept } = x.kept;
  return { at: x.at, kept, rest };
}
/** Which parts of what was typed the site says in another way: only these are shown beside a draft. */
export function apart(typed: BillWords, site: BillWords): (keyof BillWords)[] {
  return (['items', 'tax_rate', 'due_days', 'payment_instructions', 'notes'] as const).filter((k) => !sameBill({ ...site, [k]: typed[k] }, site));
}
