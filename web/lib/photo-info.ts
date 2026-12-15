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

/** New uploads keep a small copy next to the big one ("…-hd-….jpg" and "…-hd-….t.jpg") for grids and strips. */
export const thumbOf = (url: string) => (/-hd-[^/]+\.jpg$/.test(url) && !url.endsWith('.t.jpg') ? url.replace(/\.jpg$/, '.t.jpg') : url);

export const hasDetails = (p: WorkPhoto) => Boolean(p.title || p.price != null || p.city || p.doneMonth || p.duration || p.warranty || p.permit || p.materials || p.caption);

/** "2026-03" → "March 2026" in the visitor's language. */
export function monthLabel(ym: string | null | undefined, lang: string): string {
  const m = ym?.match(/^(\d{4})-(\d{2})$/); if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

/** Upload time in ms from the file name (work-1795396089127-xghql.jpg); 0 when the name has none. */
export const photoStamp = (url: string) => Number(url.match(/-(\d{12,14})-[a-z0-9]+(?:\.t)?\.jpg/)?.[1] ?? 0);
/** Newest upload first; photos sent together keep the order the pro picked them in (they share one created_at). */
export const byUpload = (a: { created_at: string; url: string; id: string }, b: { created_at: string; url: string; id: string }) =>
  b.created_at.localeCompare(a.created_at) || photoStamp(a.url) - photoStamp(b.url) || a.id.localeCompare(b.id);
