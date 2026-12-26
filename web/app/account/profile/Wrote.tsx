import { getLang, getT } from '@/lib/i18n';
import { extra } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';

// The note that the database writes for the administrator (admin_write): these words, and the address `at`. A note about a comment begins
// with a name that its owner chose, and leads to the post.
const HEAD = 'NovaFides writes to you: ';
/** The last words of NovaFides to this person, for a month: how to show an ID or a paper, or what is wrong with a number. Their note and
 *  their email lead to this place, so the words stand here too, with the way to answer: about a pro's page there, about a company on its own. */
export default async function Wrote({ me, at }: { me: string; at: '/account/profile#checks' | '/business/profile' }) {
  const tr = await getT(), lang = await getLang(), sb = await supabaseServer();
  const n = extra<{ body: string; created_at: string } | null>(await sb.from('notifications').select('body, created_at').eq('user_id', me).eq('link', at).like('body', `${HEAD}%`)
    .gte('created_at', new Date(Date.now() - 30 * 86400_000).toISOString()).order('id', { ascending: false }).limit(1).maybeSingle());
  return n && (
    <div className="note" style={{ marginBottom: 12 }}>
      <b>{tr('NovaFides wrote to you')}</b> <span className="mu xs">{dateLabel(n.created_at, lang)}</span>
      <p style={{ margin: '4px 0', overflowWrap: 'anywhere' }}>{n.body.slice(HEAD.length)}</p>
      <span className="sm">{tr('To answer, write to support@novafides.pro.')}</span>
    </div>);
}
