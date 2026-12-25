import 'server-only';
import { read } from './read';
import type { supabaseServer } from './supabase/server';

type Sb = Awaited<ReturnType<typeof supabaseServer>>;
/** The records of these orders (their steps), a hundred orders at a time: one long answer would be cut at 1,000 rows. */
export async function stepsOf(sb: Sb, ids: string[], types: string[]): Promise<{ booking_id: string; type: string; created_at: string; payload: Record<string, unknown> | null; actor_id: string | null }[]> {
  const parts: string[][] = []; for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  const got = await Promise.all(parts.map((p) => sb.from('booking_events').select('booking_id, type, created_at, payload, actor_id').in('booking_id', p).in('type', types).order('created_at', { ascending: false }).limit(1000)));
  return got.flatMap((r) => (read<unknown[] | null>(r) ?? []) as { booking_id: string; type: string; created_at: string; payload: Record<string, unknown> | null; actor_id: string | null }[]);
}
/** When each request was last put to the pro: sent, moved by the client, or its time picked. "Waiting 3 h" counts from it on
 *  every page, as the database's reminders do (a request the client moved waits from the move). */
export async function lastAsked(sb: Sb, ids: string[]): Promise<Map<string, string>> {
  const at = new Map<string, string>();
  for (const e of await stepsOf(sb, ids, ['created', 'rescheduled', 'time_set'])) { const was = at.get(e.booking_id); if (!was || e.created_at > was) at.set(e.booking_id, e.created_at); }
  return at;
}
