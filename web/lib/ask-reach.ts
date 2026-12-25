import 'server-only';
import { askJob, canAsk } from './ask-who';
import { getMe } from './auth';
import type { Trade } from './catalog';
import { listSaves } from './list-saves';
import { isLive } from './supabase/config';
import type { Pro } from './types';

/** Whether "Describe your job" (/ask) with these words has anybody to send it to: the rule of that page, for the links that lead
 *  there from an empty list. Those of the trade who may take it, nobody this client hid or blocked, and not the reader. */
export async function askReaches(words: string, trade: Trade, pros: Pro[]): Promise<boolean> {
  const [me, saves] = await Promise.all([isLive() ? getMe() : null, listSaves()]), job = askJob(words, trade);
  return pros.some((p) => p.trade === trade && canAsk(p, job) && saves.get(p.id) !== 'hidden' && p.id !== me?.id);
}
