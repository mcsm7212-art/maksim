import 'server-only';
import { cache } from 'react';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** Unread notifications of this person: all of them, and those about messages (one query per page view). */
export const unread = cache(async (uid: string): Promise<{ any: number; msgs: number }> => {
  if (!isLive()) return { any: 0, msgs: 0 };
  const { data } = await (await supabaseServer()).from('notifications').select('link').eq('user_id', uid).is('read_at', null).limit(100);
  const rows = data ?? [];
  return { any: rows.length, msgs: rows.filter((n) => String(n.link ?? '').startsWith('/messages/')).length };
});
