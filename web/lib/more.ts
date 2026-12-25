// Lists show ten records and grow by ten with "Show more" (?n=20), up to two hundred: a page has an end, and the number in
// the address brings one back to the same length after a record was opened.
export const STEP = 10, MOST = 200;
/** How many records the address asks for. */
export const howMany = (x: unknown): number => Math.min(MOST, Math.max(STEP, Math.ceil((Number(x) || STEP) / STEP) * STEP));
/** Ask the database for one more than is shown: whether there are more is known without counting them. */
export const cut = <R>(rows: R[], n: number): { list: R[]; more: boolean } => ({ list: rows.slice(0, n), more: rows.length > n });
/** The same address with a longer list. `key`: a page with two such lists counts the second under a name of its own. */
export function moreHref(path: string, params: Record<string, string | null | undefined>, n: number, key = 'n'): string {
  const q = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  q.set(key, String(Math.min(MOST, n + STEP))); return `${path}?${q}`;
}
