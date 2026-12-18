import { cookies } from 'next/headers';
import { miles, placeOf } from './geo';
import { CITIES } from './areas';

/** Farther than this from every Bay Area city we list, the place is outside the area the site works in for now. */
const FAR_MILES = 30;

/** Where the visitor is looking for a pro: what they typed by the search (city or ZIP), remembered in a cookie.
 *  `far`: the place was found but is outside the Bay Area (New York, Sacramento), so the search can say so plainly. */
export async function getLoc(override?: string | null): Promise<{ text: string; city: string | null; zip: string | null; pt: { lat: number; lng: number } | null; far: boolean }> {
  const text = (override ?? (await cookies()).get('nf_loc')?.value ?? '').slice(0, 40);
  let t = text; try { t = decodeURIComponent(text); } catch { /* keep raw */ }
  const p = placeOf(t);
  const far = p ? Math.min(...CITIES.map((c) => miles(p, { lat: c.lat, lng: c.lon }))) > FAR_MILES : false;
  return { text: t, city: p?.name ?? null, zip: t.match(/\b(9\d{4})\b/)?.[1] ?? null, pt: p ? { lat: p.lat, lng: p.lng } : null, far };
}
