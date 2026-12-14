/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { serviceById } from '@/lib/catalog';
import { svcName, type Lang, type T } from '@/lib/i18n-core';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, pacificParts, slotLabel } from '@/lib/time';

/**
 * The pro's day at a glance, first thing in the account: visits today (Bay Area time), visits that still
 * need the pro's confirmation and chats where the last word is the client's. A quote counts as an answer.
 */
export default async function ProToday({ uid, tr, lang }: { uid: string; tr: T; lang: Lang }) {
  const sb = await supabaseServer();
  const n = pacificParts(new Date());
  const from = atPacific(n.y, n.m, n.d, 0).toISOString(); const to = atPacific(n.y, n.m, n.d + 1, 0).toISOString();
  const [{ data: visits }, { count: toConfirm }, { data: convs }, { data: nextUp }] = await Promise.all([
    sb.from('bookings').select('id, service_id, starts_at, status, client:profiles!bookings_client_id_fkey(full_name)')
      .eq('pro_id', uid).in('status', ['confirmed', 'on_the_way', 'in_progress']).gte('starts_at', from).lt('starts_at', to).order('starts_at'),
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', uid).eq('status', 'requested'),
    sb.from('conversations').select('id, messages(sender_id, created_at, auto), quotes(created_at)')
      .eq('pro_id', uid).is('peer_id', null).order('last_message_at', { ascending: false }).limit(50),
    // With no visits today the card opens on the nearest one.
    sb.from('bookings').select('id, service_id, starts_at').eq('pro_id', uid).in('status', ['confirmed', 'on_the_way']).gte('starts_at', to).order('starts_at').limit(1),
  ]);
  const waiting = (convs ?? []).filter((c: any) => {
    const real = (c.messages ?? []).filter((m: any) => !m.auto);
    const theirs = real.filter((m: any) => m.sender_id !== uid).map((m: any) => String(m.created_at)).sort().at(-1);
    const mine = [...real.filter((m: any) => m.sender_id === uid).map((m: any) => String(m.created_at)), ...(c.quotes ?? []).map((q: any) => String(q.created_at))].sort().at(-1) ?? '';
    return Boolean(theirs) && theirs! > mine;
  }).length;
  const list = (visits ?? []) as any[];
  const day = new Date().toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'long', day: 'numeric' });
  const tiles: [string, number, string, boolean][] = [
    ['/account/calendar', list.length, 'Visits today', false],
    ['/orders', toConfirm ?? 0, 'Visits to confirm', (toConfirm ?? 0) > 0],
    ['/messages', waiting, 'Clients waiting for a reply', waiting > 0],
  ];
  return (
    <div className="card today-card" id="today">
      <div className="today-h"><b>{tr('Today')}</b> <span className="mu xs">{day}</span></div>
      <div className="today-tiles">
        {tiles.map(([href, num, label, hot]) => <Link key={label} href={href} className={hot ? 'hot' : undefined}><b className="num">{num}</b><span>{tr(label)}</span></Link>)}
      </div>
      {list.length > 0 && <ul className="today-list">{list.map((v) => (
        <li key={v.id}><Link href={`/orders/${v.id}`}><span className="num">{slotLabel(v.starts_at, tr)[1]}</span>
          <span>{svcName(serviceById(v.service_id ?? ''), lang) || tr('Estimate visit')}</span>
          <span className="mu">{String(v.client?.full_name ?? '').split(' ')[0]}</span></Link></li>))}</ul>}
      {!list.length && (nextUp ?? [])[0] && <Link className="today-next" href={`/orders/${(nextUp as any[])[0].id}`}>{tr('Next visit')}: <b>{slotLabel((nextUp as any[])[0].starts_at, tr).join(' ')}</b> · {svcName(serviceById((nextUp as any[])[0].service_id ?? ''), lang) || tr('Estimate visit')}</Link>}
      {!list.length && !(nextUp ?? []).length && !toConfirm && !waiting && <span className="mu sm">{tr('Nothing waits for you right now. New requests and messages show up here.')}</span>}
    </div>
  );
}
