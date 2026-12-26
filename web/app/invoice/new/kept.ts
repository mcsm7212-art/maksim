import { tabName, unsent } from '@/lib/drafts';
import { INV_KINDS, MAX_LINES, sameBill, type BillWords, type InvLine, type Made } from '@/lib/invoices';
export type { Made };
import { parseMoney, parseQty } from '@/lib/money';

/** A line as typed: the quantity and the price stay text while typing ("12." is fine until the next key). */
export type Row = { kind: InvLine['kind']; description: string; qty: string; price: string };
/** What is typed into one form of a bill and not on the site yet, kept in this browser as the quote form keeps its own: it comes back
 *  after a reload or a look at another page. Every open form writes a place of its own, so two tabs with the same bill never write over
 *  each other. With the lines go the account that wrote them, the agreed price they were written for, and the bill they are for: the
 *  save key (a new one), or the draft with its edit number. `was`: the words of the presses that got no answer, a save that had
 *  arrived all the same is known by them. `tab`, `time`: where and when. */
export type Kept = { uid: string; rows: Row[]; rate: string; note: string; pay: string; due: string; seen: number | null; key?: string; bill?: string; rev?: number; was?: BillWords[]; tab: string; time: number };
/** Where words stand in this browser, and as which text (another tab may have typed since it was read). */
export type Place = { place: string; raw: string | null };
/** `old`: the draft was changed since they were typed, in another tab or by a teammate: they are shown beside it, never put over it
 *  unasked. */
export type Held = Kept & { place: string; raw: string; old: boolean };

const PLACE = 'nf_draft_bill_';
/** The place of one form (`form`: its own random name) for a bill of this job. */
export const placeOf = (booking: string, form: string) => `${PLACE}${booking}_${form}`;
/** The kept words of this account, when nothing of them is missing. */
const whole = (raw: string | null, uid: string): Kept | null => {
  let d: Kept | null; try { d = JSON.parse(raw ?? 'null'); } catch { return null; }
  return d && d.uid === uid && Array.isArray(d.rows) && d.rows.length > 0 && d.rows.length <= MAX_LINES && d.rows.every((r) => INV_KINDS.includes(r?.kind) && [r.description, r.qty, r.price].every((x) => typeof x === 'string'))
    && [d.rate, d.note, d.pay, d.due].every((x) => typeof x === 'string') && (d.seen === null || typeof d.seen === 'number') && (d.was === undefined || (Array.isArray(d.was) && d.was.every((w) => Array.isArray(w?.items)))) ? d : null;
};
/** Writes the words of a form into its place. Says how they stand there now; null: the browser takes nothing (its storage is off or
 *  full), and what stood there before stays. */
export function write(place: string, k: Omit<Kept, 'tab' | 'time'>): string | null {
  const raw = JSON.stringify({ ...k, tab: tabName(), time: Date.now() });
  try { unsent.setItem(place, raw); return unsent.getItem(place) === raw ? raw : null; } catch { return null; }
}
/** Takes these words away, if they still are the ones that were read or written here. */
export function forget({ place, raw }: Place): boolean {
  try { if (raw === null || unsent.getItem(place) !== raw) return false; unsent.removeItem(place); return true; } catch { return false; }
}
/** These words go into a form, and from now on they are kept as the form's own. A browser that takes nothing more leaves them where they
 *  are, and the form goes on there. */
export function move(k: Held, place: string, as: Omit<Kept, 'tab' | 'time'>): Place {
  const raw = write(place, as); if (raw === null) return { place: k.place, raw: k.raw };
  if (k.place !== place) forget(k);
  return { place, raw };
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

/** Everything this browser keeps for the bills of a job: what was typed in this tab first, then the newest. */
function held(uid: string, booking: string): Held[] {
  const tab = tabName(), own = (k: Kept) => Number(Boolean(tab) && k.tab === tab);
  return unsent.keys(`${PLACE}${booking}_`).flatMap((place) => { const raw = unsent.getItem(place), k = whole(raw, uid); return k ? [{ ...k, place, raw: raw!, old: false }] : []; })
    .sort((a, b) => own(b) - own(a) || (b.time || 0) - (a.time || 0));
}
const isOf = (k: Kept, b: Made) => (k.bill ? k.bill === b.id : Boolean(k.key) && k.key === b.key);
/** The words typed for this bill that are not in it, also those from the form that made it (its save key), when only the answer to that
 *  save was lost. Words that say the same as the site are over. Those that go on from what the site says now stand first: typed for this
 *  version of the draft, or for one that a press without an answer has saved. */
export function waiting(uid: string, booking: string, b: Made): Held[] {
  const all = held(uid, booking).filter((k) => isOf(k, b)).filter((k) => !sameBill(typedWords(k), b.words) || (forget(k), false))
    .map((k) => ({ ...k, old: b.status === 'draft' && !(k.bill === b.id && k.rev === b.rev) && !byLost(k.was, b.words) }));
  return [...all.filter((k) => !k.old), ...all.filter((k) => k.old)];
}
/** What the form of the draft `id`, or of a new bill of this job, finds in this browser, the words that go into it first. For a new one:
 *  what was typed for a bill that is not on the site (a teammate may have made another one meanwhile), then for one that was voided since:
 *  the new bill starts from those without the save key and the edit number they had. */
export function forForm(uid: string, booking: string, made: Made[], id?: string): Held[] {
  if (id) { const b = made.find((x) => x.id === id); return b ? waiting(uid, booking, b) : []; }
  const gone = made.filter((b) => b.status === 'void').flatMap((b) => waiting(uid, booking, b)).map(({ key: _k, bill: _b, rev: _r, was: _w, ...k }) => k);
  return [...held(uid, booking).filter((k) => !made.some((b) => isOf(k, b)) && !k.bill), ...gone];
}
/** Which parts of what was typed the site says in another way: only these are shown beside a bill. */
export function apart(typed: BillWords, site: BillWords): (keyof BillWords)[] {
  return (['items', 'tax_rate', 'due_days', 'payment_instructions', 'notes'] as const).filter((k) => !sameBill({ ...site, [k]: typed[k] }, site));
}
