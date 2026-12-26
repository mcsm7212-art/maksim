import 'server-only';
import { cache } from 'react';
import type { Me } from './auth';
import { JOB_NAME_COLS, type jobName } from './job-name';
import { lateness } from './office';
import { extra, read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { atPacific, pacificParts, pacificToday } from './time';

/** The companies this person runs (owner or manager): their jobs are this person's work too. */
const offices = (me: Me) => me.companies.filter((c) => c.role !== 'technician').map((c) => c.id);
/** The orders somebody asked for; the ones they do; the ones of a company; and all that they do or run for others. */
const clientOrders = (uid: string): string => `client_id.eq.${uid}`;
export const proOrders = (uid: string): string => `pro_id.eq.${uid}`;
export const companyOrders = (id: string): string => `company_id.eq.${id}`;
const workOrders = (me: Me): string => [proOrders(me.id), ...(offices(me).length ? [`company_id.in.(${offices(me).join(',')})`] : [])].join(',');
/** Whose orders somebody's own pages list and count: the ones they asked for, the ones they do, and the ones of the company
 *  they run. The database lets the NovaFides team read every order; on their own Orders page those are not theirs. */
export const ownOrders = (me: Me): string => `${clientOrders(me.id)},${workOrders(me)}`;
/** Whose chats somebody's own Messages list and count: with a pro, with a neighbor, and the chats of the company they run. The
 *  team may open a chat that was reported; the other people's chats are not in its own list. */
export const ownChats = (me: Me): string => [`client_id.eq.${me.id}`, `pro_id.eq.${me.id}`, `peer_id.eq.${me.id}`, ...(offices(me).length ? [`company_id.in.(${offices(me).join(',')})`] : [])].join(',');
/** The start of a Bay Area day, `back` days ago (0: today): a confirmed visit whose last day (the database's `last_day`, 0109: a
 *  job may take several days) was before today is not closed yet (visitUnclosed). */
export const dayStart = (back = 0): string => { const n = pacificParts(new Date()); return atPacific(n.y, n.m, n.d - back, 0).toISOString(); };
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
/** All of them on somebody's own Orders page. */
export const ownReports = async (me: Me): Promise<Report[]> => [...await reportsToAnswer(me.id, clientOrders(me.id)), ...(me.pro || offices(me).length ? await reportsToAnswer(me.id, workOrders(me)) : [])]
  .sort((a, b) => a.created_at.localeCompare(b.created_at));
/** The client's own orders that wait for them, as orderPhrase says "act": a time to pick, a finished job to confirm, and a
 *  visit nobody closed, from the second day after it on. */
export const clientActs = (): string => `status.eq.needs_time,and(status.eq.done,client_confirmed_at.is.null),and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart(1)})`;
/** How many of the client's own orders wait for them: the ones above, the ones with a quote they have not answered yet, and the reports to
 *  answer. Null: not known just now (half of a number would say that the rest is done). */
export const clientActCount = cache(async (uid: string): Promise<number | null> => {
  if (!isLive()) return 0;
  const sb = await supabaseServer();
  const [{ count: steps }, { count: quotes }, reports] = await Promise.all([
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', uid).or(clientActs()),
    sb.from('bookings').select('id, quotes!quotes_booking_id_fkey!inner(id)', { count: 'exact', head: true }).eq('client_id', uid)
      .eq('quotes.status', 'sent').or(`valid_until.is.null,valid_until.gte.${pacificToday()}`, { referencedTable: 'quotes' })
      .in('status', ['assigning', 'requested', 'confirmed', 'on_the_way', 'in_progress']).or(`status.in.(assigning,requested,in_progress),starts_at.is.null,last_day.gte.${dayStart(1)}`),
    reportsCount(uid, clientOrders(uid)),
  ]);
  return steps == null || quotes == null || reports == null ? null : steps + quotes + reports;
});

/** Number of orders waiting for this person's action (shown on the Orders tab). */
export const actionCount = cache(async (me: Me): Promise<number> => {
  if (!isLive()) return 0;
  // Counted in the database, as the Orders page sorts them (orderPhrase "act"): the client's own orders above; for the pro
  // and the office the requests that can still be confirmed, the visits of past days nobody closed, and the company's jobs
  // with no technician. No row limit: a long history of finished jobs never hides a new request (Codex Part 9 review). And the
  // reports to answer, which stand above the orders there.
  const sb = await supabaseServer(); const cos = offices(me);
  const [mine, { count: theirs }, reports] = await Promise.all([
    clientActCount(me.id),
    sb.from('bookings').select('id', { count: 'exact', head: true }).neq('client_id', me.id).or(ownOrders(me))
      .or([`and(status.eq.requested,or(starts_at.is.null,starts_at.gt.${new Date(Date.now() + 36e5).toISOString()}))`, `and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart()})`,
        ...(cos.length ? [`and(status.eq.assigning,company_id.in.(${cos.join(',')}))`] : [])].join(',')),
    me.pro || cos.length ? reportsCount(me.id, workOrders(me)) : 0,
  ]);
  return mine == null || theirs == null || reports == null ? 0 : mine + theirs + reports; // (no number beside the tab, rather than a smaller one)
});

/** The company's open jobs that wait for its office: no technician yet, a visit nobody confirmed, or one of a past day that
 *  nobody closed. The office's list puts them first. */
export const officeWaits = (): string => `pro_id.is.null,status.eq.requested,and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart()})`;
/** Company office (Jobs tab): how many jobs need the office, each once, as "Needs attention" on its page names them: the ones above, the
 *  ones a technician or a client asked it about, the visits that are late now, and the ones with a report to answer. */
export const officeCount = cache(async (companyId: string, uid: string): Promise<number> => {
  if (!isLive()) return 0;
  const sb = await supabaseServer();
  const [waits, asked, out, reports] = await Promise.all([
    sb.from('bookings').select('id').eq('company_id', companyId).not('status', 'in', '(done,cancelled)').or(officeWaits()).then(extra),
    sb.from('office_requests').select('booking_id').eq('company_id', companyId).is('closed_at', null).then(extra),
    sb.from('bookings').select('id, status, starts_at, hours, eta_at').eq('company_id', companyId).in('status', ['confirmed', 'on_the_way']).gte('last_day', dayStart()).lt('starts_at', dayStart(-1)).then(extra),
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
