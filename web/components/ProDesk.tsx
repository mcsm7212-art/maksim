/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import ActionForm from './ActionForm';
import { setAccepting } from '@/app/account/work/actions';
import { setOnline } from '@/app/account/actions';
import GoOnline, { OnlineTracker } from './GoOnline';
import { supabaseServer } from '@/lib/supabase/server';
import { inlineSlot, pacificDayPlus, pacificToday, shortDay } from '@/lib/time';
import { FORMS, nForm, type T } from '@/lib/i18n-core';
import { showStars, STARS_MIN } from '@/lib/levels';

/* eslint-disable @next/next/no-img-element */
const Di = ({ n, size = 44 }: { n: string; size?: number }) => <img className="di" src={`/icons/desk/${n}.webp`} alt="" width={size} height={Math.round(size * 0.69)} loading="lazy" />;
const CALLBACK = '📞 Call-back request';

/**
 * Taking jobs or not, and "Online now": the first row of Today, under its heading. What clients see is said in words.
 */
export function DeskTop({ row, tr, lang, rep }: { row: any; tr: T; lang: 'en' | 'es' | 'ru'; rep?: { rating: number | null; reviews: number; counted?: number; reply: number | null } }) {
  const today = pacificToday();
  const accepting = row?.accepting !== false || (row?.paused_until && row.paused_until <= today);
  const online = row?.online_until && new Date(row.online_until) > new Date();
  // What a pause does, said plainly: no new requests (a quote already sent can still be accepted), booked visits and the
  // pro's clients go on, new clients' first messages come without a notification.
  const PAUSE = 'New clients see “not taking new jobs” and can only write (no notification to you). Booked visits, your clients’ chats and quotes you sent go on.';
  return (
      <div className={`card desk-top ${accepting ? 'on' : 'off'}`}>
        <div className="desk-acc"><Di n="accepting" size={48} />
          <span className="desk-acc-t"><b className="desk-state">{accepting ? `● ${tr('I take new jobs')}` : `⏸ ${tr('I do not take new jobs')}`}</b>
          <span className="mu xs">{row?.status === 'suspended'
            // A profile that was not approved is hidden whether or not the pro takes jobs: say that instead of what clients would see.
            // A new profile is shown right away with a "New · not checked yet" label until the NovaFides check.
            ? tr('Your page is hidden from clients: it was not approved. Our message about it is in Notifications.')
            : accepting ? tr(row?.status === 'pending' ? 'Clients can book you and write to you. Your page shows “New · not checked yet” until our check.' : 'Clients can book you and write to you.')
            : `${row?.paused_until ? tr('Back on {date}.', { date: shortDay(row.paused_until, lang) }) : tr('Until you turn it back on.')} ${tr(PAUSE)}`}</span>
          {/* what clients see about the pro, in one line, with how it is counted one tap away */}
          {rep && (rep.reviews > 0 || rep.reply != null) && <span className="desk-rep xs">
            {/* the stars exactly as clients see them: only once enough reviews count */}
            {showStars({ rating: rep.rating, reviewCount: rep.reviews, counted: rep.counted }) ? <>★ <b>{rep.rating!.toFixed(1)}</b> · {nForm(rep.reviews, lang, FORMS.reviewsN)}</>
              : rep.reviews ? `${nForm(rep.reviews, lang, FORMS.reviewsN)} · ${tr('clients see stars once {n} reviews count', { n: STARS_MIN })}` : tr('No reviews yet')}
            {' · '}{rep.reply != null ? tr('you usually reply in {t} (last 90 days)', { t: rep.reply < 60 ? tr('{n} min', { n: rep.reply }) : tr('{n} h', { n: Math.round(rep.reply / 60) }) }) : tr('your reply time shows after 3 chats with new clients')}
            {' · '}<Link href="/account/reviews#how">{tr('how it is counted')}</Link></span>}
          </span>
        </div>
        <div className="desk-row">
          {/* a pause picks its end right here: one tap on how long (the day the pro takes jobs again), or none */}
          {accepting
            ? <details className="pause-pick">
                <summary className="btn ghost sm">⏸ {tr('Stop taking jobs')}</summary>
                <ActionForm action={setAccepting} className="pause-form"><input type="hidden" name="take" value="0" />
                  <span className="sm pause-q">{tr('How long?')}</span>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(1)}>{tr('until tomorrow')}</button>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(3)}>{tr('for 3 days')}</button>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(7)}>{tr('for a week')}</button>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(14)}>{tr('for 2 weeks')}</button>
                  <button className="btn ghost sm" name="until" value="">{tr('until I turn it back on')}</button>
                </ActionForm>
              </details>
            : <ActionForm action={setAccepting}><input type="hidden" name="take" value="1" /><button className="btn sm">▶ {tr('Take jobs')}</button></ActionForm>}
          {/* "Online now": where and until when, then a plain button to go offline */}
          {online
            ? <div className="online-now"><span className="online-st"><i className="dot-live" aria-hidden /> <b>{row?.online_area ? tr('Online in {city}', { city: row.online_area }) : tr('Online')}</b>
                <span className="mu xs"> · {tr('until {time}', { time: inlineSlot(row.online_until, tr, lang) })}{row?.online_radius_mi ? ` · ${row.online_radius_mi} mi` : ''}{row?.online_live ? ' · 🚐' : ''}</span></span>
                {/* who sees the place: clients an approximate area (GoOnline rounds it), the office the miles to its visits */}
                <span className="mu xs" style={{ display: 'block', flexBasis: '100%' }}>{tr(row?.company_id ? 'Clients see only your area, never your exact position. Your office sees about how far you are from your visits.' : 'Clients see only your area, never your exact position.')}</span>
                <ActionForm action={setOnline}><input type="hidden" name="hours" value={0} /><button className="btn ghost sm">{tr('Go offline')}</button></ActionForm></div>
            : <GoOnline city={row?.online_area ?? row?.area ?? ''} radius={Number(row?.service_radius_mi ?? 10)} />}
          {online && row?.online_live && <OnlineTracker />}
        </div>
      </div>

  );
}

