import 'server-only';
import zipcodes from 'zipcodes';
import { CITIES, fold } from './areas';

export type Place = { lat: number; lng: number; name: string };
const US = (zipcodes as unknown as { states: { abbr: Record<string, string>; full: Record<string, string> } }).states;
const STATES = new Set(Object.keys(US.abbr));
// A state written in full at the end ("Belmont, Massachusetts", "Portland, Oregon"); longest names first ("West Virginia").
const FULL = new RegExp(`^(.*?)[,\\s]+(${Object.keys(US.full).sort((a, b) => b.length - a.length).map((n) => n.replace(/\s+/g, '\\s+')).join('|')})\\.?$`, 'i');

/** Miles between two points (great-circle). */
export function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** A California place from what a person typed: a ZIP code, a Bay Area city, or any California city name. */
export function placeOf(text: string | null | undefined): Place | null {
  const t = (text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); // "San José" is San Jose
  if (!t) return null;
  const zip = t.match(/\b(\d{5})\b/)?.[1];
  if (zip) { const z = zipcodes.lookup(zip); if (z) return { lat: z.latitude, lng: z.longitude, name: z.state === 'CA' ? z.city : `${z.city}, ${z.state}` }; }
  // "City, ST" anywhere in the US; without a state we look in California. A state is read first: "Belmont, MA" is
  // not Belmont on the Peninsula.
  const m = t.match(/^(.*?)[,\s]+([A-Za-z]{2})\.?$/);
  const f = m ? null : t.match(FULL);
  const st = m && m[1].trim().length >= 3 && STATES.has(m[2].toUpperCase()) ? m[2].toUpperCase()
    : f && f[1].trim().length >= 3 ? (US.full[f[2].toUpperCase().replace(/\s+/g, ' ')] ?? 'CA') : 'CA';
  const known = st !== 'CA' ? undefined : [...CITIES].sort((a, b) => b.name.length - a.name.length).find((c) => fold(t).includes(fold(c.name)));
  if (known) return { lat: known.lat, lng: known.lon, name: known.name };
  const name = (m ? m[1] : f && st !== 'CA' ? f[1] : t).replace(/,?\s*(california)\.?$/i, '').trim();
  const hits = name.length >= 3 ? zipcodes.lookupByName(name, st) : [];
  if (hits.length) {
    const lat = hits.reduce((s, h) => s + h.latitude, 0) / hits.length, lng = hits.reduce((s, h) => s + h.longitude, 0) / hits.length;
    return { lat, lng, name: st === 'CA' ? hits[0].city : `${hits[0].city}, ${st}` }; // another state is named with it
  }
  return null;
}

/** Nearest town name for a point on the map (US). */
export function nameAt(lat: number, lng: number): string | null {
  const z = zipcodes.lookupByCoords(lat, lng);
  return z ? (z.state === 'CA' ? z.city : `${z.city}, ${z.state}`) : null;
}

/** Where a pro works from: the point on their map, else their online area or typed area. */
export function proPoint(p: { serviceArea?: { lat: number; lng: number } | null; onlineSpot?: { lat: number; lng: number } | null; onlineArea?: string | null; area: string }): { lat: number; lng: number } | null {
  if (p.onlineSpot) return p.onlineSpot; // online right now: where the pro said they are (approximate)
  if (p.serviceArea) return p.serviceArea;
  const x = placeOf(p.onlineArea) ?? placeOf(p.area);
  return x ? { lat: x.lat, lng: x.lng } : null;
}
/** Does the pro's map circle cover this point? (null when the pro has not drawn a circle) */
export function covers(p: { serviceArea?: { lat: number; lng: number; radius: number; polygon?: [number, number][] | null } | null; onlineSpot?: { lat: number; lng: number; radius: number } | null }, pt: { lat: number; lng: number } | null): boolean | null {
  if (p.onlineSpot && pt && miles(p.onlineSpot, pt) <= p.onlineSpot.radius + 0.5) return true;
  if (!p.serviceArea || !pt) return null;
  const poly = p.serviceArea.polygon;
  if (poly && poly.length >= 3) return inPolygon(pt, poly);
  return miles(p.serviceArea, pt) <= p.serviceArea.radius + 0.5;
}
/** Miles from a point to the nearest side of a polygon of [lat, lng] points (flat map: fine for a few miles). */
function toEdge(pt: { lat: number; lng: number }, poly: [number, number][]): number {
  const kx = 69 * Math.cos((pt.lat * Math.PI) / 180), ky = 69;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = (poly[j][1] - pt.lng) * kx, ay = (poly[j][0] - pt.lat) * ky, bx = (poly[i][1] - pt.lng) * kx, by = (poly[i][0] - pt.lat) * ky;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
/** "Do you work in my ZIP?" for a pro's service area: yes by the same rule search uses ("Works in your area"), "ask" up
 *  to 3 miles past the edge, else no. */
export function areaVerdict(sa: { lat: number; lng: number; radius: number; polygon?: [number, number][] | null }, pt: { lat: number; lng: number }): 'yes' | 'ask' | 'no' {
  const poly = sa.polygon && sa.polygon.length >= 3 ? sa.polygon : null;
  if (poly ? inPolygon(pt, poly) : miles(sa, pt) <= sa.radius + 0.5) return 'yes';
  return (poly ? toEdge(pt, poly) : miles(sa, pt) - sa.radius) <= 3 ? 'ask' : 'no';
}
/** Ray casting: is the point inside the polygon of [lat, lng] points? */
export function inPolygon(pt: { lat: number; lng: number }, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if ((yi > pt.lat) !== (yj > pt.lat) && pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
