import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { redirect } from 'next/navigation';
import { NoteLine, type Note } from '@/components/NotesBox';
import { getMe } from '@/lib/auth';
import { getLang, titled } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { markRead } from '../actions';

export const generateMetadata = titled('Notifications');
const PAGE = 50;

/** Every notification of the person, newest first, 50 at a time; each opens its page. */
export default async function Notifications({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr('Notifications')}</h1><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/notifications');
  const sp = await searchParams;
  const before = /^\d{1,18}$/.test(sp.before ?? '') ? sp.before! : null;
  const sb = await supabaseServer();
  let q = sb.from('notifications').select('id, body, link, read_at, created_at').eq('user_id', me.id).order('id', { ascending: false }).limit(PAGE + 1);
  if (before) q = q.lt('id', before);
  const [{ data }, { count }] = await Promise.all([q, sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me.id).is('read_at', null)]);
  const rows = (data ?? []) as Note[]; const list = rows.slice(0, PAGE); const unread = count ?? 0;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr('My account')}</Link></div>
      <h1>{tr('Notifications')}</h1>
      {unread > 0 && <div className="chips" style={{ alignItems: 'center', marginBottom: 10 }}><span className="badge cu">{tr('{n} new', { n: unread })}</span>
        <ActionForm action={markRead}><button className="btn ghost sm">{tr('Mark all as read')}</button></ActionForm></div>}
      {list.length
        ? <ul className="note-list card formcard">{list.map((n) => <NoteLine key={n.id} n={n} tr={tr} lang={lang} />)}</ul>
        : <p className="mu">{tr(before ? 'No older notifications.' : 'No notifications yet.')}</p>}
      <div className="chips" style={{ marginTop: 12 }}>
        {rows.length > PAGE && <Link className="btn ghost sm" href={`/account/notifications?before=${list[list.length - 1].id}`}>{tr('Older notifications')} →</Link>}
        {before && <Link className="btn ghost sm" href="/account/notifications">{tr('Newest notifications')}</Link>}
      </div>
    </div></section>
  );
}
