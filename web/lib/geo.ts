import 'server-only';
import zipcodes from 'zipcodes';
import { CITIES, cityIn, rightName } from './areas';

export type Place = { lat: number; lng: number; name: string };
const US = (zipcodes as unknown as { states: { abbr: Record<string, string>; full: Record<string, string> } }).states;
const STATES = new Set(Object.keys(US.abbr));
// A state written in full at the end ("Belmont, Massachusetts", "Portland, Oregon"); longest names first ("West Virginia").
const FULL = new RegExp(`^(.*?)[,\\s]+(${Object.keys(US.full).sort((a, b) => b.length - a.length).map((n) => n.replace(/\s+/g, '\\s+')).join('|')})\\.?$`, 'i');

// Bay Area towns that share their ZIP code with a bigger neighbour: the list of ZIP codes does not know them by name.
const SMALL: Record<string, [string, number, number]> = Object.fromEntries((([
  ['Hillsborough', 37.574, -122.3794], ['Colma', 37.6769, -122.4597], ['Woodside', 37.4299, -122.2539], ['East Palo Alto', 37.4688, -122.1411],
  ['Los Altos Hills', 37.3797, -122.1375], ['Monte Sereno', 37.2363, -121.9925], ['Tiburon', 37.8735, -122.4566], ['Belvedere', 37.8727, -122.4644],
  ['Emerald Hills', 37.4649, -122.268], ['North Fair Oaks', 37.4749, -122.2036], ['Broadmoor', 37.6916, -122.4797], ['Kensington', 37.9105, -122.2802],
  ['Bay Point', 38.0291, -121.9616], ['Ashland', 37.6947, -122.1139], ['Cherryland', 37.6794, -122.1033], ['Fairview', 37.6786, -122.0458],
  ['Blackhawk', 37.8174, -121.9078], ['Marin City', 37.8686, -122.509], ['Mountain House', 37.7743, -121.5452],
] as [string, number, number][]).map((x) => [x[0].toLowerCase(), x])));
// The other towns around the Bay as people write them in Russian (the 24 bigger ones are in lib/areas.ts).
const RU_TOWNS: Record<string, string> = Object.fromEntries(([
  ['Berkeley', 'беркли'], ['Alameda', 'аламида аламеда'], ['Albany', 'олбани'], ['Piedmont', 'пьемонт'], ['Emeryville', 'эмеривилл эмеривиль'], ['San Leandro', 'сан-леандро'], ['San Lorenzo', 'сан-лоренцо'],
  ['Castro Valley', 'кастро-вэлли кастро-валли'], ['Union City', 'юнион-сити'], ['Newark', 'ньюарк'], ['Pleasanton', 'плезантон плэзантон'], ['Dublin', 'дублин даблин'], ['Livermore', 'ливермор'],
  ['San Ramon', 'сан-рамон'], ['Danville', 'данвилл дэнвилл'], ['Alamo', 'аламо'], ['Walnut Creek', 'уолнат-крик волнат-крик уолнут-крик'], ['Lafayette', 'лафайет лафайетт'], ['Orinda', 'оринда'], ['Moraga', 'морага'],
  ['Concord', 'конкорд'], ['Pleasant Hill', 'плезант-хилл'], ['Martinez', 'мартинес мартинез'], ['Antioch', 'антиок антиох'], ['Pittsburg', 'питтсбург'], ['Brentwood', 'брентвуд'], ['Oakley', 'окли оакли'],
  ['Richmond', 'ричмонд'], ['El Cerrito', 'эль-серрито'], ['San Pablo', 'сан-пабло'], ['Pinole', 'пинол'], ['Hercules', 'геркулес'], ['Pacifica', 'пасифика'], ['Brisbane', 'брисбен'], ['Atherton', 'атертон'],
  ['Portola Valley', 'портола-вэлли портола-валли'], ['Stanford', 'стэнфорд стенфорд'], ['Saratoga', 'саратога'], ['Los Gatos', 'лос-гатос'], ['Campbell', 'кэмпбелл кемпбелл'], ['Morgan Hill', 'морган-хилл'], ['Gilroy', 'гилрой'],
  ['San Rafael', 'сан-рафаэль сан-рафаел'], ['Novato', 'новато'], ['Mill Valley', 'милл-вэлли милл-валли'], ['Sausalito', 'сосалито саусалито'], ['Petaluma', 'петалума'], ['Napa', 'напа'], ['Vallejo', 'вальехо валлехо'],
  ['Benicia', 'бениша бенисия'], ['Fairfield', 'фэрфилд фейрфилд'], ['Vacaville', 'вакавилл'], ['Santa Rosa', 'санта-роза'], ['Sonoma', 'сонома'], ['Santa Cruz', 'санта-круз'], ['Tracy', 'трейси'], ['Sacramento', 'сакраменто'],
  ['Hillsborough', 'хиллсборо хилсборо'], ['Colma', 'колма'], ['Woodside', 'вудсайд'], ['Tiburon', 'тибурон'], ['East Palo Alto', 'ист-пало-альто восточный-пало-альто'],
] as [string, string][]).flatMap(([en, ru]) => ru.split(' ').map((w) => [w.replace(/-/g, ' '), en])));

/** Miles between two points (great-circle). */
export function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** A California place from what a person typed: a ZIP code, a Bay Area city, or any California city name. */
/** (what people type is a key here: "constructor" and the like are no towns) */
const own = <V,>(o: Record<string, V>, k: string): V | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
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
    : f && f[1].trim().length >= 3 ? (own(US.full, f[2].toUpperCase().replace(/\s+/g, ' ')) ?? 'CA') : 'CA';
  const typed = (m ? m[1] : f && st !== 'CA' ? f[1] : t).replace(/,?\s*(california|калифорния)\.?$/i, '').trim();
  const name = st !== 'CA' ? typed : (own(RU_TOWNS, typed.toLowerCase().replace(/ё/g, 'е').replace(/[\s-‐-―]+/g, ' ')) ?? rightName(typed) ?? typed).replace(/^st\.?\s+/i, 'Saint ');
  const small = st === 'CA' ? own(SMALL, name.toLowerCase()) : undefined; // before the bigger ones: "East Palo Alto" is not Palo Alto
  if (small) return { lat: small[1], lng: small[2], name: small[0] };
  const city = st !== 'CA' ? null : cityIn(t), known = city && CITIES.find((c) => c.name === city.name);
  if (known) return { lat: known.lat, lng: known.lon, name: known.name };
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
/** Does this pro work in this city? The pro's own map decides, as "Works in my area" of the search does (the area they drew, or where they are
 *  online right now); without a map, 12 miles from the city they named: being online far away takes nobody off the page of their city. */
export function worksNear(p: Parameters<typeof covers>[0] & { area: string }, here: { lat: number; lng: number }): boolean {
  const at = placeOf(p.area);
  return covers(p, here) ?? Boolean(at && miles(here, at) <= 12);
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
