import 'server-only';
import type { Me } from './auth';
import { supabaseServer } from './supabase/server';

/** Why this account cannot be closed from the site right now (null: it can). The database checks the same (0087). */
export async function deleteBlock(me: Me): Promise<string | null> {
  if (me.pro || me.companies.length > 0 || me.role !== 'client') return 'This is a pro or company account: it has a public page, clients and maybe a team. To close it, write to support@novafides.pro and we will help.';
  const sb = await supabaseServer();
  const [o, u] = await Promise.all([
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', me.id).not('status', 'in', '(done,cancelled)'),
    // (a bill of $0, sent before 0103 for free work, is no debt)
    sb.from('invoices').select('id', { count: 'exact', head: true }).eq('client_id', me.id).eq('status', 'sent').gt('total', 0).is('client_paid_at', null),
  ]);
  // a check that could not be read is not a yes
  if (o.error || u.error || o.count == null || u.count == null) return 'Your orders and bills could not be checked. Check the connection and try again.';
  if (o.count > 0) return 'You have open orders. Finish or cancel them first, then come back here.';
  if (u.count > 0) return 'You have unpaid bills. Pay them (and press “I’ve paid”) or settle them with the pro first.';
  return null;
}
