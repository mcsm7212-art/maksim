// What a page may say about the price of a job. A request to a pro who set no price still keeps a number, the usual one of
// the area, because the license rule ($1,000 and more) needs it; it is marked price_usual (0090). Nobody named that number,
// so no page shows it: these words stand in its place until there is a quote. No server code here.
import { perPiece, priceUnit, serviceById } from './catalog';
export type PricedJob = { status: string; service_id?: string | null; /** a job of the pro's own list (0105) */ own_job?: string | null; price_estimate?: number | string | null; quote_id?: string | null; price_usual?: boolean | null; /** the pro's price is for the whole job, or for an hour or one piece (false); null: nobody's price, or an order from before the mark (0109) */ price_whole?: boolean | null; ref_photo_id?: string | null;
  /** the pro on the visit, and the one whose own price the number is (0109): the office of a company may have sent somebody else since */ pro_id?: string | null; price_by?: string | null;
  /** the work photo the request started from (`ref_photo_id`), as it is now: "photo:pro_photos!bookings_ref_photo_id_fkey(title, price)" */ photo?: { price?: number | string | null } | null };

/** Whose number it is: 'agreed' = the quote the client accepted, 'own' = a price the pro of the visit set (in the list or on a
 *  work photo), 'shown' = the client saw it when asking, but it was the price of another technician, null = nobody named one.
 *  The quote is asked first: a job that began without a price keeps its mark after it. A job that is in no list (the site's or
 *  the pro's own) has no price, so a number on it without a quote is nobody's either. */
export const priceKind = (b: Omit<PricedJob, 'status'>): 'agreed' | 'own' | 'shown' | null =>
  (b.price_estimate == null ? null : b.quote_id ? 'agreed' : b.price_usual || (b.service_id === null && !b.own_job) ? null
    : b.price_by && b.pro_id !== undefined && b.price_by !== b.pro_id ? 'shown' : 'own');
/** A pro named the number, and no quote stands behind it. */
const noQuote = (b: Omit<PricedJob, 'status'>) => ['own', 'shown'].includes(priceKind(b) ?? '');
/** Is the pro's own number for an hour or for one piece ("$80 per hour"), and not for the whole job? The database takes the
 *  price on the work photo the request started from first (that one is for the whole job) and the list's only when the photo
 *  names none, and it writes on the order which one it was (booking_before_insert, price_whole). An order from before that
 *  mark is judged by its photo; null: what the photo costs was not read here, or it was changed since: nobody can tell. */
const perOne = (b: Omit<PricedJob, 'status'>): boolean | null => {
  if (!noQuote(b) || !perPiece(serviceById(b.service_id ?? ''))) return false;
  if (b.price_whole != null) return !b.price_whole;
  if (!b.ref_photo_id) return true;
  if (b.photo?.price === undefined) return null;
  return b.photo.price === null ? true : Number(b.photo.price) === Number(b.price_estimate) ? false : null;
};
/** The pro's own price is for an hour or for one piece (or it may be), so the whole job costs at least that: the pages say "from". */
export const priceFrom = (b: Omit<PricedJob, 'status'>): boolean => perOne(b) !== false;
/** "per hour", "each", "per visit": the unit of the pro's own list price, as the booking page named it, or null (the price of a
 *  whole job; a price from the pro's work photo is for that job). Beside it "from" is not said: "$80 per hour" is the price. */
export const ownUnit = (b: Omit<PricedJob, 'status'>): string | null => {
  const s = serviceById(b.service_id ?? '');
  return perOne(b) || (s?.unit === 'visit' && noQuote(b) && !(b.ref_photo_id && Number(b.photo?.price ?? 0) > 0)) ? priceUnit(s) : null;
};
/** The number the pages may show, or null. */
export const namedPrice = (b: Omit<PricedJob, 'status'>): number | null => (priceKind(b) ? Number(b.price_estimate) : null);
/** The number no quote stands behind, or null: the pro's own price, or another one's that the client saw when asking. */
export const askedPrice = (b: Omit<PricedJob, 'status'>): number | null => (noQuote(b) ? Number(b.price_estimate) : null);
/** The number when it is the price of the pro on this visit (or the agreed one), or null: a bill and a quote may start from it. */
export const proPrice = (b: Omit<PricedJob, 'status'>): number | null => (priceKind(b) === 'shown' ? null : namedPrice(b));
/** The number when it is surely what the whole job costs, or null: only this one may be filled in for the pro as a sum. */
export const wholePrice = (b: Omit<PricedJob, 'status'>): number | null => (perOne(b) === false ? proPrice(b) : null);
/** The work has not started: the quote can still come before it, so the page may promise that. */
export const beforeWork = (status: string) => ['assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way'].includes(status);
/** The client has a quote for this job to answer (past its "valid until" day it can no longer be accepted). */
export const quoteWaits = (quotes: { status: string; valid_until?: string | null }[] | null | undefined, today: string) =>
  (quotes ?? []).some((q) => q.status === 'sent' && (!q.valid_until || q.valid_until >= today));

