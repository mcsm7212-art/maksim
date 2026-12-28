import type { supabaseServer } from './supabase/server';
import { failed } from './lost';

type Mark = 'saved' | 'hidden';
type DB = Awaited<ReturnType<typeof supabaseServer>>;
const problem = (error: { code?: string }) => failed(error, 'Could not save. Please try again.', false);

/** An empty button may only create a row. Clearing a mark may only remove that exact mark.
 *  Use the unique (user_id, pro_id) pair at write time so two tabs cannot both win a check followed by a write. */
export async function saveProChoice(sb: DB, userId: string, proId: string, to: Mark | '', was?: Mark) {
  const pair = { user_id: userId, pro_id: proId };
  if (to) {
    const { error } = await sb.from('pro_saves').upsert({ ...pair, status: to }, { onConflict: 'user_id,pro_id', ignoreDuplicates: true });
    if (error) return problem(error);
  } else if (was) {
    const { error } = await sb.from('pro_saves').delete().match({ ...pair, status: was });
    if (error) return problem(error);
  }
  // A retry after a lost answer succeeds if the button is already in the requested state.
  const { data, error } = await sb.from('pro_saves').select('status').match(pair).maybeSingle();
  if (error) return problem(error);
  return (data?.status ?? '') === to ? null : 'Changed in another tab meanwhile. The button shows how it stands now.';
}
