import NextSteps from '@/components/NextSteps';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { chatWhen, pacificToday } from '@/lib/time';
import Figure from '@/components/Figure';
import StartHere from '@/components/StartHere';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';
import { ownChats } from '@/lib/order-count';
import { siteState } from '@/lib/site-state';
import { usd } from '@/lib/money';

export async function generateMetadata() { return { title: makeT(await getLang())('Messages') }; }
/* eslint-disable @typescript-eslint/no-explicit-any */
// Chats 50 at a time, newest first; older ones are a tap away (the list used to stop at the newest 50).
const PAGE = 50;
// Where the page before ended: the time of its last chat as the database gave it, and its id for chats at the same time.
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:\d{2})?)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHELVES = [['new', 'New'], ['mine', 'Client is waiting for me'], ['wait', 'Waiting for the client'], ['booked', 'Booked'], ['done', 'Finished'], ['other', 'Colleagues and neighbors']] as const;
type Shelf = (typeof SHELVES)[number][0];
export default async function Messages({ searchParams }: { searchParams: Promise<{ sent?: string; to?: string; paused?: string; not?: string; why?: string; same?: string; shelf?: string; before?: string; bid?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Messages')}</h1><p className="mu">{tr('Demo mode: chat turns on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/messages');
  const sb = await supabaseServer();
  const sp = await searchParams;
  const older = sp.before && AT.test(sp.before) && sp.bid && UUID.test(sp.bid) ? { at: sp.before, id: sp.bid } : null;
  let list = sb.from('conversations')
    .select('id, client_id, pro_id, peer_id, between_pros, quiet, last_message_at, client_name, pro:pros(display_name, slug, photo_url, accent), company:companies(name, slug, logo_url, accent), client:profiles!conversations_client_id_fkey(full_name), messages(body, photo_url, sender_id, created_at, auto)').or(ownChats(me))
    .order('last_message_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE + 1);
  if (older) list = list.or(`last_message_at.lt."${older.at}",and(last_message_at.eq."${older.at}",id.lt.${older.id})`);
  const [{ data: got }, { count: total }] = await Promise.all([list, sb.from('conversations').select('id', { count: 'exact', head: true }).or(ownChats(me))]);
  const more = (got ?? []).length > PAGE; const data = (got ?? []).slice(0, PAGE); const lastRow: any = data.at(-1);
  // The newest quote of each chat (a chat with only a quote shows it instead of "No messages yet"), and the unread
  // notifications of each chat: one per new message or quote, cleared when the chat is opened.
  const ids = data.map((c: any) => c.id as string);
  const [{ data: qs }, { data: unreadNotes }] = await Promise.all([
    ids.length ? sb.from('quotes').select('conversation_id, title, total, created_at, status, valid_until, client_id').in('conversation_id', ids).order('created_at', { ascending: false }) : Promise.resolve({ data: [] as any[] }),
    ids.length ? sb.from('notifications').select('link').eq('user_id', me.id).is('read_at', null).in('link', ids.map((x) => `/messages/${x}`)).limit(2000) : Promise.resolve({ data: [] as any[] }),
  ]);
  const lastQuote = new Map<string, any>(); for (const q of qs ?? []) if (!lastQuote.has(q.conversation_id)) lastQuote.set(q.conversation_id, q);
  // A quote that waits for this client's answer: sent to them and still open (not answered, replaced, withdrawn or past
  // its "valid until" day), shown on the chat's row also after newer messages.
  const today = pacificToday();
  const waiting = new Map<string, any>(); for (const q of qs ?? []) if (q.client_id === me.id && q.status === 'sent' && (!q.valid_until || q.valid_until >= today) && !waiting.has(q.conversation_id)) waiting.set(q.conversation_id, q);
  const fresh = new Map<string, number>(); for (const n of unreadNotes ?? []) { const k = String(n.link).slice('/messages/'.length); fresh.set(k, (fresh.get(k) ?? 0) + 1); }
  // Chats of two pros with no work between them (between_pros, 0093: the database says which): the other pro's name and
  // photo, whoever opened the chat. A pro who asked me for work is a client here, like any other.
  const openers = [...new Set((data ?? []).filter((c: any) => c.between_pros && c.client_id !== me.id).map((c: any) => c.client_id as string))];
  const { data: proOpeners } = openers.length ? await sb.from('pros').select('id, display_name, photo_url, accent').in('id', openers) : { data: [] as any[] };
  const mates = new Map<string, any>((proOpeners ?? []).map((p: any) => [p.id as string, p]));
  const mateOf = (c: any) => (!c.between_pros ? null : c.client_id === me.id ? c.pro : mates.get(c.client_id) ?? null);
  // Neighbor chats (and a colleague whose page is closed now): the other person's short public name.
  const peerNames = new Map<string, string>();
  await Promise.all((data ?? []).filter((c: any) => c.peer_id || (c.between_pros && !mateOf(c))).map(async (c: any) => {
    const other = c.client_id === me.id ? c.peer_id ?? c.pro_id : c.client_id;
    peerNames.set(c.id, ((await sb.rpc('public_name', { uid: other })).data as string) ?? '');
  }));
  // A pro's inbox by shelves: what needs an answer first, what waits for the client, what is booked and what is finished.
  // Shelves sort the newest chats; older pages are one plain list.
  const shelfOf = new Map<string, Shelf>();
  if (me.pro && !older) {
    const mine = (data ?? []).filter((c: any) => c.pro_id === me.id && !c.peer_id && !c.between_pros);
    const cl = [...new Set(mine.map((c: any) => c.client_id as string))];
    const { data: bs } = cl.length ? await sb.from('bookings').select('client_id, status, created_at, done_at').eq('pro_id', me.id).in('client_id', cl) : { data: [] as any[] };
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
  // Just sent from "Describe your job": to whom it went, who may answer later and who did not get it, by name.
  const slugs = (x: unknown) => (sp.sent === 'ask' && typeof x === 'string' ? x.split(',').filter((v) => /^[a-z0-9-]{1,60}$/.test(v)).slice(0, 3) : []);
  const asked = { to: slugs(sp.to), paused: slugs(sp.paused), not: slugs(sp.not) };
  const { data: askedPros } = asked.to.length || asked.not.length ? await sb.from('pros').select('slug, display_name').in('slug', [...asked.to, ...asked.not]) : { data: [] as { slug: string; display_name: string }[] };
  const whom = (x: string[]) => x.flatMap((v) => askedPros?.find((p) => p.slug === v)?.display_name ?? []).join(', ');
  const { show } = await siteState();
  const shelf = !older && SHELVES.some(([k]) => k === sp.shelf) ? (sp.shelf as Shelf) : null;
  const count = (k: Shelf) => [...shelfOf.values()].filter((v) => v === k).length;
  const rows = (data ?? []).filter((c: any) => !shelf || shelfOf.get(c.id) === shelf);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('Chat')}</div><h1 className="pt">{tr('Messages')}</h1>
      {/* The social side, one tap from the Messages tab: pro friends and Pros I need, or neighbors for clients */}
      <nav className="chips social-strip" aria-label={tr('People')}>
        {me.pro
          ? <><Link className="chip" href="/friends">🤝 {tr('My pro friends')}</Link><Link className="chip" href="/friends?tab=helpers">🧰 {tr('Pros I need')}</Link><Link className="chip" href="/lounge">🛠 {tr('Pro Lounge')}</Link>
              {show.questions && <Link className="chip" href="/questions">❓ {tr('Questions')}</Link>}{show.feed && <Link className="chip" href="/feed">📰 {tr('Work & tips')}</Link>}</>
          : <><Link className="chip" href="/neighbors">🏘 {tr('Neighbors')}</Link>{show.feed && <Link className="chip" href="/feed">📰 {tr('Work & tips')}</Link>}
              {show.questions && <Link className="chip" href="/questions">❓ {tr('Questions')}</Link>}<Link className="chip" href="/my-pros">♥ {tr('My pros')}</Link></>}
      </nav>
      {sp.sent === 'ask' && <><div className="note">✓ {!whom(asked.to) ? tr('Sent only to the pros you chose. Each answers in their own chat below.')
        : tr(sp.same === '1' ? 'This request is with them already, so nothing was sent twice: {names}.' : 'Sent to {names}, and to nobody else. Each answers in their own chat below.', { names: whom(asked.to) })}
        {whom(asked.paused) && <><br />{tr('Not taking new jobs right now, so the answer may take longer: {names}.', { names: whom(asked.paused) })}</>}
        {asked.not.length > 0 && <><br />{sp.why === 'busy' ? `${tr('Not everyone you chose got it.')} ${tr('You opened too many new chats today. Tomorrow you can open new ones. The chats you already have stay open.')}`
          : <>{whom(asked.not) ? tr('Did not get it, because they cannot take requests right now: {names}. You can choose someone else.', { names: whom(asked.not) }) : tr('Not everyone you chose got it: some cannot take requests right now. You can choose someone else.')} <Link href="/search">{tr('Find a pro')} →</Link></>}</>}</div>
        <NextSteps tr={tr} now={1} steps={['Request sent', 'The pros answer with a price and how long it takes', 'You compare the answers and choose one']} /></>}
      {older && <p className="mu sm" style={{ marginBottom: 10 }}>{tr('Older chats')} · <Link href="/messages">{tr('Newest chats')}</Link></p>}
      {me.pro && !older && data.length > 0 && <div className="chips shelves" style={{ marginBottom: 12 }}>
        <Link className="chip" aria-current={(!shelf) ? 'true' : undefined} href="/messages">{tr('All')} <b>{total ?? data.length}</b></Link>
        {SHELVES.filter(([k]) => count(k) > 0 || k === shelf).map(([k, l]) => <Link key={k} className={`chip${(k === 'new' || k === 'mine') && count(k) > 0 ? ' hot' : ''}`} aria-current={shelf === k ? 'true' : undefined} href={`/messages?shelf=${k}`}>{tr(l)} <b>{count(k)}</b></Link>)}
      </div>}
      <div className="list">
        {rows.map((c: any) => {
          const iAmClient = c.client_id === me.id;
          const mate = mateOf(c);
          const title = mate ? mate.display_name : c.peer_id || c.between_pros ? peerNames.get(c.id) : iAmClient ? (c.pro?.display_name ?? c.company?.name ?? tr('Pro')) : `${c.client?.full_name || c.client_name || tr('Client')}${c.company ? ` · ${c.company.name}` : ''}`;
          const last = [...(c.messages ?? [])].sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))[0];
          const q = lastQuote.get(c.id); const quoteLast = q && (!last || q.created_at > last.created_at);
          const news = fresh.get(c.id) ?? 0;
          const wq = waiting.get(c.id);
          // a client sees whom they write to: the pro's photo, or the company's logo; colleagues see each other
          const face = mate ? { name: mate.display_name, photo: mate.photo_url, accent: mate.accent } : iAmClient && !c.peer_id ? (c.pro ? { name: c.pro.display_name, photo: c.pro.photo_url, accent: c.pro.accent } : c.company ? { name: c.company.name, photo: c.company.logo_url, accent: c.company.accent } : null) : null;
          return (
            <Link key={c.id} href={`/messages/${c.id}`} className={`card bk${face ? ' chat-row' : ''}`} style={{ textDecoration: 'none' }}>
              {face && <span className="chat-ava" aria-hidden><Figure name={face.name || '?'} accent={face.accent ?? '#B57A50'} photo={face.photo ?? null} /></span>}
              <span style={{ minWidth: 0 }}><b style={{ marginRight: 4 }}>{title}</b>{c.between_pros && <> <span className="badge cu">{tr('Colleague')}</span></>}{c.quiet && !iAmClient && <> <span className="badge n" title={tr('Wrote while you were not taking jobs')}>🔕 {tr('while paused')}</span></>}{c.peer_id && <> <span className="badge n">{tr('Neighbor')}</span></>}<br /><span className="mu sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quoteLast ? `🧾 ${tr('Quote: {total}', { total: usd(Number(q.total)) })} · ${q.title}` : last ? `${last.sender_id === me.id ? `${tr('You')}: ` : ''}${last.body || (last.photo_url ? `📷 ${tr('Photo')}` : '')}` : tr('No messages yet')}</span>
                {wq && <span className="qwait xs">🧾 {tr('Quote {total} waits for your answer', { total: usd(Number(wq.total)) })}</span>}</span>
              <span className="mu xs" style={{ textAlign: 'right', flex: 'none' }}>{news > 0 && <><span className="badge cu">{nForm(news, lang, FORMS.fresh)}</span><br /></>}<time dateTime={c.last_message_at}>{chatWhen(c.last_message_at, lang)}</time></span>
            </Link>
          );
        })}
        {data.length > 0 && !rows.length && <div className="card empty">{tr('Nothing on this shelf.')}</div>}
        {!data.length && !older && (me.pro ? <div className="card empty">{tr('No conversations yet. Clients write to you from your page; a colleague you can write to yourself.')} <Link href="/friends?tab=friends">{tr('Find a colleague')}</Link></div>
          : <StartHere tr={tr} what="Your chats with pros will appear here: their questions, quotes and photos. Find a pro and press “Message” on their page." />)}
        {!data.length && older && <div className="card empty">{tr('No older chats.')}</div>}
      </div>
      {(more || older) && <div className="chips" style={{ marginTop: 12 }}>
        {more && lastRow && <Link className="chip" href={`/messages?before=${encodeURIComponent(lastRow.last_message_at)}&bid=${lastRow.id}`}>{tr('Older chats')} →</Link>}
        {older && <Link className="chip" href="/messages">{tr('Newest chats')}</Link>}
      </div>}
    </div></section>
  );
}
