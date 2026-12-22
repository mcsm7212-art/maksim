import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import { orderPhrase } from '@/lib/orders';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { slotLabel } from '@/lib/time';
import { navKind } from '@/lib/mode';
import { waitFor } from '@/lib/wait';

export const generateMetadata = titled('Orders');
export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Orders() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Orders')}</h1><p className="mu">{tr('Demo mode: nothing was saved. Connect the database to accept real sign-ups.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/orders');
  const sb = await supabaseServer();
  await sb.rpc('auto_confirm_done');
  const COLS = 'id, client_id, pro_id, service_id, status, starts_at, price_estimate, client_confirmed_at, created_at, pro:pros!bookings_pro_id_fkey(display_name), company:companies(name), quote:quotes!bookings_quote_fk(title)';
  // Open orders always load in full (an old open job never drops off behind a long history); the history shows the latest.
  const [{ data: open }, { data: past }] = await Promise.all([
    sb.from('bookings').select(COLS).or('status.not.in.(cancelled,done),and(status.eq.done,client_confirmed_at.is.null)').order('created_at', { ascending: false }).limit(500),
    sb.from('bookings').select(COLS).or('status.eq.cancelled,and(status.eq.done,client_confirmed_at.not.is.null)').order('created_at', { ascending: false }).limit(60),
  ]);
  const rows = [...(open ?? []), ...(past ?? [])] as any[];
  const groups = [
    // what waits for me, the longest wait first
    { title: 'Needs your action', list: rows.filter((b) => orderPhrase(b, b.client_id === me.id ? 'client' : 'pro').tone === 'act').sort((a, b) => a.created_at.localeCompare(b.created_at)) },
    { title: 'In progress', list: rows.filter((b) => ['wait', 'ok'].includes(orderPhrase(b, b.client_id === me.id ? 'client' : 'pro').tone) && !(b.status === 'done' && b.client_confirmed_at)) },
    { title: 'Finished', list: rows.filter((b) => b.status === 'cancelled' || (b.status === 'done' && b.client_confirmed_at)) },
  ];
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('What was agreed, when, and what is next')}</div>
      {/* a working pro reaches this page from the "Requests" tab: the page says the same */}
      <h1 className="pt">{tr((await navKind(me)) === 'pro' ? 'Requests' : 'Orders')}</h1>
      {rows.some((b) => b.client_id === me.id && b.status === 'done') && <p className="sm" style={{ margin: '-6px 0 14px' }}><Link href="/my-home">🏠 {tr('My home')}</Link> <span className="mu xs">· {tr('finished jobs, installed parts and warranties')}</span></p>}
      {!rows.length && <div className="card empty">{tr('No orders yet.')} <Link href="/search">{tr('Find a pro')}</Link></div>}
      {groups.map((g) => g.list.length > 0 && (
        <div key={g.title} style={{ marginBottom: 20 }}>
          <h2 className="h3">{tr(g.title)} <span className="mu sm">({g.list.length})</span></h2>
          <div className="list">{g.list.map((b) => { const role = b.client_id === me.id ? 'client' : 'pro'; const ph = orderPhrase(b, role); return (
            <Link key={b.id} href={`/orders/${b.id}`} className="card bk" style={{ textDecoration: 'none' }}>
              <span style={{ minWidth: 0 }}><span className={`ostatus ${ph.tone}`} style={{ fontSize: 14 }}>{tr(ph.text)}</span><br />
                <b>{b.quote?.title || svcName(serviceById(b.service_id ?? ''), lang) || tr('Estimate visit')}</b>
                <span className="mu sm"> · {role === 'client' ? (b.pro?.display_name ?? b.company?.name ?? '') : tr('Client')}{b.starts_at ? ` · ${slotLabel(b.starts_at, tr).join(' ')}` : ''}</span>
                {role === 'pro' && b.status === 'requested' && <><br /><span className="wait-badge xs">⏰ {tr('waiting {t}', { t: waitFor(b.created_at, tr) })}</span> <span className="mu xs">· {tr('sent only to you · free')}</span></>}</span>
              {b.price_estimate != null && <b className="num" style={{ fontSize: 22 }}>${Number(b.price_estimate).toLocaleString('en-US')}</b>}
            </Link>); })}</div>
        </div>))}
    </div></section>
  );
}
