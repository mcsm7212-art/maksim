// What the booking form names as the cost goes along with the request (its hidden field `costs`): a price the pro raised while the page
// stood open is said before anything is sent, and the next press agrees to it. No server code here: the form writes it, the site
// (app/book/actions.ts) reads it and compares.
export type Costs = {
  /** the job and the time these numbers were said for (as the fields `svc` and `t`): others are not compared */ job: string; t: string;
  /** the pro's own price of the job, as the list shows it (null: none, it comes in the quote) */ price: number | null;
  /** the visit fee (0: none, null: not set) */ fee: number | null; /** the extra for a visit of today */ today: number | null; /** the pro's smallest job */ least: number | null;
};
export type Rise = { k: 'price' | 'fee' | 'today' | 'least'; was: number | null; now: number | null };

const sum = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
/** The field as it came; null: a page without it (a company's form, an older page), then nothing is compared. */
export function costsRead(v: string): Costs | null {
  try { const c = JSON.parse(v || 'null'); return c && typeof c === 'object' ? { job: String(c.job ?? ''), t: String(c.t ?? ''), price: sum(c.price), fee: sum(c.fee), today: sum(c.today), least: sum(c.least) } : null; } catch { return null; }
}
/** What costs the client more now than the form said, and what is named only now or not any more. A lower price needs no word. */
export function dearer(was: Costs, now: Costs): Rise[] {
  const out: Rise[] = [], add = (k: Rise['k']) => out.push({ k, was: was[k], now: now[k] });
  const more = (a: number | null, b: number | null) => (a == null || b == null ? a !== b : b > a);
  if (was.job === now.job && more(was.price, now.price)) add('price');
  if (more(was.fee, now.fee) && !(was.fee == null && now.fee === 0)) add('fee'); // ("no visit fee" where none was set before is good news)
  if (was.t === now.t && (now.today ?? 0) > (was.today ?? 0)) add('today');
  if (!out.some((x) => x.k === 'price') && (now.least ?? 0) > (was.least ?? 0)) add('least');
  return out;
}
