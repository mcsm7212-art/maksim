import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import MoneyToggle from '@/components/MoneyToggle';
import { redirect } from 'next/navigation';
import { NoteLine, type Note } from '@/components/NotesBox';
import { getMe } from '@/lib/auth';
import { getLang, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { makeT } from '@/lib/i18n-core';
import { moneyHidden } from '@/lib/money-view';
import { hiddenText } from '@/lib/notes';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { markRead } from '../actions';

export const generateMetadata = titled('Notifications');
const PAGE = 50;
// Where the page before ended: the time of its last line as the database gave it, and its number for lines of the same time.
const AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(\+00:00|Z)$/;

/** Every notification of the person, newest first, 50 at a time; each opens its page. The order is by time: a note that
 *  says how many there are now ("3 new comments") comes up again with every new one. */
export default async function Notifications({ searchParams }: { searchParams: Promise<{ before?: string; bid?: string; gone?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Notifications')}</h1><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  const sp = await searchParams;
  const before = AT.test(sp.before ?? '') && /^\d{1,18}$/.test(sp.bid ?? '') ? { at: sp.before!, id: sp.bid! } : null;
  if (!me) {
    const next = before ? `/account/notifications?${new URLSearchParams({ before: before.at, bid: before.id })}` : '/account/notifications';
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  const sb = await supabaseServer();
  let q = sb.from('notifications').select('id, body, link, read_at, created_at').eq('user_id', me.id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE + 1);
  if (before) q = q.or(`created_at.lt.${before.at},and(created_at.eq.${before.at},id.lt.${before.id})`);
  const [answer, { count }] = await Promise.all([q, sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me.id).is('read_at', null)]);
  const rows = (read(answer) ?? []) as Note[]; const list = rows.slice(0, PAGE); const unread = count ?? 0;
  const hide = Boolean(me.pro || me.companies.length) && await moneyHidden(); // (a client has no such button)
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr('My account')}</Link></div>
      <h1 className="pt">{tr('Notifications')}</h1>
      {sp.gone === '1' && <p className="note sm" role="status">{tr('There is nothing to open for this notification any more. The newest ones are below.')}</p>}
      <p className="mu sm"><Link className="tap" href="/account/contact#notes">{tr('Choose what we notify you about')}</Link></p>
      {unread > 0 && <div className="chips" style={{ alignItems: 'center', marginBottom: 10 }}><span className="badge cu">{nForm(unread, lang, FORMS.fresh)}</span>
        <ActionForm action={markRead}><button className="btn ghost sm">{tr('Mark all as read')}</button></ActionForm></div>}
      {hide && list.some((n) => hiddenText(n.body) !== n.body) && <div className="chips" style={{ marginBottom: 10 }}><MoneyToggle hidden tr={tr} /></div>}
      {list.length
        ? <ul className="note-list card formcard">{list.map((n) => <NoteLine key={n.id} n={n} hide={hide} tr={tr} lang={lang} />)}</ul>
        : <p className="mu">{tr(before ? 'No older notifications.' : 'No notifications yet.')}</p>}
      <div className="chips" style={{ marginTop: 12 }}>
        {rows.length > PAGE && <Link className="btn ghost sm" href={`/account/notifications?${new URLSearchParams({ before: list[list.length - 1].created_at, bid: String(list[list.length - 1].id) })}`}>{tr('Older notifications')} →</Link>}
        {before && <Link className="btn ghost sm" href="/account/notifications">{tr('Newest notifications')}</Link>}
      </div>
    </div></section>
  );
}
