// What a page may say about the price of a job. A request to a pro who set no price still keeps a number, the usual one of
// the area, because the license rule ($1,000 and more) needs it; it is marked price_usual (0090). Nobody named that number,
// so no page shows it: these words stand in its place until there is a quote. No server code here.
import { perPiece, priceUnit, serviceById } from './catalog';
export type PricedJob = { status: string; service_id?: string | null; /** a job of the pro's own list (0105) */ own_job?: string | null; price_estimate?: number | string | null; quote_id?: string | null; price_usual?: boolean | null; ref_photo_id?: string | null };

/** Whose number it is: 'agreed' = the quote the client accepted, 'own' = a price the pro set (in the list or on a work
 *  photo), null = nobody named one. The quote is asked first: a job that began without a price keeps its mark after it.
 *  A job that is in no list (the site's or the pro's own) has no price, so a number on it without a quote is nobody's either. */
export const priceKind = (b: Omit<PricedJob, 'status'>): 'agreed' | 'own' | null =>
  (b.price_estimate == null ? null : b.quote_id ? 'agreed' : b.price_usual || (b.service_id === null && !b.own_job) ? null : 'own');
/** The pro's own price is for an hour or for one piece ("$80 per hour"), so the whole job costs at least that: the pages say "from". */
export const priceFrom = (b: Omit<PricedJob, 'status'>): boolean => priceKind(b) === 'own' && perPiece(serviceById(b.service_id ?? ''));
/** "per hour", "each": the unit of the pro's own list price, as the booking page named it, or null (the price of a whole job;
 *  a price from the pro's work photo is for that job). Beside it "from" is not said: "$80 per hour" is the price. */
export const ownUnit = (b: Omit<PricedJob, 'status'>): string | null => (priceFrom(b) && !b.ref_photo_id ? priceUnit(serviceById(b.service_id ?? '')) : null);
/** The number the pages may show, or null. */
export const namedPrice = (b: Omit<PricedJob, 'status'>): number | null => (priceKind(b) ? Number(b.price_estimate) : null);
/** The work has not started: the quote can still come before it, so the page may promise that. */
export const beforeWork = (status: string) => ['assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way'].includes(status);
/** The client has a quote for this job to answer (past its "valid until" day it can no longer be accepted). */
export const quoteWaits = (quotes: { status: string; valid_until?: string | null }[] | null | undefined, today: string) =>
  (quotes ?? []).some((q) => q.status === 'sent' && (!q.valid_until || q.valid_until >= today));

/** Who reads the line: the client, the pro of the job, or the company's office (only the technician sends the quote). */
export type PriceReader = 'client' | 'pro' | 'office';
/** What stands in place of the number; `waits`: a quote is already with the client. '' = nothing: there is a price, or the
 *  job is over (then its bill says the sum). */
export function noPriceWords(b: PricedJob, reader: PriceReader, waits = false): string {
  if (!beforeWork(b.status) && b.status !== 'in_progress') return '';
  // said beside a price too: the pro's own price, or the agreed one a new quote would change
  if (waits) return reader === 'client' ? 'The pro sent a quote: it waits for your answer.' : 'Quote sent: waiting for the client’s answer.';
  if (priceKind(b)) return '';
  if (reader === 'pro') return 'No price agreed yet: send a quote.';
  if (reader === 'office') return 'No price agreed yet: the technician sends the quote.';
  return beforeWork(b.status) ? 'No price agreed yet. Agree on it in a quote before work starts.' : 'No price agreed yet: ask the pro for a quote.';
}
/**
 * Before "Start work" on a job whose quote the client has not accepted: the site tells every client to agree on the price in
 * a quote before the work, so the pro is asked once (the work can still start: the price may be agreed in person). `sum`: the
 * pro's own price as the page shows it. null: there is an accepted quote, nothing to ask.
 */
export function startAsk(b: Omit<PricedJob, 'status'>, waits: boolean, sum: string | null): { text: string; vars?: { sum: string }; go: string } | null {
  if (priceKind(b) === 'agreed') return null;
  if (waits) return { text: 'Your quote waits for the client’s answer. Ask them to accept it, so the price is agreed before you start.', go: 'Open the chat' };
  if (sum) return { text: 'The client saw your price, {sum}, but has not accepted a quote yet.', vars: { sum }, go: 'Send a quote first' };
  return { text: 'The client has seen no price for this job yet.', go: 'Send a quote first' };
}
/** The question before a step of the visit, in the reader's language (components/StepButton). `sum`: a price agreed in person
 *  can go to the client at once (filled in with the pro's own price of the whole job); absent while a quote is with the client. */
export type PriceAsk = { head: string; text: string; go: string; on: string; sum?: string };
/** What the pro is asked once before a step: "Start work" with no accepted quote, "Job done" with a quote the client has not
 *  answered (it closes then). `own`: the pro's own price as the page shows it, with its unit. null: nothing to ask. */
export function stepAsk(to: string, b: Omit<PricedJob, 'status'>, waits: boolean, own: string | null, tr: (s: string, v?: Record<string, string | number>) => string): PriceAsk | null {
  if (to === 'done') return !waits ? null : { head: tr('Your quote has no answer yet'), go: tr('Open the chat'), on: tr('Mark the job done anyway'),
    text: tr('When you mark the job done, the quote closes without a yes. If you worked at that price, ask the client to accept it first.') };
  const a = to === 'in_progress' ? startAsk(b, waits, own) : null; if (!a) return null;
  return { head: tr('No price is agreed yet'), text: tr(a.text, a.vars), go: tr(a.go), on: tr(waits ? 'Start work anyway' : 'Start without a price'),
    ...(waits ? {} : { sum: own && !ownUnit(b) ? String(namedPrice(b) ?? '') : '' }) };
}
/** Small words beside a pro's own price, as on the cards of the search list. */
export const ownPriceWords = (reader: PriceReader, company: boolean) => (reader === 'pro' ? 'your price' : company ? 'technician’s own price' : 'pro’s own price');
