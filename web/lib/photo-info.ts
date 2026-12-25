import { noG } from './time';

/** A work photo with the job details a pro can add to it (all optional). Safe for client code. */
export type WorkPhoto = {
  id: string;
  url: string;
  /** Longer description of the job */
  caption: string | null;
  kind?: 'portfolio' | 'before' | 'after';
  /** What was done, e.g. "50-gal water heater replacement" */
  title?: string | null;
  /** What the job cost the client, USD */
  price?: number | null;
  city?: string | null;
  /** YYYY-MM */
  doneMonth?: string | null;
  duration?: string | null;
  warranty?: string | null;
  permit?: boolean | null;
  materials?: string | null;
  serviceId?: string | null;
};

/** How long the job took (English: translated by the site). */
export const DURATIONS: Record<string, string> = {
  hours: 'A few hours', half_day: 'Half a day', day: 'One day', days: '2–3 days', week: 'About a week', weeks: 'Several weeks',
};
export const WARRANTIES: Record<string, string> = {
  none: 'No warranty', '30d': '30-day warranty', '90d': '90-day warranty', '1y': '1-year warranty', '2y': '2-year warranty', '5y': '5-year warranty', maker: 'Manufacturer warranty',
};

/** Long side of the small copy (".t.jpg") for tiles, cards and strips: sharp in a two-column phone grid (Airbnb's cards use 720). */
export const THUMB_PX = 720;
/** Long side of the screen-size copy (".m.jpg"): sharp on a phone, a quarter of the bytes of the full photo. */
export const MEDIUM_PX = 1280;
/** The full photo is at most this big on its long side. */
export const FULL_PX = 2400;
/** A photo bigger than this gets a screen-size copy; a smaller one is already small enough to show as it is. */
export const needsMedium = (w: number, h: number) => Math.max(w, h) > MEDIUM_PX * 1.1;
/** Size after shrinking to at most `max` on the long side (never enlarged): the same rounding the upload uses. */
export const fitSize = (w: number, h: number, max: number) => { const k = Math.min(1, max / Math.max(w, h)); return { w: Math.round(w * k), h: Math.round(h * k) }; };

/** Uploads since the speed-up keep the full photo's size in the name ("…-hdm-<stamp>-2400x1800.jpg"), so the viewer
 *  knows its shape before anything loads; null for older photos. */
export const dimsOf = (url: string) => { const m = url.match(/-hdm-[^/]*-(\d{2,5})x(\d{2,5})\.jpg$/); return m ? { w: Number(m[1]), h: Number(m[2]) } : null; };
/** The small copy for grids and strips: "…-hd-….t.jpg" (480 px) and "…-hdm-….t.jpg" (720 px). Older photos have none. */
export const thumbOf = (url: string) => (/-hdm?-[^/]+\.jpg$/.test(url) && !/\.[tm]\.jpg$/.test(url) ? url.replace(/\.jpg$/, '.t.jpg') : url);
/** The screen-size copy (".m.jpg", 1280 px) of an "-hdm-" photo bigger than that; null when there is none. */
export const mediumOf = (url: string) => { const d = dimsOf(url); return d && needsMedium(d.w, d.h) ? url.replace(/\.jpg$/, '.m.jpg') : null; };

export const hasDetails = (p: WorkPhoto) => Boolean(p.title || p.price != null || p.city || p.doneMonth || p.duration || p.warranty || p.permit || p.materials || p.caption);

/** "2026-03" → "March 2026" in the visitor's language. */
export function monthLabel(ym: string | null | undefined, lang: string): string {
  const m = ym?.match(/^(\d{4})-(\d{2})$/); if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return noG(new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d));
}

/** Upload time in ms from the file name (work-1795396089127-xghql.jpg, work-hdm-1795396089127-xghql-1600x1200.jpg); 0 when the name has none. */
export const photoStamp = (url: string) => Number(url.match(/-(\d{12,14})-[a-z0-9]+(?:-\d+x\d+)?(?:\.[tm])?\.jpg/)?.[1] ?? 0);
/** Newest upload first; photos sent together keep the order the pro picked them in (they share one created_at). */
export const byUpload = (a: { created_at: string; url: string; id: string }, b: { created_at: string; url: string; id: string }) =>
  b.created_at.localeCompare(a.created_at) || photoStamp(a.url) - photoStamp(b.url) || a.id.localeCompare(b.id);
