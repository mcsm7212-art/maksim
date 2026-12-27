// How long a visit takes (bookings.hours, quotes.hours; 0104): the calendar keeps the whole time, so nobody books the middle of
// a long job. Nothing here talks to the database: it runs on the server and in the browser.
import { FORMS, nForm, type Lang } from './i18n-base';

/** The lengths to choose from, in hours: 1 to 12 for a visit of one day; for a job of several days the hours from the start on
 *  the first day to the evening of the last one (34 = two days, 58 = three days, 24 more for each further day). */
export const VISIT_LENGTHS = [1, 2, 3, 4, 6, 8, 34, 58, 82, 106, 154, 226, 322];
/** Nobody said how long: the calendar keeps two hours. */
export const USUAL_LENGTH = 2;
/** The choices with the length the visit has now, when it is another one (3 of 12 hours were free, say). */
export const lengthChoices = (now?: number | null): number[] => (now && !VISIT_LENGTHS.includes(now) ? [...VISIT_LENGTHS, now].sort((a, b) => a - b) : VISIT_LENGTHS);
/** A length the database takes (visit_hours_ok). */
export const lengthOk = (h: number): boolean => Number.isInteger(h) && ((h >= 1 && h <= 12) || (h >= 34 && h <= 322 && h % 24 === 10));
/** "4 hours", "3 days" in the reader's language. */
export const lengthWords = (h: number | null | undefined, lang: Lang = 'en'): string => { const n = h ?? USUAL_LENGTH; return n > 12 ? nForm(Math.ceil(n / 24), lang, FORMS.days) : nForm(n, lang, FORMS.hours); };
/** How long the job takes for its client: as the calendar keeps it, or by the accepted quote when that is longer (another visit stood in the way of all of it).
 *  `ev`: the order's records. A length that the pro or the office has set since the yes to the quote stands: the client got a note about it. */
export const agreedLength = (kept: number | null | undefined, quote: number | null | undefined, ev: { type: string; created_at: string }[] = []): number | null => {
  const last = (type: string) => ev.reduce((m, e) => (e.type === type && e.created_at > m ? e.created_at : m), '');
  return quote != null && Number(quote) > Number(kept ?? USUAL_LENGTH) && last('visit_hours') <= last('quote_accepted') ? Number(quote) : kept ?? null;
};
/** How many days a visit stands in the calendar: one, or the days of a job of several days. */
export const visitDays = (h: number | null | undefined): number => (h && h > 12 ? Math.ceil(h / 24) : 1);
/** When the visit ends, in milliseconds. */
export const visitEndMs = (start: string | number | Date, h: number | null | undefined): number => new Date(start).getTime() + (h ?? USUAL_LENGTH) * 36e5;
