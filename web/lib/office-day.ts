// Scheduling and navigation decisions shared by the office pages, independent of the database.
import { dayOfVisit } from './office-free';
import { requestClosing, visitPassed, visitUnclosed } from './orders';
import { atPacific } from './time';
import { jobHours, visitDays, type VisitLength } from './visit-length';

const MIN = 6e4, DAY = 864e5;
/** The longest visit is 14 days (322 hours, 0104): a visit that starts so long before a day can still stand on it. */
export const LONGEST_MS = 14 * DAY;

/** An order can open the office's assignment form directly. The link can outlive the newest 50 cards. */
export const officeTarget = (v: unknown): string | null => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
export function extraOfficeJobs(listed: ReadonlySet<string>, requests: { booking_id: string }[], open: string | null): string[] {
  const ids = new Set(requests.map((r) => r.booking_id));
  if (open) ids.add(open);
  return [...ids].filter((id) => !listed.has(id));
}

/** Which day of a visit this Pacific day is on the office's pages: 1 is the day it starts, 2 the second day of a longer job;
 *  0: it is not on that day. A job of several days that was finished sooner leaves the days after that free. */
export function dayNo(b: VisitLength & { starts_at: string | null; status: string; done_at?: string | null }, y: number, m: number, d: number): number {
  if (!b.starts_at) return 0;
  const n = dayOfVisit(b.starts_at, jobHours(b), y, m, d);
  return n > 1 && b.status === 'done' && b.done_at && new Date(b.done_at).getTime() < atPacific(y, m, d, 0).getTime() ? 0 : n;
}
/** The filter for the visits that stand on the days from `from`: those that start then, and the jobs of several days that began
 *  up to two weeks before (dayNo says which of them still last). Together with `starts_at` before the end of those days. */
export const standsFrom = (from: Date): string => `starts_at.gte."${from.toISOString()}",and(last_day.gte."${from.toISOString()}",starts_at.gte."${new Date(from.getTime() - LONGEST_MS).toISOString()}")`;

/** Is the visit late? Its time passed 10 minutes ago and nobody set off, or the arrival time the technician gave is later
 *  than the visit time (that day: setting off on a later day of a longer job is no delay of its first one), or that arrival time
 *  passed 10 minutes ago with the work not started. */
export function lateness(b: VisitLength & { status: string; starts_at: string | null; hours: number | null | undefined; eta_at?: string | null }, now = Date.now()): 'not_set_off' | 'eta_late' | 'overdue' | null {
  // (a visit of a past day is not late any more: nobody closed it, and the pages ask how it went)
  if (!b.starts_at || visitUnclosed(b, now)) return null;
  const at = new Date(b.starts_at).getTime(), eta = b.eta_at ? new Date(b.eta_at).getTime() : null;
  if (b.status === 'confirmed' && at <= now - 10 * MIN) return 'not_set_off';
  if (b.status === 'on_the_way' && eta != null && eta < now - 10 * MIN) return 'overdue';
  if (b.status === 'on_the_way' && eta != null && eta > at + 10 * MIN && eta < at + DAY / 2) return 'eta_late';
  return null;
}

// When a job's card asks the office for an arrival time: the job has none, its time has passed (a technician left and
// the old time went by), or it is a request nobody confirmed an hour before its time (closed: the time the client
// asked for can no longer be confirmed, only a new one agreed with the client). A proposal to the client keeps the
// client's time; a job from a quote waits for the client's own time and address. A confirmed job of several days that has begun
// and is not over (`begun`) keeps its time: the office may still say how long it takes. A new time is needed only to give the rest
// to somebody else: when the technician or the client asked for that (`asked`), and when nobody is on the job.
export function timing(b: VisitLength & { status: string; starts_at?: string | null; hours: number | null | undefined; pro?: unknown; pro_id?: string | null; chosen_by?: string | null; quote_id?: string | null; address?: string | null }, now: number = Date.now(), asked = false) {
  const at = b.starts_at ? new Date(b.starts_at).getTime() : 0;
  const begun = !asked && b.status === 'confirmed' && Boolean(b.pro ?? b.pro_id) && Boolean(b.starts_at) && at <= now && visitDays(jobHours(b)) > 1 && !visitPassed(b, 0, now);
  const passed = Boolean(b.starts_at) && at <= now && !begun;
  // A request is closed for a confirmation from an hour before its time on, also once the time has passed (the
  // database closes it every 15 minutes; until then it must not offer a confirmation the database refuses).
  const closed = requestClosing(b, now);
  const late = closed && !passed;
  const byClient = Boolean(b.pro ?? b.pro_id) && b.chosen_by === 'client';
  const clientPicks = !b.starts_at && Boolean(b.quote_id) && !String(b.address ?? '').trim();
  return { passed, late, closed, begun, byClient, clientPicks, askTime: !clientPicks && !byClient && (!b.starts_at || passed || late) };
}
