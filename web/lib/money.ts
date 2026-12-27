// Money as people type it and as the site shows it (quotes and invoices).

/** What a person typed in an amount field, read as dollars to the cent. "12.50", "12,50" (a decimal comma), "$1,250",
 *  "1,250.50" (thousands commas), "1 250" (thousands spaces) and one dollar sign before or after all work; empty is 0.
 *  Anything else (three decimals, letters, two points, a minus, a space or a dollar sign inside: "12 50", "$100 $200") is
 *  NaN, so the form can ask "type it like 12.50" instead of guessing: dropping the decimal point once turned $12.50 into
 *  $1,250, and so did dropping the space in "12 50" (Codex Part 6 review 16). A thousands group never follows a lone 0:
 *  "0,250" is NaN, never $250 (Codex Part 6 review 21). */
export function parseMoney(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? cents(raw) : NaN;
  const s = String(raw ?? '').replace(/^[\s\u00a0\u202f]+|[\s\u00a0\u202f]+$/g, '').replace(/^\$[\s\u00a0\u202f]*|[\s\u00a0\u202f]*\$$/, '');
  if (!s) return 0;
  const n = plainNumber(s);
  return n === null ? NaN : cents(Number(n));
}

/** A price of a list, a photo or the terms, as a person types it: whole dollars ("450,00" is $450, "215.50" is $216). Null: nothing was
 *  written, or 0 (no price). NaN: it cannot be read, so the form says how to write it and nothing is saved by a guess. */
export function typedPrice(raw: unknown): number | null {
  const s = String(raw ?? '').trim(), n = /\d/.test(s) || !s ? parseMoney(s) : NaN;
  return n > 0 ? Math.max(1, Math.round(n)) : Number.isNaN(n) ? NaN : null;
}

/** A quantity as people type it in an invoice line: "2", "1.5", "1,5" (a decimal comma), "1,000" or "1 000" (a
 *  thousand: reading every comma as a decimal point made "1,000" one and "1,250" 1.25, Codex Part 6 review 21). NaN for
 *  anything else and for an empty box, so the form asks for the quantity again. "12." (still typing) is 12. */
export function parseQty(raw: string | null | undefined): number {
  const n = plainNumber(String(raw ?? '').replace(/^[\s\u00a0\u202f]+|[\s\u00a0\u202f]+$/g, ''));
  return n === null || n === '' ? NaN : Number(n);
}

/** The number in an amount or a quantity as typed, without its separators ("1,250.50" → "1250.50"); null when it is
 *  not written like one. At most two decimals; a comma before one or two digits at the end is a decimal comma. */
function plainNumber(s: string): string | null {
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d{1,2})?$/.test(s)) return s.replace(/,/g, '');
  if (/^[1-9]\d{0,2}([ \u00a0\u202f]\d{3})+([.,]\d{1,2})?$/.test(s)) return s.replace(/[ \u00a0\u202f]/g, '').replace(',', '.');
  if (/^\d+,\d{1,2}$/.test(s)) return s.replace(',', '.');
  if (/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(s)) return s;
  return s === '' ? '' : null;
}

/** A sum of money rounded to the cent the way the database rounds numeric(10,2) (half away from zero). */
export const cents = (n: number) => Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9) / 100;

/** "$1,250.00" on every page and in every language (es and ru pages show dollars the US way too). */
export const usd = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A sum as people say it: "$1,050", with cents only when there are some ("$1,050.50"), for totals on Today. */
export const usdShort = (n: number) => { const c = cents(n); return (c < 0 ? '−$' : '$') + Math.abs(c).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(c) ? 0 : 2, maximumFractionDigits: 2 }); };
/** In place of an amount when the pro hid the amounts on their pages (someone next to them sees the phone). */
export const HIDDEN_AMOUNT = '$ •••';
/** A finished sentence (a notification) with its sums hidden the same way. "$1,000" is the limit of the law for work without a license, nobody's
 *  money: the database writes a sum with its cents. */
export const hideSums = (text: string): string => text.replace(/\$\d+(?:,\d{3})*(?:\.\d\d?)?/g, (x) => (x === '$1,000' ? x : HIDDEN_AMOUNT));
