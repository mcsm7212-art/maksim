import NextSteps from '@/components/NextSteps';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { getLang } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { siteState } from '@/lib/site-state';

export const metadata = { title: 'Messages' };
/* eslint-disable @typescript-eslint/no-explicit-any */
const SHELVES = [['new', 'New'], ['mine', 'Client is waiting for me'], ['wait', 'Waiting for the client'], ['booked', 'Booked'], ['done', 'Finished'], ['other', 'Colleagues and neighbors']] as const;
type Shelf = (typeof SHELVES)[number][0];
export default async function Messages({ searchParams }: { searchParams: Promise<{ sent?: string; shelf?: string; failed?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('Messages')}</h2><p className="mu">{tr('Demo mode: chat turns on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/messages');
  const sb = await supabaseServer();
  const { data } = await sb.from('conversations')
    .select('id, client_id, pro_id, peer_id, quiet, last_message_at, pro:pros(display_name, slug), company:companies(name, slug), client:profiles!conversations_client_id_fkey(full_name), messages(body, photo_url, sender_id, created_at, auto)')
    .order('last_message_at', { ascending: false }).limit(50);
  // Chats started by another pro are colleague chats.
  const starters = [...new Set((data ?? []).map((c: any) => c.client_id as string))];
  const { data: proStarters } = starters.length ? await sb.from('pros').select('id').in('id', starters) : { data: [] as { id: string }[] };
  const colleague = new Set((proStarters ?? []).map((p) => p.id));
  // Neighbor chats: show the other person's short public name.
  const peerNames = new Map<string, string>();
  await Promise.all((data ?? []).filter((c: any) => c.peer_id).map(async (c: any) => {
    const other = c.client_id === me.id ? c.peer_id : c.client_id;
    peerNames.set(c.id, ((await sb.rpc('public_name', { uid: other })).data as string) ?? '');
  }));
  // A pro's inbox by shelves: what needs an answer first, what waits for the client, what is booked and what is finished.
  const sp = await searchParams;
  // After "ask up to 3 pros": the chosen pros who did not get the request, by name.
  const failedSlugs = sp.sent === 'ask' ? (sp.failed ?? '').split(',').filter((x) => /^[a-z0-9-]{1,80}$/.test(x)).slice(0, 3) : [];
  const { data: notSentRows } = failedSlugs.length ? await sb.from('pros').select('slug, display_name').in('slug', failedSlugs) : { data: [] as { slug: string; display_name: string }[] };
  const notSent = notSentRows ?? [];
  const shelfOf = new Map<string, Shelf>();
  if (me.pro) {
    const mine = (data ?? []).filter((c: any) => c.pro_id === me.id && !c.peer_id && !colleague.has(c.client_id));
    const cl = [...new Set(mine.map((c: any) => c.client_id as string))];
    const { data: bs } = cl.length ? await sb.from('bookings').select('client_id, status, created_at, done_at').eq('pro_id', me.id).in('client_id', cl) : { data: [] as any[] };
    const { data: qs } = mine.length ? await sb.from('quotes').select('conversation_id, created_at').in('conversation_id', mine.map((c: any) => c.id)) : { data: [] as any[] };
    const quoteAt = new Map<string, string[]>(); (qs ?? []).forEach((q: any) => quoteAt.set(q.conversation_id, [...(quoteAt.get(q.conversation_id) ?? []), q.created_at]));
    const active = new Set((bs ?? []).filter((b: any) => ['confirmed', 'on_the_way', 'in_progress'].includes(b.status)).map((b: any) => b.client_id));
    const finished = new Set((bs ?? []).filter((b: any) => b.status === 'done').map((b: any) => b.client_id));
    for (const c of data ?? []) {
      if (!mine.includes(c)) { shelfOf.set(c.id, 'other'); continue; }
      const real = [...(c.messages ?? [])].filter((m: any) => !m.auto);
      const latest = (xs: string[]) => xs.sort().at(-1) ?? '';
      // A quote is an answer too: the pro replied even when no text message was written.
      const myLast = latest([...real.filter((m: any) => m.sender_id === me.id).map((m: any) => m.created_at as string), ...(quoteAt.get(c.id) ?? []),
        ...(bs ?? []).filter((b: any) => b.client_id === c.client_id && b.status !== 'cancelled').map((b: any) => String(b.status === 'done' ? b.done_at ?? b.created_at : ['confirmed', 'on_the_way', 'in_progress'].includes(b.status) ? b.created_at : ''))]);
      const theirLast = latest(real.filter((m: any) => m.sender_id !== me.id).map((m: any) => m.created_at as string));
      const known = active.has(c.client_id) || finished.has(c.client_id);
      shelfOf.set(c.id, !myLast && !known && theirLast ? 'new' : theirLast > myLast ? 'mine' : active.has(c.client_id) ? 'booked' : finished.has(c.client_id) ? 'done' : 'wait');
    }
  }
  const { show } = await siteState();
  const shelf = SHELVES.some(([k]) => k === sp.shelf) ? (sp.shelf as Shelf) : null;
  const count = (k: Shelf) => [...shelfOf.values()].filter((v) => v === k).length;
  const rows = (data ?? []).filter((c: any) => !shelf || shelfOf.get(c.id) === shelf);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('Chat')}</div><h2>{tr('Messages')}</h2>
      {/* The social side, one tap from the Messages tab: pro friends and Pros I need, or neighbors for clients */}
      <nav className="chips social-strip" aria-label={tr('People')}>
        {me.pro
          ? <><Link className="chip" href="/friends?tab=friends">🤝 {tr('Friends')}</Link><Link className="chip" href="/friends?tab=helpers">🧰 {tr('Pros I need')}</Link>
              <Link className="chip" href="/friends">📰 {tr('Friends feed')}</Link><Link className="chip" href="/lounge">💬 {tr('All pros')}</Link></>
          : <><Link className="chip" href="/neighbors">🏘 {tr('Neighbors')}</Link>{show.feed && <Link className="chip" href="/feed">📰 {tr('Work & tips')}</Link>}
              {show.questions && <Link className="chip" href="/questions">❓ {tr('Questions')}</Link>}<Link className="chip" href="/my-pros">♥ {tr('My pros')}</Link></>}
      </nav>
      {sp.sent === 'ask' && <><div className="note">✓ {tr('Sent only to the pros you chose. Each answers in their own chat below.')}</div>
        {notSent.length > 0 && <div className="err" role="alert">{tr('Not delivered to:')} {notSent.map((p, i) => <span key={p.slug}>{i > 0 && ', '}<Link href={`/pro/${p.slug}`}>{p.display_name}</Link></span>)}. {tr('Open the profile and send the request again.')}</div>}
        <NextSteps tr={tr} now={1} steps={['Request sent', 'The pros answer with a price and how long it takes', 'You compare the answers and choose one']} /></>}
      {me.pro && (data ?? []).length > 0 && <div className="chips shelves" style={{ marginBottom: 12 }}>
        <Link className="chip" aria-pressed={!shelf} href="/messages">{tr('All')} <b>{(data ?? []).length}</b></Link>
        {SHELVES.filter(([k]) => count(k) > 0 || k === shelf).map(([k, l]) => <Link key={k} className={`chip${(k === 'new' || k === 'mine') && count(k) > 0 ? ' hot' : ''}`} aria-pressed={shelf === k} href={`/messages?shelf=${k}`}>{tr(l)} <b>{count(k)}</b></Link>)}
      </div>}
      <div className="list">
        {rows.map((c: any) => {
          const iAmClient = c.client_id === me.id;
          const title = c.peer_id ? peerNames.get(c.id) : iAmClient ? (c.pro?.display_name ?? c.company?.name) : `${c.client?.full_name || tr('Client')}${c.company ? ` · ${c.company.name}` : ''}`;
          const last = [...(c.messages ?? [])].sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))[0];
          return (
            <Link key={c.id} href={`/messages/${c.id}`} className="card bk" style={{ textDecoration: 'none' }}>
              <span style={{ minWidth: 0 }}><b>{title}</b>{colleague.has(c.client_id) && c.pro && <span className="badge cu" style={{ marginLeft: 8 }}>{tr('Colleague')}</span>}{c.quiet && !iAmClient && <span className="badge n" style={{ marginLeft: 8 }} title={tr('Wrote while you were not taking jobs')}>🔕 {tr('while paused')}</span>}{c.peer_id && <span className="badge n" style={{ marginLeft: 8 }}>{tr('Neighbor')}</span>}<br /><span className="mu sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{last ? `${last.sender_id === me.id ? `${tr('You')}: ` : ''}${last.body || (last.photo_url ? `📷 ${tr('Photo')}` : '')}` : tr('No messages yet')}</span></span>
              <span className="mu xs">{dateLabel(c.last_message_at, lang)}</span>
            </Link>
          );
        })}
        {(data ?? []).length > 0 && !rows.length && <div className="card empty">{tr('Nothing on this shelf.')}</div>}
        {!(data ?? []).length && <div className="card empty">{tr('No conversations yet. Open a pro or company page and press “Message”.')}</div>}
      </div>
    </div></section>
  );
}
