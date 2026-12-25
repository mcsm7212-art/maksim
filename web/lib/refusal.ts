import 'server-only';
import { cache } from 'react';
import { read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** Why NovaFides closed the page of a pro or a company (0103). `again_at`: when they asked to look at it once more, null when that was
 *  answered. `asked_at`: the last request, answered or not: the next one goes a day after it (0112). */
export type Refusal = { reason: string; at: string; again_at: string | null; again_words: string | null; asked_at: string | null };

/** The open refusal of a page, for the pro, the company's people and the administrator (nobody else may read it); null when there is none. */
export const refusalOf = cache(async (kind: 'pro' | 'company', id: string): Promise<Refusal | null> => {
  if (!isLive()) return null;
  return read(await (await supabaseServer()).from('refusals').select('reason, at, again_at, again_words, asked_at').eq(kind === 'pro' ? 'pro_id' : 'company_id', id).maybeSingle()) as Refusal | null;
});
