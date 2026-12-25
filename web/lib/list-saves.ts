import 'server-only';
import { cache } from 'react';
import { getMe } from './auth';
import { read } from './read';
import { mySaves } from './social';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** The people this reader blocked. A list that was not read is never an empty one: the page then does not load ("Try again"),
 *  it does not show somebody the reader blocked. */
export const myBlocked = cache(async (): Promise<Set<string>> => {
  const me = isLive() ? await getMe() : null; if (!me) return new Set();
  const data = read(await (await supabaseServer()).from('user_blocks').select('blocked_id').eq('user_id', me.id));
  if (!data) throw new Error('database: the list of blocked people was not read');
  return new Set(data.map((b) => b.blocked_id as string));
});

/** My pros for a LIST of pros (search, near, online, a job's page, /ask): 'hidden' are those who stay out of it. A pro the
 *  reader blocked stays out as well: neither a message nor a request could go to them. Pages about one pro read `mySaves`. */
export const listSaves = cache(async (): Promise<Map<string, 'saved' | 'hidden'>> => {
  const [saves, blocked] = await Promise.all([mySaves(), myBlocked()]);
  if (!blocked.size) return saves;
  const all = new Map(saves); for (const id of blocked) all.set(id, 'hidden');
  return all;
});
