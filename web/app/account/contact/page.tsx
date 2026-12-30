import SectionIcon from '@/components/SectionIcon';
import { navKind } from '@/lib/mode';
import { saveChatMode } from '@/app/friends/actions';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Press from '@/components/Press';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { usd } from '@/lib/catalog';
import { licenseOf } from '@/lib/license-of';
import { minBars } from '@/lib/pro-price';
import { counted, read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { clockText, pacificToday, shortDay } from '@/lib/time';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { setEmailNotify } from '../actions';
import { setNotes, setQuiet, unblock } from './actions';
import { emailSays } from './words';

export const generateMetadata = titled('Who can contact me', { robots: { index: false } });
export const dynamic = 'force-dynamic';

/** The kinds a person can switch off (database: note_kind, 0100), in the order of the page. What is about a job, a chat, money
 *  or the account itself always comes. */
const KINDS: { k: string; who?: 'pro' | 'client'; t: string; s: string; /** what it means for a pro, when that differs */ pro?: string }[] = [
  { k: 'answers', t: 'Answers to my questions', s: 'A pro answered the question you asked.', pro: 'A colleague answered your question, or your answer was picked as the best.' },
  { k: 'neighbors', t: 'Neighbors', s: 'A neighbor recommends a pro to you, or neighbors ask whom you recommend (once a day at most).', pro: 'A neighbor recommends you on your page.' },
  { k: 'comments', t: 'Comments and replies', s: 'A pro answered under their post where you left a comment.', pro: 'Under your posts, here and in the Pro Lounge. Several in a row come as one.' },
  { k: 'waiting', who: 'pro', t: 'Questions in my trade', s: 'At most once a day: how many questions wait for an answer. Nothing comes when there is nothing new.' },
  { k: 'friends', who: 'pro', t: 'Friend requests', s: 'A colleague asks to be friends, says yes or recommends you.' },
  { k: 'posts', t: 'New posts of my pros', s: 'A pro you saved shared their work.', pro: 'A pro you saved or a pro friend shared their work.' },
  { k: 'newpros', who: 'client', t: 'New pros I am waiting for', s: 'A pro of the trade and city you asked for joined the site.' },
  { k: 'home', who: 'client', t: 'Home reminders', s: 'What you asked to be reminded of in My home.' },
];

/** One place for "who can reach me and how": emails and quiet hours, blocked people, and for pros the links to calls, terms and colleague chat. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Contact() {
  const tr = await getT(); const lang = await getLang();
  const H = (h: number) => clockText(h, 0, lang); // 24-hour in Russian
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Who can contact me')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/account/contact');
  const kind = await navKind(me), hiring = kind === 'client', workingPro = kind === 'pro';
  const sb = await supabaseServer();
  const [p, blocks, pro, given, hood, days] = await Promise.all([
    sb.from('profiles').select('email_notify, quiet_from, quiet_to, notes_off').eq('id', me.id).maybeSingle().then((r) => read<any>(r)),
    // named as I know them: a pro I met only as a neighbor stays "Ken T." (0111)
    sb.rpc('blocked_people').then((r) => read<{ id: string; name: string | null; since: string }[] | null>(r)),
    workingPro ? sb.from('pros').select('accepting, paused_until, public_phone, call_from, colleague_chat, auto_reply, min_job, trade, license_no, license_status, company:companies(license_no, status)').eq('id', me.id).maybeSingle().then((r) => read<any>(r)) : null,
    // the number that only the pro's own clients see
    workingPro ? sb.from('pro_client_phone').select('phone').eq('pro_id', me.id).maybeSingle().then((r) => read<any>(r)) : null,
    hiring ? sb.from('neighbor_settings').select('open').eq('user_id', me.id).maybeSingle().then((r) => read<any>(r)) : null,
    // with no working day clients see no open time
    workingPro ? sb.from('availability_rules').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).then(counted) : 0,
  ]);
  const emailOn = p?.email_notify ?? true; const quiet = p?.quiet_from != null && p?.quiet_to != null;
  const office = kind !== 'company' ? [] : me.companies.filter((c) => c.role !== 'technician');
  // open for new jobs, and still nobody can ask for a visit (as on Today)
  const barred = Boolean(pro) && minBars({ trade: pro!.trade ?? '', minJob: pro!.min_job, license: licenseOf(pro).license });
  const Row = ({ icon, title, value, href, go = tr('Change') }: { icon: 'phone' | 'orders' | 'tools' | 'team'; title: string; value: string; href: string; go?: string }) => (
    <Link className="card bk" href={href} style={{ textDecoration: 'none', color: 'var(--ink)' }}><span><b><SectionIcon name={icon} size={16} /> {title}</b><br /><span className="mu sm">{value}</span></span><span className="btn ghost sm">{go}</span></Link>);
  return (
    <section className="sec pad"><div className="in contact-settings" style={{ maxWidth: 720 }}>
      <div className="eyebrow"><Link href="/account/settings">{tr('Settings')}</Link></div>
      <h1 className="pt">{tr('Who can contact me')}</h1>
      {office.map((c) => <p key={c.id} className="mu">{tr('Clients and technicians write to the office of {company}. The owner and the managers read these chats and answer them in Messages.', { company: c.name })}</p>)}
      {(workingPro || hiring) && <p className="mu">{tr(workingPro ? 'Clients write to you from your page and about the visits they asked you for. Who else can write to you, you choose here.'
        : hood?.open ? 'Pros and companies you contacted yourself can write to you. Neighbors in your circle can too, because you turned Neighbors on.' : 'Only pros and companies you contacted yourself can write to you.')}</p>}
      {/* the same rule for everybody who hires (database: shares_booking) */}
      {hiring && !me.pro && <p className="mu">{tr('Other people on the site do not see your email. A pro or a company sees your full name and phone only after they confirm your visit, or if you write them yourself.')}</p>}

      <div className="list" style={{ marginBottom: 18 }}>
        {workingPro && me.pro && <>
        {/* a page that was not approved is closed; a pause with an end date is over on that day (the database counts it so too) */}
        {me.pro.status === 'suspended' ? <Row icon="orders" title={tr('New jobs')} value={tr('Clients do not see your page now')} href="/account#check" go={tr('Why, and what to do')} />
        : <Row icon="orders" title={tr('New jobs')} value={pro?.accepting === false && !(pro?.paused_until && pro.paused_until <= pacificToday())
          ? `${tr('Paused: clients can write, but cannot book')}${pro?.paused_until ? ` · ${tr('back on {date}', { date: shortDay(pro.paused_until, lang) })}` : ''}`
          : barred ? tr(licenseOf(pro).license ? 'Clients cannot book you now: your smallest job is {sum}, and a handyman takes only jobs under $1,000' : 'Clients cannot book you now: your smallest job is {sum} and needs a license', { sum: usd(Number(pro.min_job)) }) : tr(days ? 'Open: clients can book and write' : 'Clients can write, but cannot pick a time until you set your working days')} href={barred ? '/account/work#terms' : days ? '/account/work#jobs' : '/account/work#hours'} />}
        <Row icon="phone" title={tr('Phone and calls')} value={tr(pro?.public_phone ? 'Everyone sees the Call button' : given?.phone && pro?.call_from === 'clients' ? 'Only my clients see my number' : 'No phone: clients write or ask for a call back')} href="/account/work#calls" go={pro?.public_phone || given?.phone ? undefined : tr('Add a number')} />
        <Row icon="tools" title={tr('My terms for clients')} value={[pro?.auto_reply ? tr('Auto-reply is on') : tr('No auto-reply'), pro?.min_job ? tr('Takes jobs from {sum}', { sum: usd(Number(pro.min_job)) }) : tr('No smallest job')].join(' · ')} href="/account/work#terms" />
        </>}
        {hiring && <Row icon="team" title={tr('Neighbors')} value={tr(hood?.open ? 'On: neighbors in your circle can write to you' : 'Off: neighbors cannot write to you')} href={hood?.open ? '/neighbors?set=1#set' : '/neighbors'} />}
      </div>

      {workingPro && pro && (
      <ActionForm action={saveChatMode} className="card formcard" at="/account/contact#messages" okText keep>
        <h2 className="h3" id="messages"><SectionIcon name="chat" size={18} /> {tr('Messages from other pros')}</h2>
        {([['all', 'Any verified pro can message me'], ['contacts', 'Only my friends and pros I asked to be friends'], ['off', 'Nobody: messages from other pros are off']] as const).map(([v, l]) => (
          <label key={v} className="sm" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="mode" value={v} defaultChecked={(pro.colleague_chat ?? 'all') === v} /> {tr(l)}</label>))}
        <span className="mu xs">{tr('Clients can always message you. Turning this off also stops replies in old chats with other pros.')}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>)}
      <h2 className="h3" id="email"><SectionIcon name="mail" size={18} /> {tr('Email notifications')}</h2>
      <div style={{ marginBottom: 10 }}><Press action={setEmailNotify} className="card bk">
        <span><b>{emailOn ? tr('on') : tr('off')}</b><br /><span className="mu sm">{tr(emailSays(emailOn))}</span></span>
        <input type="hidden" name="on" value={emailOn ? '0' : '1'} /><button className={`btn sm${emailOn ? ' ghost' : ''}`}>{tr(emailOn ? 'Turn off' : 'Turn on')}</button>
      </Press></div>
      {/* kept after saving: the two boxes show the hours that were saved, as the title does */}
      <ActionForm action={setQuiet} className="card formcard" style={{ marginBottom: 18 }} keep okText>
        <b><SectionIcon name="moon" size={17} /> {tr('Quiet hours')}{quiet ? `: ${H(p!.quiet_from!)} – ${H(p!.quiet_to!)}` : `: ${tr('off')}`}</b>
        <span className="mu sm">{tr('No emails between these hours (Bay Area time). What comes in meanwhile arrives in one email when they end, and waits for you on the site.')}</span>
        <div className="chips" style={{ alignItems: 'center' }}>
          <select className="inp" name="from" defaultValue={quiet ? String(p!.quiet_from) : '21'} aria-label={tr('From')} style={{ width: 'auto' }}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{H(h)}</option>)}</select>
          <span className="mu">–</span>
          <select className="inp" name="to" defaultValue={quiet ? String(p!.quiet_to) : '7'} aria-label={tr('To')} style={{ width: 'auto' }}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{H(h)}</option>)}</select>
          <button className="btn sm">{tr('Save')}</button>
          {quiet && <button className="btn ghost sm" name="off" value="1">{tr('Turn off')}</button>}
        </div>
      </ActionForm>

      <h2 className="h3" id="notes"><SectionIcon name="bell" size={18} /> {tr('Notifications on the site')}</h2>
      <ActionForm action={setNotes} className="card formcard" style={{ marginBottom: 18 }} keep okText>
        <span className="mu sm">{tr('Leave a tick at what you want to hear about. News about your jobs, chats, bills and your account always comes.')}</span>
        {KINDS.filter((x) => !x.who || (x.who === 'pro' ? workingPro : hiring)).map((x) => { const on = !((p?.notes_off as string[] | null) ?? []).includes(x.k); return <label key={x.k} className="check">
          <input type="hidden" name="kind" value={x.k} />{on && <input type="hidden" name="was" value={x.k} />}<input type="checkbox" name="on" value={x.k} defaultChecked={on} />
          <span><b>{tr(x.t)}</b><br /><span className="mu sm">{tr(workingPro && x.pro ? x.pro : x.s)}</span></span></label>; })}
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      <h2 className="h3" id="blocked"><SectionIcon name="block" size={18} /> {tr('Blocked people')} <span className="mu sm">({(blocks ?? []).length})</span></h2>
      <div className="list">
        {(blocks ?? []).map((b) => ({ ...b, name: shownName(b.name, tr) })).map((b) => (
          <Press key={b.id} action={unblock} className="card bk"><input type="hidden" name="id" value={b.id} />
            <span><b>{b.name}</b><br /><span className="mu xs">{tr('Cannot write to you, comment on your posts, answer your questions, ask to be friends or send you new requests.')}</span></span><button className="btn ghost sm" aria-label={`${tr('Unblock')}: ${b.name}`}>{tr('Unblock')}</button></Press>))}
        {!(blocks ?? []).length && <div className="card empty">{tr('Nobody is blocked. You can block a person in any chat, on their page, or when you report what they wrote.')}</div>}
      </div>
    </div></section>
  );
}
