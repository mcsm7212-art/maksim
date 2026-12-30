import { navKind } from '@/lib/mode';
import SectionIcon from '@/components/SectionIcon';
import AutoRefresh from '@/components/AutoRefresh';
import Press from '@/components/Press';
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
import { allRows } from '@/lib/office';
import { waitingChats } from '@/lib/pro-today';
import { extra, read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { siteState } from '@/lib/site-state';
import { HIDDEN_AMOUNT, usd } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import MoneyToggle from '@/components/MoneyToggle';
import { openChat } from './actions';
import { jobWords } from '@/lib/job-name';
import { messageText } from './words';
import Spoken from '@/components/Spoken';

export async function generateMetadata() { return { title: makeT(await getLang())('Messages') }; }
/* eslint-disable @typescript-eslint/no-explicit-any */
// Chats 50 at a time, newest first; older ones are a tap away (the list used to stop at the newest 50).
const PAGE = 50; const NONE = '00000000-0000-0000-0000-000000000000';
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
  const hiring = await navKind(me) === 'client';
  const workingPro = !hiring && !!me.pro;
  const sb = await supabaseServer();
  const sp = await searchParams;
  const older = sp.before && AT.test(sp.before) && sp.bid && UUID.test(sp.bid) ? { at: sp.before, id: sp.bid } : null;
  // A chat somebody only opened, without a word, is no chat yet for the other side: it stands in the list of the one who
  // opened it (the client's; "clients always write first") and is counted nowhere else (has_words, 0103).
  const seen = `client_id.eq.${me.id},has_words.is.true`;
  const offices = me.companies.filter((c) => c.role !== 'technician'), cos = offices.map((c) => c.id);
  // The people of my own office and team: a chat of the office with one of them is no client's chat.
  const staff = cos.length ? extra<any[] | null>(await sb.from('company_members').select('profile_id, company_id, role').in('company_id', cos)) ?? [] : [];
  const teamRole = (c: any): string | null => (c.company_id && c.client_id !== me.id ? staff.find((m) => m.company_id === c.company_id && m.profile_id === c.client_id)?.role ?? null : null);
  // A pro's inbox by shelves: what needs an answer first, what waits for the client, what is booked and what is finished.
  // Every chat is sorted, not only the newest 50, so the numbers are true; "waits" is the same list as on Today and on the
  // Messages tab (0082), for a company's chats the one of its office page. Read light: whether anybody of us answered, whether
  // there was a quote.
  const shelfOf = new Map<string, Shelf>(); let all: any[] = [];
  if (workingPro) {
    const ours = { referencedTable: 'ours' };
    const us = [...new Set([me.id, ...staff.map((x) => x.profile_id as string)])];
    const [chats, jobs, waits] = await Promise.all([
      allRows<any>((from, to) => sb.from('conversations').select('id, client_id, company_id, peer_id, between_pros, client_gone, last_message_at, ours:messages(id), quotes(id)').or(ownChats(me)).or(seen)
        .not('ours.auto', 'is', true).in('ours.sender_id', us).limit(1, ours).limit(1, { referencedTable: 'quotes' })
        .order('last_message_at', { ascending: false }).order('id', { ascending: false }).range(from, to)),
      allRows<any>((from, to) => sb.from('bookings').select('client_id, pro_id, company_id, status').or([`pro_id.eq.${me.id}`, ...(cos.length ? [`company_id.in.(${cos.join(',')})`] : [])].join(','))
        .in('status', ['confirmed', 'on_the_way', 'in_progress', 'done']).order('created_at').order('id').range(from, to)),
      Promise.all([waitingChats(), ...cos.map((cid) => sb.rpc('office_waiting_chats', { cid }).then(read<{ conversation_id: string }[] | null>))]),
    ]);
    all = chats; const waiting = new Set(waits.flatMap((w) => (w ?? []).map((x) => x.conversation_id)));
    const jobsOf = new Map<string, any[]>(); for (const b of jobs) jobsOf.set(b.client_id, [...(jobsOf.get(b.client_id) ?? []), b]);
    for (const c of all) {
      if (c.peer_id || c.between_pros || c.client_id === me.id || teamRole(c)) { shelfOf.set(c.id, 'other'); continue; }
      if (c.client_gone) { shelfOf.set(c.id, 'done'); continue; } // nobody is there to be answered
      const theirs = (jobsOf.get(c.client_id) ?? []).filter((b) => (c.company_id ? b.company_id === c.company_id : b.pro_id === me.id));
      const myTurn = waiting.has(c.id);
      // A quote is an answer too, and so is a visit: the pro replied even when no text message was written.
      shelfOf.set(c.id, myTurn ? (c.ours?.length || c.quotes?.length || theirs.length ? 'mine' : 'new') : theirs.some((b) => b.status !== 'done') ? 'booked' : theirs.length ? 'done' : 'wait');
    }
  }
  const shelf = workingPro && SHELVES.some(([k]) => k === sp.shelf) ? (sp.shelf as Shelf) : null;
  const count = (k: Shelf) => [...shelfOf.values()].filter((v) => v === k).length;
  let list = sb.from('conversations')
    .select('id, client_id, pro_id, company_id, peer_id, between_pros, quiet, last_message_at, client_name, pro_name, company_name, pro:pros(display_name, slug, photo_url, accent), company:companies(name, slug, logo_url, accent), client:profiles!conversations_client_id_fkey(full_name), messages(body, photo_url, sender_id, created_at, auto)').or(ownChats(me)).or(seen)
    .order('created_at', { referencedTable: 'messages', ascending: false }).order('id', { referencedTable: 'messages', ascending: false }).limit(2, { referencedTable: 'messages' })
    .order('last_message_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE + 1);
  const next = (c: any) => !older || c.last_message_at < older.at || (c.last_message_at === older.at && c.id < older.id);
  if (shelf) list = list.in('id', [NONE, ...all.filter((c) => shelfOf.get(c.id) === shelf && next(c)).slice(0, PAGE + 1).map((c) => c.id as string)]);
  else if (older) list = list.or(`last_message_at.lt."${older.at}",and(last_message_at.eq."${older.at}",id.lt.${older.id})`);
  const got = read<any[] | null>(await list);
  const more = (got ?? []).length > PAGE; const data = (got ?? []).slice(0, PAGE); const lastRow: any = data.at(-1);
  // The newest quote of each chat (a chat with only a quote shows it instead of "No messages yet"), and the unread
  // notifications of each chat: one per new message or quote, cleared when the chat is opened.
  const ids = data.map((c: any) => c.id as string);
  const [qs, unreadNotes] = await Promise.all([
    ids.length ? sb.from('quotes').select('conversation_id, title, total, created_at, status, valid_until, client_id').in('conversation_id', ids).order('created_at', { ascending: false }).then((r) => extra<any[] | null>(r)) : [] as any[],
    ids.length ? sb.from('notifications').select('link').eq('user_id', me.id).is('read_at', null).in('link', ids.map((x) => `/messages/${x}`)).limit(2000).then((r) => extra<any[] | null>(r)) : [] as any[],
  ]);
  const lastQuote = new Map<string, any>(); for (const q of qs ?? []) if (!lastQuote.has(q.conversation_id)) lastQuote.set(q.conversation_id, q);
  // The pro or the office of a visit may have opened the chat themselves and not written yet (open_job_chat): an empty chat
  // with them stands here once there is a word. The order page leads to it.
  const bare = me.pro || !qs ? [] : data.filter((c: any) => c.client_id === me.id && !c.peer_id && !c.messages?.length && !lastQuote.has(c.id));
  const { data: visits } = bare.length ? await sb.from('bookings').select('pro_id, company_id').eq('client_id', me.id).limit(1000) : { data: [] as any[] };
  const rows = data.filter((c: any) => !bare.includes(c) || !(visits ?? []).some((b: any) => (c.company_id ? b.company_id === c.company_id : b.pro_id === c.pro_id)));
  // A quote that waits for this client's answer: sent to them and still open (not answered, replaced, withdrawn or past
  // its "valid until" day), shown on the chat's row also after newer messages.
  const today = pacificToday();
  const waiting = new Map<string, any>(); for (const q of qs ?? []) if (q.client_id === me.id && q.status === 'sent' && (!q.valid_until || q.valid_until >= today) && !waiting.has(q.conversation_id)) waiting.set(q.conversation_id, q);
  const fresh = new Map<string, number>(); for (const n of unreadNotes ?? []) { const k = String(n.link).slice('/messages/'.length); fresh.set(k, (fresh.get(k) ?? 0) + 1); }
  // Chats of two pros with no work between them (between_pros, 0093: the database says which): the other pro's name and
  // photo, whoever opened the chat. A pro who asked me for work is a client here, like any other; one of my own team is not.
  const openers = [...new Set((data ?? []).filter((c: any) => (c.between_pros && c.client_id !== me.id) || teamRole(c)).map((c: any) => c.client_id as string))];
  const { data: proOpeners } = openers.length ? await sb.from('pros').select('id, display_name, photo_url, accent').in('id', openers) : { data: [] as any[] };
  const mates = new Map<string, any>((proOpeners ?? []).map((p: any) => [p.id as string, p]));
  const mateOf = (c: any) => (!c.between_pros && !teamRole(c) ? null : c.client_id === me.id ? c.pro : mates.get(c.client_id) ?? null);
  // Neighbor chats: the other person's first name as the neighbors read it; a colleague whose page is closed now: the short
  // public name. In the chats of the company I run a colleague may have written last: their name stands before the words.
  const peerNames = new Map<string, string>(), staffNames = new Map<string, string>();
  // (the pro's own automatic reply is no answer of theirs: the client's words before it are what waits)
  const lastOf = (c: any) => (c.client_id !== me.id && c.messages?.[0]?.auto && c.messages[1]) || c.messages?.[0];
  /** The quote that is newer than every message of the chat. */
  const quoteOf = (c: any) => { const q = lastQuote.get(c.id), last = lastOf(c); return q && (!last || q.created_at > last.created_at) ? q : null; };
  // "Hide amounts" is on: dots for the quotes that this reader or their office has sent (what a pro is asked to pay as a client stays, as on Requests)
  const hides = Boolean(me.pro || me.companies.length) && await moneyHidden(), dots = hides && rows.some((c: any) => c.client_id !== me.id && quoteOf(c));
  const byStaff = (c: any): string | null => { const s = lastOf(c)?.sender_id; return c.company_id && s && c.client_id !== me.id && s !== c.client_id && s !== me.id ? s : null; };
  await Promise.all([...(data ?? []).filter((c: any) => c.peer_id || (c.between_pros && !mateOf(c))).map(async (c: any) => {
    const other = c.client_id === me.id ? c.peer_id ?? c.pro_id : c.client_id;
    peerNames.set(c.id, shownName(read(await sb.rpc(c.peer_id ? 'neighbor_name' : 'public_name', { uid: other })) as string, tr));
  }), ...[...new Set((data ?? []).flatMap((c: any) => byStaff(c) ?? []))].map(async (x) => {
    const n = extra(await sb.rpc('public_name', { uid: x })) as string | null; staffNames.set(x, n && n !== 'NovaFides member' ? n : tr('Office'));
  })]);
  // Just sent from "Describe your job": to whom it went, who may answer later and who did not get it, by name.
  const slugs = (x: unknown) => (sp.sent === 'ask' && typeof x === 'string' ? x.split(',').filter((v) => /^[a-z0-9-]{1,60}$/.test(v)).slice(0, 3) : []);
  const asked = { to: slugs(sp.to), paused: slugs(sp.paused), not: slugs(sp.not) };
  const { data: askedPros } = asked.to.length || asked.not.length ? await sb.from('pros').select('slug, display_name').in('slug', [...asked.to, ...asked.not]) : { data: [] as { slug: string; display_name: string }[] };
  const whom = (x: string[]) => x.flatMap((v) => askedPros?.find((p) => p.slug === v)?.display_name ?? []).join(', ');
  const { show } = await siteState();
  const tech = me.companies.find((c) => c.role === 'technician'); const office = offices[0]; const newest = shelf ? `/messages?shelf=${shelf}` : '/messages';
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <AutoRefresh seconds={0} calm />
      <div className="eyebrow">{tr('Chat')}</div><h1 className="pt">{tr('Messages')}</h1>
      {(hiring || workingPro) && <nav className="chips social-strip" aria-label={tr('People')}>
        {workingPro ? <>
          <Link className="chip" href="/lounge"><SectionIcon name="lounge" />{tr('Pro Lounge')}</Link>
          <Link className="chip" href="/friends?tab=friends"><SectionIcon name="team" />{tr('Friends')}</Link>
          <Link className="chip" href="/friends?tab=helpers"><SectionIcon name="tools" />{tr('Pros I need')}</Link>
        </> : <>
          <Link className="chip" href="/neighbors"><SectionIcon name="team" />{tr('Neighbors')}</Link>
          <Link className="chip" href="/my-pros"><SectionIcon name="heart" />{tr('My pros')}</Link>
          {show.feed && <Link className="chip" href="/feed"><SectionIcon name="feed" />{tr('Work & tips')}</Link>}
          {show.questions && <Link className="chip" href="/questions"><SectionIcon name="ask" />{tr('Questions')}</Link>}
        </>}
      </nav>}
      {sp.sent === 'ask' && <><div className="note">✓ {!whom(asked.to) ? tr('Sent only to the pros you chose. Each answers in their own chat below.')
        : tr(sp.same === '1' ? 'This request is with them already, so nothing was sent twice: {names}.' : asked.to.length === 1 ? 'Sent to {names}, and to nobody else. The answer comes in the chat below.' : 'Sent to {names}, and to nobody else. Each answers in their own chat below.', { names: whom(asked.to) })}
        {whom(asked.paused) && <><br />{tr('Not taking new jobs right now, so the answer may take longer: {names}.', { names: whom(asked.paused) })}</>}
        {asked.not.length > 0 && <><br />{sp.why === 'busy' ? `${tr('Not everyone you chose got it.')} ${tr('You opened too many new chats in the last 24 hours. You can open new ones later. The chats you already have stay open.')}`
          : <>{whom(asked.not) ? tr('Did not get it, because they cannot take requests right now: {names}. You can choose someone else.', { names: whom(asked.not) }) : tr('Not everyone you chose got it: some cannot take requests right now. You can choose someone else.')} <Link href="/search">{tr('Find a pro')} →</Link></>}</>}</div>
        <NextSteps tr={tr} now={1} steps={asked.to.length === 1 ? ['Request sent', 'The pro answers with a price and how long it takes', 'You accept the price and pick a day'] : ['Request sent', 'The pros answer with a price and how long it takes', 'You compare the answers and choose one']} /></>}
      {older && <p className="mu sm" style={{ marginBottom: 10 }}>{tr('Older chats')} · <Link href={newest}>{tr('Newest chats')}</Link></p>}
      {all.length > 0 && <div className="chips shelves" style={{ marginBottom: 12 }}>
        <Link className="chip" aria-current={(!shelf) ? 'true' : undefined} href="/messages">{tr('All')} <b>{all.length}</b></Link>
        {SHELVES.filter(([k]) => count(k) > 0 || k === shelf).map(([k, l]) => <Link key={k} className={`chip${(k === 'new' || k === 'mine') && count(k) > 0 ? ' hot' : ''}`} aria-current={shelf === k ? 'true' : undefined} href={`/messages?shelf=${k}`}>{tr(l)} <b>{count(k)}</b></Link>)}
      </div>}
      {dots && <div className="chips" style={{ marginBottom: 12 }}><MoneyToggle hidden tr={tr} /></div>}
      <div className="list">
        {rows.map((c: any) => {
          const iAmClient = c.client_id === me.id;
          const mate = mateOf(c), role = teamRole(c), myOffice = iAmClient && me.companies.some((x) => x.id === c.company_id);
          const title = mate ? mate.display_name : c.peer_id || c.between_pros ? peerNames.get(c.id) : iAmClient ? (c.pro?.display_name ?? c.pro_name ?? c.company?.name ?? c.company_name ?? tr('Pro')) : `${shownName(c.client?.full_name || c.client_name, tr, role ? 'Team member' : 'Client')}${c.company ? ` · ${c.company.name}` : ''}`;
          const last = lastOf(c); const staffer = byStaff(c);
          const q = quoteOf(c);
          const news = fresh.get(c.id) ?? 0;
          const wq = waiting.get(c.id);
          // a client sees whom they write to: the pro's photo, or the company's logo; colleagues see each other
          const face = mate ? { name: mate.display_name, photo: mate.photo_url, accent: mate.accent } : iAmClient && !c.peer_id ? (c.pro ? { name: c.pro.display_name, photo: c.pro.photo_url, accent: c.pro.accent } : c.company ? { name: c.company.name, photo: c.company.logo_url, accent: c.company.accent } : null) : null;
          return (
            <Link key={c.id} href={`/messages/${c.id}`} className={`card bk${face ? ' chat-row' : ''}`} style={{ textDecoration: 'none', ...(face ? {} : { gridTemplateColumns: 'minmax(0, 1fr) auto' }) }}>
              {face && <span className="chat-ava" aria-hidden><Figure name={face.name || '?'} accent={face.accent ?? '#B57A50'} photo={face.photo ?? null} /></span>}
              <span style={{ minWidth: 0 }}><b style={{ marginRight: 4 }}>{title}</b>{(c.between_pros || role || myOffice) && <> <span className="badge cu">{tr(role === 'technician' ? 'Your technician' : myOffice ? 'Your office' : 'Colleague')}</span></>}{c.quiet && !iAmClient && <> <span className="badge n" title={tr('Wrote while you were not taking jobs')}>🔕 {tr('while paused')}</span></>}{c.peer_id && <> <span className="badge n">{tr('Neighbor')}</span></>}<br /><span className="mu sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q ? <>🧾 {tr('Quote: {total}', { total: hides && !iAmClient ? HIDDEN_AMOUNT : usd(Number(q.total)) })} · <Spoken text={jobWords(q.title, lang)} /></> : last ? <>{last.auto ? `🤖 ${tr('Auto-reply')}: ` : last.sender_id === me.id ? `${tr('You')}: ` : staffer ? `${staffNames.get(staffer)}: ` : ''}{last.body ? <Spoken text={messageText(last.body, tr, lang)} /> : last.photo_url ? `📷 ${tr('Photo')}` : ''}</> : qs ? tr('No messages yet') : ''}</span>
                {wq && <span className="qwait xs">🧾 {tr('Quote {total} waits for your answer', { total: usd(Number(wq.total)) })}</span>}</span>
              <span className="mu xs" style={{ textAlign: 'right', flex: 'none' }}>{news > 0 && <><span className="badge cu">{nForm(news, lang, FORMS.fresh)}</span><br /></>}<time dateTime={c.last_message_at}>{chatWhen(c.last_message_at, lang)}</time></span>
            </Link>
          );
        })}
        {shelf && !data.length && all.length > 0 && <div className="card empty">{tr('Nothing on this shelf.')}</div>}
        {!rows.length && !older && !all.length && (!hiring && office ? <div className="card empty">{office.status === 'verified'
            ? <>{tr('Clients who write to your office appear here. They write from the page of your company.')} <Link href={`/company/${office.slug}`}>{tr('Company page')}</Link></>
            : tr('Clients can write to your office once NovaFides has checked your company. Their chats appear here.')}</div>
          : !hiring && tech ? <div className="card empty"><p style={{ margin: '0 0 10px' }}>{tr('The office answers the clients of your company. Here you see your office, your colleagues and the clients who write to you yourself.')}</p>
              <div className="chips"><Press action={openChat} nav><input type="hidden" name="company" value={tech.slug} /><button className="chip"><SectionIcon name="chat" size={16} /> {tr('Write to the office')}</button></Press><Link className="chip" href="/friends?tab=friends">{tr('Find a colleague')}</Link></div></div>
          : workingPro ? <div className="card empty">{tr('No conversations yet. Clients write to you from your page; a colleague you can write to yourself.')} <Link href="/friends?tab=friends">{tr('Find a colleague')}</Link></div>
          : <StartHere tr={tr} what="Your chats with pros will appear here: their questions, quotes and photos. Find a pro and press “Message” on their page." />)}
        {!data.length && older && !shelf && <div className="card empty">{tr('No older chats.')}</div>}
      </div>
      {(more || older) && <div className="chips" style={{ marginTop: 12 }}>
        {more && lastRow && <Link className="chip" href={`/messages?${shelf ? `shelf=${shelf}&` : ''}before=${encodeURIComponent(lastRow.last_message_at)}&bid=${lastRow.id}`}>{tr('Older chats')} →</Link>}
        {older && <Link className="chip" href={newest}>{tr('Newest chats')}</Link>}
      </div>}
    </div></section>
  );
}
