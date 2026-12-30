/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import SectionIcon from './SectionIcon';
import Press from './Press';
import AskCheck from './AskCheck';
import { getMe } from '@/lib/auth';
import { refusalOf } from '@/lib/refusal';
import { setAccepting } from '@/app/account/work/actions';
import { setOnline } from '@/app/account/actions';
import GoOnline, { OnlineTracker } from './GoOnline';
import { supabaseServer } from '@/lib/supabase/server';
import { inlineSlot, pacificDayPlus, pacificToday, shortDay } from '@/lib/time';
import { getLang } from '@/lib/i18n';
import { FORMS, nForm, nWord, type T } from '@/lib/i18n-core';
import { showStars, STARS_MIN } from '@/lib/levels';
import { tradeLabel, usd, type Trade } from '@/lib/catalog';
import { licenseOf } from '@/lib/license-of';
import { minBars, minOwn } from '@/lib/pro-price';
import { proReady } from '@/lib/pro-today';
import { extra } from '@/lib/read';
import { replyTime } from '@/lib/reply-time';

/* eslint-disable @next/next/no-img-element */
const Di = ({ n, size = 44 }: { n: string; size?: number }) => <img className="di" src={`/icons/desk/${n}.webp`} alt="" width={size} height={Math.round(size * 0.69)} loading="lazy" />;

/**
 * Taking jobs or not, and "Online now": the first row of Today, under its heading. What clients see is said in words.
 * A pro whose page NovaFides did not approve or stopped sees the reason and the way back instead: there is nothing to turn on.
 */
