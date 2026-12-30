import 'server-only';
import { cache } from 'react';
import type { Me } from './auth';
import type { NavKind } from './mode';
import { JOB_NAME_COLS, type jobName } from './job-name';
import { lateness } from './office-day';
import { extra, read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { pacificToday } from './time';
import { clientActs, dayStart, officeWaits, quoteOnly } from './order-filters';
export { clientActs, dayStart, officeWaits } from './order-filters';

/** The companies this person runs (owner or manager): their jobs are this person's work too. */
const offices = (me: Me) => me.companies.filter((c) => c.role !== 'technician').map((c) => c.id);
const clientOrders = (uid: string): string => `client_id.eq.${uid}`;
export const proOrders = (uid: string): string => `pro_id.eq.${uid}`;
export const companyOrders = (id: string): string => `company_id.eq.${id}`;

/** Apply the role before pagination, counting, or fetching reports. */
export function ownOrders(me: Me, kind: NavKind): string {
  if (kind === 'company') return `company_id.in.(${offices(me).join(',')})`;
  return kind === 'pro' ? proOrders(me.id) : clientOrders(me.id);
}

/** A colleague starting a conversation occupies client_id too. The database distinguishes
 *  a colleague chat from a request for work (between_pros). A technician writing to their
 *  own office is working. Either side of a neighbor conversation is a client. */
export function ownChats(me: Me, kind: NavKind): string {
  const mine = clientOrders(me.id);
  if (kind === 'company') return `company_id.in.(${offices(me).join(',')})`;
  const team = me.companies.filter(c => c.role === 'technician').map(c => c.id).join(',');
  if (kind === 'pro') return [proOrders(me.id), `and(${mine},between_pros.is.true)`,
    ...(team ? [`and(${mine},company_id.in.(${team}))`] : [])].join(',');
  const companies = me.companies.map(c => c.id).join(',');
  const outside = companies ? `,or(company_id.is.null,company_id.not.in.(${companies}))` : '';
  return `peer_id.eq.${me.id},and(${mine},between_pros.is.false${outside})`;
}
/** A report of a problem that waits for an answer: the other side of the order has 48 hours for it (/rules), and may answer later too, until
 *  the NovaFides team closes it. One about behavior is between its writer and the team. */
export type Report = { id: string; booking_id: string; created_at: string; booking: Parameters<typeof jobName>[0] & { client_name: string | null; pro_name: string | null; company_name: string | null } };
const openReports = cache(async (whose: string) => (await supabaseServer()).from('problems')
  .select(`id, booking_id, reporter_id, created_at, booking:bookings!inner(client_id, client_name, pro_name, company_name, ${JOB_NAME_COLS})`)
  .eq('status', 'open').is('answer', null).neq('kind', 'behavior').or(whose, { referencedTable: 'booking' }).order('created_at').limit(200));
/** The reports on these orders that `uid` has to answer: the client what the other side wrote, the pro and the office what the client did. */
const toAnswer = (uid: string, all: unknown) => (all as (Report & { reporter_id: string; booking: { client_id: string } })[]).filter((p) => (p.booking.client_id === uid) !== (p.reporter_id === p.booking.client_id)) as Report[];
export const reportsToAnswer = async (uid: string, whose: string): Promise<Report[]> => toAnswer(uid, read(await openReports(whose)) ?? []);
/** The same for a number in the menu: null when the database did not say. */
const reportsCount = async (uid: string, whose: string): Promise<number | null> => { const all = extra<unknown>(await openReports(whose)); return all ? toAnswer(uid, all).length : null; };
/** How many of the client's own orders wait for them: the ones above, the ones with a quote they have not answered yet, and the reports to
 *  answer. Null: not known just now (half of a number would say that the rest is done). */
export const clientActCount = cache(async (uid: string): Promise<number | null> => {
  if (!isLive()) return 0;
  const sb = await supabaseServer();
  const now = new Date(), [noResult, noSwap] = quoteOnly(now);
  const [{ count: steps }, { count: quotes }, reports] = await Promise.all([
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', uid).or(clientActs(now)),
    sb.from('bookings').select('id, quotes!quotes_booking_id_fkey!inner(id)', { count: 'exact', head: true }).eq('client_id', uid)
      .eq('quotes.status', 'sent').or(`valid_until.is.null,valid_until.gte.${pacificToday(now)}`, { referencedTable: 'quotes' })
      .in('status', ['assigning', 'requested', 'confirmed', 'on_the_way', 'in_progress']).or(noResult).or(noSwap),
    reportsCount(uid, clientOrders(uid)),
  ]);
  return steps == null || quotes == null || reports == null ? null : steps + quotes + reports;
});

/** The work tab counts only the active pro's requests. Office jobs use officeCount. */
export const actionCount = cache(async (me: Me, kind: NavKind): Promise<number> => {
  if (!isLive()) return 0;
  if (kind !== 'pro') return (await clientActCount(me.id)) ?? 0;
  const sb = await supabaseServer();
  const [{ count }, reports] = await Promise.all([
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', me.id)
      .or(`and(status.eq.requested,or(starts_at.is.null,starts_at.gt.${new Date(Date.now() + 36e5).toISOString()})),and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart()})`),
    reportsCount(me.id, proOrders(me.id)),
  ]);
  return count == null || reports == null ? 0 : count + reports;
});

/** Company office (Jobs tab): how many jobs need the office, each once, as "Needs attention" on its page names them: the ones above, the
 *  ones a technician or a client asked it about, the visits that are late now, and the ones with a report to answer. */
export const officeCount = cache(async (companyId: string, uid: string): Promise<number> => {
  if (!isLive()) return 0;
  const sb = await supabaseServer();
  const [waits, asked, out, reports] = await Promise.all([
    sb.from('bookings').select('id').eq('company_id', companyId).not('status', 'in', '(done,cancelled)').or(officeWaits()).then(extra),
    sb.from('office_requests').select('booking_id').eq('company_id', companyId).is('closed_at', null).then(extra),
    sb.from('bookings').select('id, status, starts_at, hours, job_hours, eta_at').eq('company_id', companyId).in('status', ['confirmed', 'on_the_way']).gte('last_day', dayStart()).lt('starts_at', dayStart(-1)).then(extra),
    openReports(companyOrders(companyId)).then(extra),
  ]);
  if (!waits || !asked || !out || !reports) return 0; // (no number, rather than a smaller one)
  return new Set([...waits.map((b) => b.id), ...asked.map((r) => r.booking_id), ...out.filter((b) => lateness(b)).map((b) => b.id), ...toAnswer(uid, reports).map((r) => r.booking_id)]).size;
});

/** Signed-in client, home page: requests still going on (not cancelled and not done), so the first screen leads back
 *  to them. A done job waiting for the client's confirmation is counted on the Orders tab ("waiting for you"). */
export const clientOpenCount = cache(async (uid: string): Promise<number> => {
  if (!isLive()) return 0;
  // Counted in the database (no row limit).
  const { count } = await (await supabaseServer()).from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', uid)
    .not('status', 'in', '(cancelled,done)');
  return count ?? 0;
});