/** Who reads the line: the client, the pro of the job, or the company's office (only the technician sends the quote). */
export type PriceReader = 'client' | 'pro' | 'office';
/** What stands in place of the number; `waits`: a quote is already with the client. '' = nothing: there is a price, or the
 *  job is over (then its bill says the sum). `gone`: the day of the visit has passed and nobody has said how it went. */
export function noPriceWords(b: PricedJob, reader: PriceReader, waits = false, gone = false): string {
  if (!beforeWork(b.status) && b.status !== 'in_progress') return '';
  // said beside a price too: the pro's own price, or the agreed one a new quote would change
  if (waits) return reader === 'client' ? 'The pro sent a quote: it waits for your answer.' : 'Quote sent: waiting for the client’s answer.';
  if (proPrice(b) != null) return ''; // (the price of another technician is none of this one: the quote is still to come)
  if (reader === 'pro') return 'No price agreed yet: send a quote.';
  if (reader === 'office') return 'No price agreed yet: the technician sends the quote.';
  return beforeWork(b.status) && !gone ? 'No price agreed yet. Agree on it in a quote before work starts.' : 'No price agreed yet: ask the pro for a quote.';
}
/**
 * Before "Start work" on a job whose quote the client has not accepted: the site tells every client to agree on the price in
 * a quote before the work, so the pro is asked once (the work can still start: the price may be agreed in person). `sum`: the
 * price as the page shows it (the pro's own, or the one of the technician before them). null: there is an accepted quote, nothing to ask.
 */
export function startAsk(b: Omit<PricedJob, 'status'>, waits: boolean, sum: string | null): { text: string; vars?: { sum: string }; go: string } | null {
  if (priceKind(b) === 'agreed') return null;
  if (waits) return { text: 'Your quote waits for the client’s answer. Ask them to accept it, so the price is agreed before you start.', go: 'Open the chat' };
  if (sum && priceKind(b) === 'shown') return { text: 'The client saw {sum} when asking: that was the price of another technician. No quote is accepted yet.', vars: { sum }, go: 'Send a quote first' };
  if (sum) return { text: 'The client saw your price, {sum}, but has not accepted a quote yet.', vars: { sum }, go: 'Send a quote first' };
  return { text: 'The client has seen no price for this job yet.', go: 'Send a quote first' };
}
/** The question before a step of the visit, in the reader's language (components/StepButton). `sum`: a price agreed in person
 *  can go to the client at once (filled in with the pro's own price only when it is for the whole job); absent while a quote is with the client. */
export type PriceAsk = { head: string; text: string; go: string; on: string; sum?: string };
/** What the pro is asked once before a step: "Start work" with no accepted quote, "Job done" with a quote the client has not
 *  answered (it closes then). `own`: the price without a quote (askedPrice) as the page shows it, with its unit. `extra`: the fee for an
 *  urgent visit the client read beside it ("+$90"): it belongs into the sum, so none is filled in then. null: nothing to ask. */
export function stepAsk(to: string, b: Omit<PricedJob, 'status'>, waits: boolean, own: string | null, tr: (s: string, v?: Record<string, string | number>) => string, extra: string | null = null): PriceAsk | null {
  if (to === 'done') return !waits ? null : { head: tr('Your quote has no answer yet'), go: tr('Open the chat'), on: tr('Mark the job done anyway'),
    text: tr('When you mark the job done, the quote closes without a yes. If you worked at that price, ask the client to accept it first.') };
  const a = to === 'in_progress' ? startAsk(b, waits, own) : null; if (!a) return null;
  return { head: tr('No price is agreed yet'), text: [tr(a.text, a.vars), extra && !waits && tr('The client also saw {fee} for an urgent visit: count it into the sum.', { fee: extra })].filter(Boolean).join(' '),
    go: tr(a.go), on: tr(waits ? 'Start work anyway' : 'Start without a price'), ...(waits ? {} : { sum: own && !extra ? String(wholePrice(b) ?? '') : '' }) };
}
/** Small words beside a price without a quote: whose it is, as on the cards of the search list. `kind`: priceKind. */
export const ownPriceWords = (reader: PriceReader, company: boolean, kind: 'own' | 'shown' = 'own') => (kind === 'shown' ? (reader === 'client' ? 'shown when you asked' : 'shown to the client when asking') : reader === 'pro' ? 'your price' : company ? 'technician’s own price' : 'pro’s own price');
