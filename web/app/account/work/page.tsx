import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import SectionIcon from '@/components/SectionIcon';
import { setUrgent } from '../actions';
import { usd } from '@/lib/catalog';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Press from '@/components/Press';
import { addSnippet, deleteSnippet, saveContact, saveExtLinks, saveSchedule, saveTerms, setAccepting } from './actions';
import CallSettings from '@/components/CallSettings';
import WeekHours from '@/components/WeekHours';
import { callHoursText } from '@/lib/calls';
import { getMe } from '@/lib/auth';
import { EXT_SITES } from '@/lib/ext-sites';
import { getLang, getT, titled } from '@/lib/i18n';
import { licenseOf } from '@/lib/license-of';
import { minBars, minSet } from '@/lib/pro-price';
import { read } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificDayPlus, pacificToday, shortDay } from '@/lib/time';
import { weekFromRows } from '@/lib/week-hours';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Work & chat settings');
export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Work() {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/work" />;
  const me = await getMe(); if (!me) redirect('/login?next=/account/work');
  if (!me.pro) redirect('/join/pro');
  const tr = await getT(); const lang = await getLang(); const sb = await supabaseServer();
  const got = await Promise.all([
    sb.from('pros').select('status, urgent_ok, urgent_fee, accepting, paused_until, online_until, slug, public_phone, call_from, call_days, call_pause, hide_paused, auto_reply, min_job, trip_fee, ext_links, ext_checked_at, trade, license_no, license_status, company:companies(license_no, status)').eq('id', me.id).single(),
    sb.from('availability_rules').select('weekday, start_time, end_time').eq('pro_id', me.id),
    sb.from('pro_client_phone').select('phone').eq('pro_id', me.id).maybeSingle(),
    sb.from('pro_snippets').select('id, body').order('id'),
  ]);
  got.forEach((r) => { read<unknown>(r); }); // a database that does not answer never looks like empty settings (saving them would write the empty ones)
  const [{ data: pRow }, { data: rules }, { data: priv }, { data: snips }] = got;
  const p: any = pRow ?? {};
  const workDays = weekFromRows(rules);
  const today = pacificToday();
  const accepting = p.accepting || (p.paused_until && p.paused_until <= today);
  const online = p.online_until && new Date(p.online_until) > new Date();
  // a smallest job of $1,000 or more, saved while there was a license
  const barred = minBars({ trade: p.trade ?? '', minJob: p.min_job, license: licenseOf(p).license });
  return (
    <section className="sec pad"><div className="in work-settings" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account/settings">{tr('Settings')}</Link></div>
      <h1 className="pt">{tr('Work & chat settings')}</h1>

      <h2 className="h3" id="calls" style={{ scrollMarginTop: 90 }}><SectionIcon name="phone" size={18} /> {tr('Phone and calls')}</h2>
      <ActionForm action={saveContact} className="card formcard" style={{ marginBottom: 18 }} okText keep>
        <p className="mu sm" style={{ margin: 0 }}>{tr('Optional. If you add a number, clients see a “Call” button on your page. Without it, clients write to you or ask for a call back.')}</p>
        <CallSettings phone={p.public_phone ?? priv?.phone ?? ''} from={p.call_from === 'clients' ? 'clients' : 'all'} days={p.call_days ?? null} pause={p.call_pause !== false} hide={Boolean(p.hide_paused)} workText={callHoursText(workDays, tr).replace(/ (?=[AP]M)/g, '\u00a0')} />
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      {/* notes about these links lead here (#links) */}
      <h2 className="h3" id="links" style={{ scrollMarginTop: 90 }}><SectionIcon name="star" size={18} /> {tr('Reviews on other sites')}</h2>
      <ActionForm action={saveExtLinks} draft="links" settings className="card formcard" style={{ marginBottom: 18 }} okText>
        <p className="mu sm" style={{ margin: 0 }}>{tr('Already have reviews on Yelp, Google or Thumbtack? Add the links: clients see buttons to your profiles there and can read your history. We show only links, never copy ratings.')}</p>
        {EXT_SITES.map((x) => <label key={x.key} className="f">{x.name}<input className="inp" name={x.key} type="url" defaultValue={p.ext_links?.[x.key] ?? ''} placeholder={x.hint} /></label>)}
        <span className="mu xs">{p.ext_checked_at ? `✓ ${tr('NovaFides checked that these profiles belong to this pro.')}` : tr('After you save, a NovaFides admin checks that the profiles are yours.')}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      <h2 className="h3" id="terms" style={{ scrollMarginTop: 90 }}><SectionIcon name="tools" size={18} /> {tr('My terms for clients')}</h2>
      <ActionForm action={saveTerms} draft="terms" settings className="card formcard" style={{ marginBottom: 18 }} okText>
        <label className="f">{tr('Auto-reply when a client writes (in English, optional)')}
          <textarea className="inp" name="auto_reply" maxLength={300} defaultValue={p.auto_reply ?? ''} placeholder={tr('e.g. Thanks for your message! I am on a job and will answer after 6pm.')} style={{ minHeight: 64 }} /></label>
        <span className="mu xs">{tr('Sent once when a client writes and you have not written in that chat for 12 hours. It is marked as an auto-reply and does not count as your reply time.')}</span>
        <label className="f">{tr('Smallest job I take, $ (optional)')}<input className="inp" name="min_job" inputMode="decimal" autoComplete="off" maxLength={10} defaultValue={p.min_job ?? ''} placeholder="150" style={{ maxWidth: 160 }} aria-describedby={barred ? 'min-why' : undefined} /></label>
        {barred && <span className="note sm" id="min-why">⚠ {tr('Clients cannot book you now.')} {tr(minSet(licenseOf(p)))}</span>}
        <span className="mu xs">{tr('Clients see “Takes jobs from …” on your page, so nobody writes about a job that is too small for you.')}</span>
        {/* empty and 0 are two different answers: "ask before the visit" and "no visit fee" (0089) */}
        <label className="f">{tr('Visit fee, $ (optional)')}<input className="inp" name="trip_fee" inputMode="decimal" autoComplete="off" maxLength={10} defaultValue={p.trip_fee != null ? String(Number(p.trip_fee)) : ''} placeholder="95" style={{ maxWidth: 160 }} aria-describedby="fee-why" /></label>
        <span className="mu xs" id="fee-why">{tr('Clients see it on your card and page, and read that it counts toward the job if they hire you. 0 means no visit fee. If you leave it empty, your page says: “{words}”', { words: tr('Visit fee: not set. Ask before the visit.') })}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      <h2 className="h3" id="replies" style={{ scrollMarginTop: 90 }}><SectionIcon name="chat" size={18} /> {tr('Ready replies for the chat')} <span className="mu sm">({(snips ?? []).length}/10)</span></h2>
      <div className="card formcard" style={{ marginBottom: 18 }}>
        <span className="mu sm">{tr('Phrases you write often. In a chat with a client they are one tap away above the message box.')}</span>
        {(snips ?? []).map((x: any) => <Press key={x.id} action={deleteSnippet} className="chips"><input type="hidden" name="id" value={x.id} /><span className="sm" lang={textLang(x.body)} style={{ flex: 1, minWidth: 0, alignSelf: 'center' }}>{x.body}</span><button className="btn ghost sm" aria-label={`${tr('Remove')}: ${x.body}`}>✕</button></Press>)}
        {(snips ?? []).length < 10 && <ActionForm action={addSnippet} className="chips" okText><input className="inp" name="body" required minLength={2} maxLength={300} aria-label={tr('New ready reply')} placeholder={tr('e.g. I can come tomorrow between 8 and 10 am.')} style={{ flex: '1 1 260px' }} /><button className="btn sm">+ {tr('Add')}</button></ActionForm>}
      </div>

      <h2 className="h3" id="jobs" style={{ scrollMarginTop: 90 }}><SectionIcon name="orders" size={18} /> {tr('New jobs')}</h2>
      {p.status === 'suspended' ? <div className="card bk" style={{ marginBottom: 18 }}><span><b>{tr('Clients do not see your page now')}</b><br /><Link className="sm" href="/account#check">{tr('Why, and what to do')} →</Link></span></div>
      : <div className="card bk" style={{ marginBottom: 18 }}>
        <span><b>{accepting ? `● ${tr('Taking new jobs')}` : `⏸ ${tr('Not taking new jobs')}`}</b><br />
          <span className="mu sm">{accepting ? barred ? `${tr('Clients cannot book you now.')} ${tr(minSet(licenseOf(p)))}` : tr((rules ?? []).length ? 'Clients can book you and see your open times.' : 'Clients can write to you, but cannot pick a time until you set your working days.')
            : `${p.paused_until ? tr('Back on {date}.', { date: shortDay(p.paused_until, lang).replace(/\.$/, '') }) : tr('Until you turn it back on.')} ${tr('New clients see “not taking new jobs” and can only write (no notification to you). Booked visits, your clients’ chats and quotes you sent go on.')}`}</span></span>
        {accepting
          ? <ActionForm action={setAccepting} className="chips"><input type="hidden" name="take" value="0" />
              {/* the day the pro takes jobs again: tomorrow at the earliest */}
              <label className="sm mu">{tr('back on (optional)')} <input className="inp" type="date" name="until" min={pacificDayPlus(1)} max={pacificDayPlus(366)} style={{ width: 'auto', padding: '6px 8px' }} /></label>
              <button className="btn ghost sm">⏸ {tr('Pause new jobs')}</button>
              {online && <span className="mu xs">{tr('With a pause you also go offline.')}</span>}</ActionForm>
          : <ActionForm action={setAccepting}><input type="hidden" name="take" value="1" /><button className="btn sm">▶ {tr('Take jobs again')}</button></ActionForm>}
      </div>}

      <h2 className="h3" id="hours" style={{ scrollMarginTop: 90 }}><SectionIcon name="cal" size={18} /> {tr('My schedule')}</h2>
      <ActionForm action={saveSchedule} className="card formcard" style={{ marginBottom: 18 }} okText keep>
        <span className="mu sm">{tr('Choose your working days and hours for each day. Clients only see open times inside them.')}</span>
        {/* what this page knew as saved: only the days changed here are written (lib/week-hours mergeWeek) */}
        <input type="hidden" name="was" value={JSON.stringify({ week: workDays })} />
        <WeekHours initial={workDays} />
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save schedule')}</button>
      </ActionForm>

      <div id="urgent">
        {/* a company's technician does not turn on urgent calls with a fee of their own (the office sets the prices);
            one that is already on stays here, so it can be turned off */}
        {p?.urgent_ok
          ? <div className="card bk urgent-set">
              <span className="di-row"><SectionIcon name="bolt" /><span><b>{tr('Urgent calls')}: {tr('on')}</b><br />
                <span className="mu sm">{p?.urgent_fee != null ? tr('Clients see you as ready for urgent calls while you are online. Urgent call-out: +{fee}.', { fee: usd(Number(p.urgent_fee)) }) : tr('Clients see you as ready for urgent calls while you are online.')}</span></span></span>
              <ActionForm action={setUrgent}><input type="hidden" name="take" value="0" /><button className="btn ghost sm">{tr('Turn off')}</button></ActionForm>
            </div>
          : !me.companies.some((c) => c.role === 'technician') && me.pro.status !== 'suspended' && <details className="card urgent-set urgent-fold">
              <summary className="di-row"><SectionIcon name="bolt" /><span><b>{tr('Urgent calls')}: {tr('off')}</b> <span className="mu sm" style={{ whiteSpace: 'nowrap' }}>· {tr('Turn on')}</span></span></summary>
              <p className="mu sm" style={{ margin: '8px 0' }}>{tr('Turn on if you can come fast: while you are online, clients find you in “Urgent help”.')}</p>
              <ActionForm action={setUrgent} className="chips"><input type="hidden" name="take" value="1" />
                <input className="inp" name="fee" inputMode="decimal" maxLength={10} placeholder={tr('Extra fee, $ (optional)')} aria-label={tr('Extra fee for urgent call-out, $')} style={{ width: 190, padding: '7px 10px' }} />
                <button className="btn sm">{tr('I take urgent calls')}</button></ActionForm>
            </details>}
      </div>
      <Link className="btn ghost sm account-prefs" href="/account/contact#messages">
        <SectionIcon name="chat" />{tr('Messages from other pros')}
      </Link>
    </div></section>
  );
}
