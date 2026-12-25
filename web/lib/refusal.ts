import 'server-only';
import { cache } from 'react';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** Why NovaFides closed the page of a pro or a company (0103). `again_at`: the day they asked to look at it once more. */
export type Refusal = { reason: string; at: string; again_at: string | null; again_words: string | null };

/** The open refusal of a page, for the pro, the company's people and the administrator (nobody else may read it); null when there is none. */
export const refusalOf = cache(async (kind: 'pro' | 'company', id: string): Promise<Refusal | null> => {
  if (!isLive()) return null;
  const { data } = await (await supabaseServer()).from('refusals').select('reason, at, again_at, again_words').eq(kind === 'pro' ? 'pro_id' : 'company_id', id).maybeSingle();
  return data as Refusal | null;
});
