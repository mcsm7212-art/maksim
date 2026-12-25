import 'server-only';
import { askJob, canAsk } from './ask-who';
import { getMe } from './auth';
import type { Trade } from './catalog';
import { mySaves } from './social';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import type { Pro } from './types';

/** Whether "Describe your job" (/ask) with these words has anybody to send it to: the rule of that page, for the links that lead
 *  there from an empty list. Those of the trade who may take it, nobody this client hid or blocked, and not the reader. */
export async function askReaches(words: string, trade: Trade, pros: Pro[]): Promise<boolean> {
  const [me, saves] = await Promise.all([getMe(), mySaves()]), job = askJob(words, trade);
  const able = pros.filter((p) => p.trade === trade && canAsk(p, job) && saves.get(p.id) !== 'hidden' && p.id !== me?.id);
  if (!able.length || !me || !isLive()) return able.length > 0;
  const { data } = await (await supabaseServer()).from('user_blocks').select('blocked_id').eq('user_id', me.id);
  return able.some((p) => !(data ?? []).some((b) => b.blocked_id === p.id));
}
