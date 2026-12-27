/** The service area drawn on a map: its corners, [lat, lng]. */
export type Pt = [number, number];
/** A rough circle of `n` points around a center, `mi` miles across the radius. */
export function ring(c: Pt, mi: number, n = 8): Pt[] {
  const dLat = mi / 69, dLng = mi / (69 * Math.cos((c[0] * Math.PI) / 180));
  return Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [+(c[0] + dLat * Math.sin(a)).toFixed(5), +(c[1] + dLng * Math.cos(a)).toFixed(5)] as Pt; });
}
/** The area a page opens with: the drawn one, else a circle around the place, else none. */
export const firstArea = (polygon: Pt[] | null | undefined, lat: number | null | undefined, lng: number | null | undefined, radius: number | null | undefined): Pt[] | null =>
  (polygon && polygon.length >= 3 ? polygon : lat != null && lng != null ? ring([lat, lng], radius ?? 15) : null);
/** An area as its form sends it (the hidden field service_polygon). */
export const areaText = (pts: Pt[] | null) => (pts ? JSON.stringify(pts) : '');
/** The area that this browser keeps (components/ServiceAreaMap), as its form would send it: '' = taken off the map, null = nothing is kept, or nothing that can be read. */
export function keptArea(raw: string | null): string | null {
  try { const d = JSON.parse(raw ?? 'null') as { pts?: Pt[] | null } | null; return !d || d.pts === undefined ? null : d.pts === null ? '' : Array.isArray(d.pts) && d.pts.length >= 3 ? areaText(d.pts) : null; } catch { return null; }
}
