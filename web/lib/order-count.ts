import 'server-only';
import { cache } from 'react';
import type { Me } from './auth';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { atPacific, pacificParts, pacificToday } from './time';

/** The companies this person runs (owner or manager): their jobs are this person's work too. */
const offices = (me: Me) => me.companies.filter((c) => c.role !== 'technician').map((c) => c.id);
/** Whose orders somebody's own pages list and count: the ones they asked for, the ones they do, and the ones of the company
 *  they run. The database lets the NovaFides team read every order; on their own Orders page those are not theirs. */
export const ownOrders = (me: Me): string => [`client_id.eq.${me.id}`, `pro_id.eq.${me.id}`, ...(offices(me).length ? [`company_id.in.(${offices(me).join(',')})`] : [])].join(',');
/** Whose chats somebody's own Messages list and count: with a pro, with a neighbor, and the chats of the company they run. The
 *  team may open a chat that was reported; the other people's chats are not in its own list. */
export const ownChats = (me: Me): string => [`client_id.eq.${me.id}`, `pro_id.eq.${me.id}`, `peer_id.eq.${me.id}`, ...(offices(me).length ? [`company_id.in.(${offices(me).join(',')})`] : [])].join(',');
/** The start of a Bay Area day, `back` days ago (0: today): a confirmed visit whose last day (the database's `last_day`, 0109: a
 *  job may take several days) was before today is not closed yet (visitUnclosed). */
export const dayStart = (back = 0): string => { const n = pacificParts(new Date()); return atPacific(n.y, n.m, n.d - back, 0).toISOString(); };
/** The client's own orders that wait for them, as orderPhrase says "act": a time to pick, a finished job to confirm, and a
 *  visit nobody closed, from the second day after it on. */
export const clientActs = (): string => `status.eq.needs_time,and(status.eq.done,client_confirmed_at.is.null),and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart(1)})`;
/** How many of the client's own orders wait for them: the ones above, and the ones with a quote they have not answered yet. Null: not known
 *  just now (half of a number would say that the rest is done). */
export const clientActCount = cache(async (uid: string): Promise<number | null> => {
  if (!isLive()) return 0;
  const sb = await supabaseServer();
  const [{ count: steps }, { count: quotes }] = await Promise.all([
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', uid).or(clientActs()),
    sb.from('bookings').select('id, quotes!quotes_booking_id_fkey!inner(id)', { count: 'exact', head: true }).eq('client_id', uid)
      .eq('quotes.status', 'sent').or(`valid_until.is.null,valid_until.gte.${pacificToday()}`, { referencedTable: 'quotes' })
      .in('status', ['assigning', 'requested', 'confirmed', 'on_the_way', 'in_progress']).or(`status.in.(assigning,requested,in_progress),starts_at.is.null,last_day.gte.${dayStart(1)}`),
  ]);
  return steps == null || quotes == null ? null : steps + quotes;
});

/** Number of orders waiting for this person's action (shown on the Orders tab). */
export const actionCount = cache(async (me: Me): Promise<number> => {
  if (!isLive()) return 0;
  // Counted in the database, as the Orders page sorts them (orderPhrase "act"): the client's own orders above; for the pro
  // and the office the requests that can still be confirmed, the visits of past days nobody closed, and the company's jobs
  // with no technician. No row limit: a long history of finished jobs never hides a new request (Codex Part 9 review).
  const sb = await supabaseServer(); const cos = offices(me);
  const [mine, { count: theirs }] = await Promise.all([
    clientActCount(me.id),
    sb.from('bookings').select('id', { count: 'exact', head: true }).neq('client_id', me.id).or(ownOrders(me))
      .or([`and(status.eq.requested,or(starts_at.is.null,starts_at.gt.${new Date(Date.now() + 36e5).toISOString()}))`, `and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart()})`,
        ...(cos.length ? [`and(status.eq.assigning,company_id.in.(${cos.join(',')}))`] : [])].join(',')),
  ]);
  return mine == null || theirs == null ? 0 : mine + theirs; // (no number beside the tab, rather than a smaller one)
});

/** The company's open jobs that wait for its office: no technician yet, a visit nobody confirmed, or one of a past day that
 *  nobody closed. The Jobs tab counts them, and the office's list puts them first. */
export const officeWaits = (): string => `pro_id.is.null,status.eq.requested,and(status.in.(confirmed,on_the_way),last_day.lt.${dayStart()})`;
/** Company office (Jobs tab): how many jobs wait for the office (officeWaits). */
export const officeCount = cache(async (companyId: string): Promise<number> => {
  if (!isLive()) return 0;
  const { count } = await (await supabaseServer()).from('bookings').select('id', { count: 'exact', head: true }).eq('company_id', companyId)
    .not('status', 'in', '(done,cancelled)').or(officeWaits());
  return count ?? 0;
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
