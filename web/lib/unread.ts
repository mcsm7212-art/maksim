import 'server-only';
import { cache } from 'react';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** Unread notifications of this person: all of them, and those that open a chat (quotes and passed jobs open one too).
 *  Exact counts from the database, so a long backlog is counted in full (one pair of queries per page view). */
export const unread = cache(async (uid: string): Promise<{ any: number; msgs: number }> => {
  if (!isLive()) return { any: 0, msgs: 0 };
  const sb = await supabaseServer();
  const mine = () => sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('read_at', null);
  const [all, chats] = await Promise.all([mine(), mine().like('link', '/messages/%')]);
  return { any: all.count ?? 0, msgs: chats.count ?? 0 };
});
