// Lists show ten records and grow by ten with "Show more" (?n=20), up to two hundred: a page has an end, and the number in
// the address brings one back to the same length after a record was opened.
export const STEP = 10, MOST = 200;
/** Bills are looked for years later: a hundred stand in a list at first, "Show more" brings a hundred more, up to the thousand that one answer of the database holds. */
export const BILLS = { step: 100, most: 1000 };
type Size = { step?: number; most?: number };
/** How many records the address asks for. */
export const howMany = (x: unknown, { step = STEP, most = MOST }: Size = {}): number => Math.min(most, Math.max(step, Math.ceil((Number(x) || step) / step) * step));
/** Ask the database for one more than is shown: whether there are more is known without counting them. */
export const cut = <R>(rows: R[], n: number): { list: R[]; more: boolean } => ({ list: rows.slice(0, n), more: rows.length > n });
/** The same address with a longer list. `key`: a page with two such lists counts the second under a name of its own. */
export function moreHref(path: string, params: Record<string, string | null | undefined>, n: number, key = 'n', { step = STEP, most = MOST }: Size = {}): string {
  const q = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  q.set(key, String(Math.min(most, n + step))); return `${path}?${q}`;
}

/** Keep the lengths of the three invoice lists on sign-in, leaving one-time notices behind. */
export function invoiceLogin(path: '/account/invoices' | '/business/invoices', sp: Partial<Record<'d' | 'p' | 'v', string>>): string {
  const q = new URLSearchParams();
  for (const key of ['d', 'p', 'v'] as const) {
    const n = howMany(sp[key], BILLS);
    if (n > BILLS.step) q.set(key, String(n));
  }
  return `/login?next=${encodeURIComponent(q.size ? `${path}?${q}` : path)}`;
}
