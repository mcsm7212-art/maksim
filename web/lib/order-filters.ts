// The PostgREST filters behind the client and office badges. No database access here.
import { atPacific, pacificParts } from './time';

/** The start of a Bay Area day, `back` days ago (0: today): a confirmed visit whose last day (the database's `last_day`, 0113: a
 *  job may take several days) was before today is not closed yet (visitUnclosed). */
export const dayStart = (back = 0, now = new Date()): string => { const n = pacificParts(now); return atPacific(n.y, n.m, n.d - back, 0).toISOString(); };

/** The client's own orders that wait for them, as orderPhrase says "act": a time to pick, a finished job to confirm, and a
 *  visit nobody closed, from the second day after it on. The office can also propose a new technician while the visit
 *  is pending. The separate quote count excludes orders already in this set. Use the same cutoffs in both queries. */
const closesAt = (now: Date) => new Date(now.getTime() + 36e5).toISOString();
export const clientActs = (now = new Date()): string => [
  'status.eq.needs_time', 'and(status.eq.done,client_confirmed_at.is.null)',
  `and(status.in.(confirmed,on_the_way,in_progress),last_day.lt.${dayStart(1, now)})`,
  `and(swap_proposed_pro.not.is.null,or(status.in.(assigning,confirmed),and(status.eq.requested,or(starts_at.is.null,starts_at.gt.${closesAt(now)}))))`,
].join(',');
/** Among open orders with a pending quote, exclude those already counted for a visit outcome or technician change.
 *  Each of these expressions is one .or() filter. Together they must both hold. */
export const quoteOnly = (now: Date) => [
  `status.in.(assigning,requested),starts_at.is.null,last_day.gte.${dayStart(1, now)}`,
  `swap_proposed_pro.is.null,status.in.(on_the_way,in_progress),and(status.eq.requested,starts_at.lte.${closesAt(now)})`,
] as const;

/** Match the office's "Needs attention" summary. A request with an assigned technician stops waiting for confirmation
 *  one hour before the visit, even if the scheduled cleanup has not run yet. A separate office request still counts. */
export const officeWaits = (now = new Date()): string =>
  `pro_id.is.null,and(status.eq.requested,or(starts_at.is.null,starts_at.gt.${closesAt(now)})),and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart(0, now)})`;
