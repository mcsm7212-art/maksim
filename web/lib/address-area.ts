import type { SupabaseClient } from '@supabase/supabase-js';

/** Until a visit is confirmed the pro sees only the area of its address: the town and the ZIP code. The database finds them in
 *  the text (address_area, 0074); "123 Main St" has neither, and the pro would read just "CA" and not know whether it is 5 or
 *  60 miles away (0102). */
export const NO_TOWN = 'Add the city or the ZIP code to the address: before confirming, the pro sees only the area.';
/** "12 Oak St 94401" → "12 Oak St, CA 94401": the database reads a ZIP code only after the state, and the site is about
 *  California alone, so a ZIP typed without the state gets it. */
export const withState = (address: string): string => (/\bCA\b|calif/i.test(address) ? address : address.replace(/[\s,]+(9[0-6]\d{3}(?:-\d{4})?)\s*$/, ', CA $1'));
/** The area the pro would read, or null when the address names no town and no ZIP code. */
export async function addressArea(sb: SupabaseClient, address: string): Promise<string | null> {
  const { data, error } = await sb.rpc('address_area', { a: address });
  if (error) return address; // not checked (no connection to the database): the next step says so itself
  const area = String(data ?? '').trim();
  return /[A-Za-z]{3,}|\d{5}/.test(area) ? area : null;
}
