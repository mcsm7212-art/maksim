import 'server-only';
import { cache } from 'react';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** Number of orders waiting for this person's action (shown on the Orders tab). */
export const actionCount = cache(async (uid: string): Promise<number> => {
  if (!isLive()) return 0;
  // Counted in the database, as the Orders page sorts them (orderPhrase "act"): the client's own orders to pick a time for
  // or to confirm, and the requests the pro (or the company office) has to confirm. No row limit: a long history of
  // finished jobs never hides a new request (Codex Part 9 review).
  const sb = await supabaseServer();
  const [{ count: mine }, { count: theirs }] = await Promise.all([
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', uid).or('status.eq.needs_time,and(status.eq.done,client_confirmed_at.is.null)'),
    sb.from('bookings').select('id', { count: 'exact', head: true }).neq('client_id', uid).eq('status', 'requested'),
  ]);
  return (mine ?? 0) + (theirs ?? 0);
});

/** Company office (Jobs tab): open jobs that wait for the office, the same ones its jobs list puts first (no technician
 *  yet, or a visit nobody confirmed). The client/pro count above leaves out jobs that wait for a technician. */
export const officeCount = cache(async (companyId: string): Promise<number> => {
  if (!isLive()) return 0;
  const { count } = await (await supabaseServer()).from('bookings').select('id', { count: 'exact', head: true }).eq('company_id', companyId)
    .not('status', 'in', '(done,cancelled)').or('pro_id.is.null,status.eq.requested');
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
