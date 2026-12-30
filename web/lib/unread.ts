import 'server-only';
import { cache } from 'react';
import type { Me } from './auth';
import type { NavKind } from './mode';
import { ownChats } from './order-count';
import { waitingChats } from './pro-today';
import { extra } from './read';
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

/** Personal notifications remain in the notification center. Only a chat in this inbox
 *  can light up its message icon. Count a pro's waiting + unread threads once each. */
export const inboxBadge = cache(async (me: Me, kind: NavKind): Promise<number> => {
  if (!isLive()) return 0;
  const { msgs } = await unread(me.id);
  if (!me.pro && !me.companies.length) return msgs;
  const waiting = kind === 'pro' ? await waitingChats().catch(() => null) : [];
  if (!waiting) return 0;
  const threads = new Set(waiting.map(w => w.conversation_id));
  if (!msgs) return threads.size;
  const sb = await supabaseServer();
  // Page over unread notifications only. Limiting the list of conversations would omit older threads.
  const counts = new Map<string, number>();
  for (let start = 0; start < msgs; start += 500) {
    const links = extra(await sb.from('notifications').select('link').eq('user_id', me.id).is('read_at', null)
      .like('link', '/messages/%').order('id').range(start, start + 499));
    if (!links) return 0;
    for (const row of links) {
      const id = /^\/messages\/([a-f0-9-]{36})(?:[?#]|$)/i.exec(row.link)?.[1].toLowerCase();
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    if (links.length < 500) break;
  }
  const ids = [...counts.keys()];
  let notices = 0;
  for (let i = 0; i < ids.length; i += 80) {
    const rows = extra(await sb.from('conversations').select('id').or(ownChats(me, kind)).in('id', ids.slice(i, i + 80)));
    if (!rows) return 0;
    for (const { id } of rows) {
      threads.add(id);
      notices += counts.get(id) ?? 0;
    }
  }
  return kind === 'pro' ? threads.size : notices;
});