export async function DeskTop({ row, tr, lang, rep }: { row: any; tr: T; lang: 'en' | 'es' | 'ru'; rep?: { rating: number | null; reviews: number; counted?: number; reply: number | null } }) {
  const me = await getMe();
  if (me && row?.status === 'suspended') return await refusalOf('pro', me.id)
    ? <div style={{ marginBottom: 12 }}><AskCheck kind="pro" id={me.id} tr={tr} lang={lang} number={row.license_no} noNumber={Boolean(row.company_id) || row.trade === 'handyman'} /></div>
    : <section className="card formcard refusal" id="check" style={{ marginBottom: 12 }}><h2 className="h4">{tr('Clients do not see your page now')}</h2><p className="mu sm" style={{ margin: 0 }}>{tr('New visits are closed until your page is approved. Write to support@novafides.pro: we say what to correct.')}</p></section>;
  const today = pacificToday();
  const accepting = row?.accepting !== false || (row?.paused_until && row.paused_until <= today);
  // Open, and still nobody can ask for a visit: a smallest job of $1,000 or more and no license that counts (it ran out).
  // "Online now" is not shown to clients then, as in a pause: it is not offered here, and one who is online can leave.
  const bars = minBars({ trade: row?.trade ?? '', minJob: row?.min_job != null ? Number(row.min_job) : null, license: licenseOf(row).license }), barred = accepting && bars;
  const online = row?.online_until && new Date(row.online_until) > new Date();
  // Open, and no working day is set: clients see no open time (the same count as in the line of Today about it).
  const noDays = accepting && !barred && me != null && (await proReady(me.id)).days === 0;
  // A trade that is not in the site's list has the pro's own name. (An addition: without an answer the line is left out.)
  const trade: string = row?.trade !== 'other' ? tradeLabel({ trade: row?.trade as Trade }) : me ? extra<{ custom_trade: string | null } | null>(await (await supabaseServer()).from('pros').select('custom_trade').eq('id', me.id).maybeSingle())?.custom_trade ?? '' : '';
  // What a pause does, said plainly: no new requests (a quote already sent can still be accepted), booked visits and the
  // pro's clients go on, new clients' first messages come without a notification.
  const PAUSE = 'New clients see “not taking new jobs” and can only write (no notification to you). Booked visits, your clients’ chats and quotes you sent go on.';
  return (
      <div className={`card desk-top ${accepting && !barred && !noDays ? 'on' : 'off'}`}>
        <div className="desk-acc"><Di n="accepting" size={48} />
          <span className="desk-acc-t"><b className="desk-state">{barred || noDays ? `⚠ ${tr('Clients cannot book you now')}` : accepting ? `● ${tr('I take new jobs')}` : `⏸ ${tr('I do not take new jobs')}`}</b>
          <span className="mu xs">{
            // A new profile is shown right away with a "New · not checked yet" label until the NovaFides check.
            barred ? <>{tr(minOwn(licenseOf(row)), { sum: usd(Number(row.min_job)) })} <Link href="/account/work#terms">{tr('Change the smallest job')} →</Link></>
            : noDays ? <>{tr('Clients can write to you, but cannot pick a time until you set your working days.')} <Link href="/account/work#hours">{tr('Set your days and hours')} →</Link></>
            : accepting ? tr(row?.status === 'pending' ? 'Clients can book you and write to you. Your page shows “New · not checked yet” until our check.' : 'Clients can book you and write to you.')
            : `${row?.paused_until ? tr('Back on {date}.', { date: shortDay(row.paused_until, lang).replace(/\.$/, '') }) : tr('Until you turn it back on.')} ${tr(PAUSE)}`}</span>
          {/* the trade clients find the pro by; only the team changes it, and the link leads to the words about that */}
          {trade && <span className="mu xs">{tr('Your trade')}: <Link href="/account/profile#trade">{tr(trade)}</Link></span>}
          {/* what clients see about the pro, in one line, with how it is counted one tap away */}
          {rep && (rep.reviews > 0 || rep.reply != null) && <span className="desk-rep xs">
            {/* the stars exactly as clients see them: only once enough reviews count */}
            {showStars({ rating: rep.rating, reviewCount: rep.reviews, counted: rep.counted }) ? <>★ <b>{rep.rating!.toFixed(1)}</b> · {nForm(rep.reviews, lang, FORMS.reviewsN)}</>
              : rep.reviews ? `${nForm(rep.reviews, lang, FORMS.reviewsN)} · ${tr('clients see stars once {n} reviews count', { n: STARS_MIN })}` : tr('No reviews yet')}
            {' · '}{rep.reply != null ? tr('you usually reply in {t} (last 90 days)', { t: replyTime(rep.reply, tr, lang) }) : tr('your reply time shows after 3 chats with new clients')}
            {' · '}<Link href="/account/reviews#how">{tr('how it is counted')}</Link></span>}
          </span>
        </div>
        <div className="desk-row">
          {/* a pause picks its end right here: one tap on how long (the day the pro takes jobs again), or none */}
          {accepting
            ? <details className="pause-pick">
                <summary className="btn ghost sm">⏸ {tr('Stop taking jobs')}</summary>
                <Press action={setAccepting} className="pause-form"><input type="hidden" name="take" value="0" />
                  <span className="sm pause-q">{tr('How long?')}{online && <span className="mu xs"> · {tr('With a pause you also go offline.')}</span>}</span>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(1)}>{tr('until tomorrow')}</button>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(3)}>{tr('for 3 days')}</button>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(7)}>{tr('for a week')}</button>
                  <button className="btn ghost sm" name="until" value={pacificDayPlus(14)}>{tr('for 2 weeks')}</button>
                  <button className="btn ghost sm" name="until" value="">{tr('until I turn it back on')}</button>
                </Press>
              </details>
            : <Press action={setAccepting}><input type="hidden" name="take" value="1" /><button className="btn sm">▶ {tr('Take jobs')}</button></Press>}
          {/* "Online now": where and until when, then a plain button to go offline */}
          {online
            ? <div className="online-now"><span className="online-st">{!bars && <><i className="dot-live" aria-hidden /> </>}<b>{row?.online_area ? tr('Online in {city}', { city: row.online_area }) : tr('Online')}</b>
                <span className="mu xs">{tr('until {time}', { time: inlineSlot(row.online_until, tr, lang) })}{row?.online_radius_mi ? ` · ${nForm(row.online_radius_mi, lang, FORMS.miles)}` : ''}{row?.online_live ? ' · 🚐' : ''}</span></span>
                {/* who sees the place: clients an approximate area (GoOnline rounds it), the office the miles to its visits */}
                <span className="mu xs" style={{ display: 'block', flexBasis: '100%' }}>{tr(bars ? (row?.company_id ? 'Clients do not see that you are online. Your office sees about how far you are from your visits.' : 'Clients do not see that you are online.') : row?.company_id ? 'Clients see only your area, never your exact position. Your office sees about how far you are from your visits.' : 'Clients see only your area, never your exact position.')}</span>
                <Press action={setOnline}><input type="hidden" name="hours" value={0} /><button className="btn ghost sm">{tr('Go offline')}</button></Press></div>
            : !bars && <GoOnline city={row?.online_area ?? row?.area ?? ''} radius={Number(row?.service_radius_mi ?? 10)} paused={!accepting} />}
          {online && row?.online_live && <OnlineTracker />}
        </div>
      </div>

  );
}