/** The last 30 days in numbers, low on the page (a now-card it is not). */
export async function DeskStats({ tr }: { tr: T }) {
  const { data: st } = await (await supabaseServer()).rpc('pro_stats');
  const stats = (st ?? null) as { views: number; chats: number; jobs: number; done: number } | null;
  if (!stats) return null;
  return <div className="desk-row desk-stats sm card" title={tr('Last 30 days')}><span className="mu">{tr('Last 30 days')}:</span><span><b>{stats.views}</b> {tr('page views')}</span><span><b>{stats.chats}</b> {tr('new chats')}</span><span><b>{stats.jobs}</b> {tr('jobs booked')}</span><span><b>{stats.done}</b> {tr('jobs done')}</span></div>;
}

/**
 * The rest of a pro's Today, under "Do now": call-back requests (a card once there is one), then `after` (the
 * notifications), then one row of links to what the bottom bar does not have (reviews, clients, pro friends, how clients
 * reach the pro, the page as clients see it, settings). Clients waiting for a reply are lines of "Do now"; all chats are
 * on the Messages tab.
 */
export default async function ProDesk({ me, row, tr, after }: { me: { id: string; pro: { slug: string } }; row: any; tr: T; after?: React.ReactNode }) {
  const sb = await supabaseServer();
  const { data: convs } = await sb.from('conversations').select('id, client_id, client:profiles!conversations_client_id_fkey(full_name)')
    .eq('pro_id', me.id).is('peer_id', null).order('last_message_at', { ascending: false, nullsFirst: false }).limit(30);
  // Unread chats: notifications about a chat that were not opened yet.
  const { data: un } = await sb.from('notifications').select('link').eq('user_id', me.id).is('read_at', null).like('link', '/messages/%').limit(200);
  const unread = new Set((un ?? []).map((n: any) => String(n.link).slice(10)));
  // Chats started by another pro are friend chats: they are not client chats (nor call-backs).
  const starters = [...new Set((convs ?? []).map((c: any) => c.client_id as string))];
  const { data: proStarters } = starters.length ? await sb.from('pros').select('id').in('id', starters) : { data: [] as { id: string }[] };
  const isPro = new Set((proStarters ?? []).map((x) => x.id));
  const clientIds = new Set((convs ?? []).filter((c: any) => !isPro.has(c.client_id)).map((c: any) => c.id as string));
  // New from friends: unread chats that are not client chats, and "added you as a colleague".
  const { data: addedMe } = await sb.from('notifications').select('id').eq('user_id', me.id).is('read_at', null).like('body', '%added you as a colleague.').limit(20);
  const friendNews = [...unread].filter((k) => !clientIds.has(k)).length + (addedMe ?? []).length;
  // The latest call-back requests from clients (the form sends them as a chat message).
  const { data: cb } = clientIds.size ? await sb.from('messages').select('conversation_id, body, sender_id, created_at').in('conversation_id', [...clientIds])
    .neq('sender_id', me.id).like('body', `${CALLBACK}%`).order('created_at', { ascending: false }).limit(4) : { data: [] as any[] };
  const calls = cb ?? [];
  const newCalls = calls.some((m: any) => unread.has(m.conversation_id));
  const field = (body: string, k: string) => body.split('\n').find((l) => l.startsWith(k + ':'))?.slice(k.length + 1).trim() ?? '';
  const nameOf = (c: any) => c?.client?.full_name || tr('Client');
  const lic: string = row?.license_status ?? 'none';
  return (
    <div className="desk">
      {calls.length > 0 && <div className="desk-grid one">
        {/* call-back requests (the card shows once there is one) */}
        <div className={`card desk-card${newCalls ? ' pulse-green' : ''}`}>
          <Link className="card-link" href="/messages" aria-label={tr('Call-back requests')} />
          <div className="desk-h"><b><Di n="callback" />{tr('Call-back requests')}{newCalls && <span className="badge ok" style={{ marginLeft: 8 }}>{tr('New')}</span>}</b></div>
          {calls.map((m: any) => { const c = (convs ?? []).find((x: any) => x.id === m.conversation_id); const fresh = unread.has(m.conversation_id); const ph = field(m.body, 'Phone'); return (
            <div key={m.conversation_id + m.created_at} className={`desk-msg${fresh ? ' new' : ''}`}>
              <span><b>{nameOf(c)}</b> · <a href={`tel:${ph.replace(/[^\d+]/g, '')}`}>{ph}</a><br /><span className="mu xs">{field(m.body, 'When')}{field(m.body, 'Problem') ? ` · ${field(m.body, 'Problem').slice(0, 60)}` : ''}</span></span>
              <Link className="xs" href={`/messages/${m.conversation_id}`}>{tr('Chat')} →</Link>
            </div>); })}
        </div>
      </div>}

      {after}

      {/* everything else is one tap away */}
      <nav className="desk-links mu sm" aria-label={tr('More')}>
        <Link className="di-link" href="/account/reviews"><Di n="reviews" size={40} />{tr('My reviews')}</Link>
        <Link className="di-link" href="/account/invoices"><Di n="orders" size={40} />{tr('My invoices')}</Link>
        <Link className="di-link" href="/account/clients"><Di n="friends" size={40} />{tr('My clients')}</Link>
        <Link className="di-link" href="/friends"><Di n="friends" size={40} />{tr('My pro friends')}{friendNews > 0 && <span className="friend-news" title={tr('New from your pro friends')}><i className="dot-live" aria-hidden /> {friendNews}</span>}</Link>
        <Link className="di-link" href="/account/contact"><Di n="profile" size={40} />{tr('How clients reach you')}</Link>
        <Link className="di-link" href={`/pro/${me.pro.slug}`}><Di n="profile" size={40} />{tr('My page as clients see it')}</Link>
        <Link className="di-link" href="/account/work"><Di n="settings" size={40} />{tr('Settings')}</Link>
        {!row?.company_id && row?.trade !== 'handyman' && <span>{tr('CSLB license')}: <b>{tr(lic === 'verified' ? 'checked' : lic === 'pending' ? 'being checked' : lic === 'expired' ? 'expired' : 'none')}</b> · <Link href="/account/profile#license">{tr(lic === 'expired' ? 'Renew' : 'Change')}</Link></span>}
      </nav>
    </div>
  );
}
