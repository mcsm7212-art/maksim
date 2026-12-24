'use server';
import { getPro } from '@/lib/data';
import { areaVerdict, covers, nameAt, placeOf, type Place } from '@/lib/geo';

/** Used by the service-area map: find a typed place, or name the town under a dropped pin. */
export async function findPlace(text: string): Promise<Place | null> { return placeOf(String(text).slice(0, 60)); }
/** "Do you work in my ZIP?" on a pro's page. Answered here from the pro's real area, so the page never sends the pro's
 *  exact point to the browser; only yes / near the edge / no and the place's name come back. */
export async function areaAnswer(slug: string, text: string): Promise<{ k: 'yes' | 'ask' | 'no' | 'unknown' | 'error'; place?: string }> {
  const t = String(text ?? '').trim().slice(0, 60);
  const p = placeOf(t); if (!p) return { k: 'unknown' }; // only a place that was not found is "unknown"
  // The pro could not be read (a database hiccup, the area just removed): "try again", never "place not found".
  const pro = await getPro(String(slug ?? '').slice(0, 80)).catch(() => null);
  if (!pro || (!pro.serviceArea && !pro.onlineSpot)) return { k: 'error' };
  // "Yes" by the same rule as search ("Works in your area"), the pro's online spot included; else near the edge or no.
  const k = covers(pro, p) ? 'yes' : pro.serviceArea ? areaVerdict(pro.serviceArea, p) : 'no';
  // A typed ZIP is said back with its town ("94401 (San Mateo)"): a big city spans several ZIP codes.
  return { k, place: /^\d{5}$/.test(t) ? `${t} (${p.name})` : p.name };
}
export async function townAt(lat: number, lng: number): Promise<string | null> {
  return Number.isFinite(lat) && Number.isFinite(lng) ? nameAt(lat, lng) : null;
}