/** The last 30 days in numbers, low on the page (a now-card it is not). Booked: visits that were confirmed; a request nobody
 *  confirmed is not a booked job. */
export async function DeskStats({ tr }: { tr: T }) {
  const [me, lang] = await Promise.all([getMe(), getLang()]); if (!me) return null;
  const sb = await supabaseServer();
  const [{ data: st }, { count: booked }] = await Promise.all([sb.rpc('pro_stats'),
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).in('status', ['confirmed', 'on_the_way', 'in_progress', 'done']).gt('created_at', new Date(Date.now() - 30 * 864e5).toISOString())]);
  const x = (st ?? null) as { views: number; chats: number; done: number } | null;
  if (!x) return null;
  return <p className="card desk-stats sm"><span className="mu">{tr('Last 30 days')}:</span> {([[x.views, FORMS.pageViews], [x.chats, FORMS.newChats], [booked, FORMS.jobsBooked], [x.done, FORMS.jobsDone]] as const)
    .map(([n, form], i) => n != null && <span key={i}><b>{n}</b> {nWord(n, lang, form)}</span>)}</p>; // (a number that did not come is not a 0)
}

/**
 * The rest of a pro's Today, under "Do now": `after` (the notifications and the cards of the page), then one row of links to
 * what the bottom bar does not have (reviews, clients, pro friends, the page as clients see it,
 * settings). Clients who wait, call-back requests too, are lines of "Waiting for you"; all chats are on the Messages tab.
 */
export default async function ProDesk({ me, row, tr, after }: { me: { id: string; pro: { slug: string } }; row: any; tr: T; after?: React.ReactNode }) {
  const sb = await supabaseServer();
  // New from friends: chats of two pros with a notification not opened yet, friend requests and accepted ones.
  const [{ data: un }, { data: addedMe }] = await Promise.all([
    sb.from('notifications').select('link').eq('user_id', me.id).is('read_at', null).like('link', '/messages/%').limit(200),
    sb.from('notifications').select('id').eq('user_id', me.id).is('read_at', null).like('link', '/friends?tab=friends%').limit(20)]);
  const ids = [...new Set((un ?? []).map((n: any) => String(n.link).slice(10)).filter((x) => /^[0-9a-f-]{36}$/.test(x)))];
  const { data: chats } = ids.length ? await sb.from('conversations').select('id, between_pros').in('id', ids) : { data: [] as any[] };
  const friendNews = (chats ?? []).filter((c: any) => c.between_pros).length + (addedMe ?? []).length;
  const lic: string = row?.license_status ?? 'none';
  return (
    <div className="desk">
      {after}

      {/* everything else is one tap away */}
      <nav className="desk-links mu sm" aria-label={tr('More')}>
        <Link className="di-link" href="/account/reviews"><SectionIcon name="star" />{tr('My reviews')}</Link>
        <Link className="di-link" href="/account/invoices"><SectionIcon name="invoice" />{tr('My invoices')}</Link>
        <Link className="di-link" href="/account/clients"><SectionIcon name="team" />{tr('My clients')}</Link>
        <Link className="di-link" href="/lounge"><SectionIcon name="lounge" />{tr('Pro Lounge')}</Link>
        {friendNews > 0 && <Link className="di-link" href="/friends?tab=friends"><SectionIcon name="team" />{tr('New from your pro friends')}<span className="friend-news"><i className="dot-live" aria-hidden /> {friendNews}</span></Link>}
        <Link className="di-link" href="/account/profile"><SectionIcon name="me" />{tr('Profile')}</Link>
        <Link className="di-link" href={`/pro/${me.pro.slug}`}><SectionIcon name="show" />{tr('My page as clients see it')}</Link>
        <Link className="di-link" href="/account/settings"><SectionIcon name="settings" />{tr('Settings')}</Link>
        {/* a checked number changes only with a new check: the link leads to what the profile page says about it */}
        {!row?.company_id && row?.trade !== 'handyman' && <span>{tr('CSLB license')}: <b>{tr(lic === 'verified' ? 'checked' : lic === 'pending' ? 'being checked' : lic === 'expired' ? 'expired' : 'none')}</b> · <Link href="/account/profile#license">{tr(lic === 'verified' ? 'Details' : lic === 'expired' ? 'Renew' : lic === 'pending' ? 'Correct the number' : 'Add')}</Link></span>}
      </nav>
    </div>
  );
}
