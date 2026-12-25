import 'server-only';
import { cache } from 'react';
import type { T } from './i18n-base';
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
/** Why a page was closed: the administrator's own words, or one of the two reasons the database writes itself (a license that ended, and a page
 *  closed without a reason: 0112), said in the reader's language. */
export function whySay(why: string, tr: T): string {
  const lic = /^the CSLB license #(\d+) is not active in the official list$/.exec(why);
  return lic ? tr('the CSLB license #{a} is not active in the official list', { a: lic[1] }) : why === 'please contact support' ? tr('no reason was written down') : why;
}
