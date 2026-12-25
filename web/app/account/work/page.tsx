import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import { addSnippet, deleteSnippet, saveContact, saveExtLinks, saveSchedule, saveTerms, setAccepting } from './actions';
import CallSettings from '@/components/CallSettings';
import { callHoursText } from '@/lib/calls';
import { getMe } from '@/lib/auth';
import { EXT_SITES } from '@/lib/ext-sites';
import { getLang, getT, titled } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificDayPlus, pacificToday, shortDay } from '@/lib/time';

export const generateMetadata = titled('Work & chat settings');
export const dynamic = 'force-dynamic';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOURS = Array.from({ length: 33 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`); // 05:00 … 21:00

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Work() {
  const me = await getMe(); if (!me) redirect('/login?next=/account/work');
  if (!me.pro) redirect('/join/pro');
  const tr = await getT(); const lang = await getLang(); const sb = await supabaseServer();
  const [{ data: pRow }, { data: rules }, { data: priv }] = await Promise.all([
    sb.from('pros').select('accepting, paused_until, slug, public_phone, call_from, call_days, call_pause, hide_paused, auto_reply, min_job, trip_fee, ext_links, ext_checked_at').eq('id', me.id).single(),
    sb.from('availability_rules').select('weekday, start_time, end_time').eq('pro_id', me.id),
    sb.from('pro_client_phone').select('phone').eq('pro_id', me.id).maybeSingle(),
  ]);
  const p: any = pRow ?? {};
  const { data: snips } = await sb.from('pro_snippets').select('id, body').order('id');
  const workDays = Object.fromEntries((rules ?? []).map((r: any) => [r.weekday, { start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) }]));
  const today = pacificToday();
  const accepting = p.accepting || (p.paused_until && p.paused_until <= today);
  const rule = (d: number) => (rules ?? []).find((r: any) => r.weekday === d);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr('My account')}</Link></div>
      <h1 className="pt">{tr('Work & chat settings')}</h1>

      <h2 className="h3" id="calls" style={{ scrollMarginTop: 90 }}>{tr('Phone and calls')}</h2>
      <ActionForm action={saveContact} className="card formcard" style={{ marginBottom: 18 }} okText>
        <p className="mu sm" style={{ margin: 0 }}>{tr('Optional. If you add a number, clients see a “Call” button on your page. Without it, clients write to you or ask for a call back.')}</p>
        <CallSettings phone={p.public_phone ?? priv?.phone ?? ''} from={p.call_from === 'clients' ? 'clients' : 'all'} days={p.call_days ?? null} pause={p.call_pause !== false} hide={Boolean(p.hide_paused)} workText={callHoursText(workDays, tr)} />
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      <h2 className="h3" id="reviews-elsewhere">{tr('Reviews on other sites')}</h2>
      <ActionForm action={saveExtLinks} className="card formcard" style={{ marginBottom: 18 }} okText>
        <p className="mu sm" style={{ margin: 0 }}>{tr('Already have reviews on Yelp, Google or Thumbtack? Add the links: clients see buttons to your profiles there and can read your history. We show only links, never copy ratings.')}</p>
        {EXT_SITES.map((x) => <label key={x.key} className="f">{x.name}<input className="inp" name={x.key} type="url" defaultValue={p.ext_links?.[x.key] ?? ''} placeholder={x.hint} /></label>)}
        <span className="mu xs">{p.ext_checked_at ? `✓ ${tr('NovaFides checked that these profiles belong to this pro.')}` : tr('After you save, a NovaFides admin checks that the profiles are yours.')}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      <h2 className="h3" id="terms" style={{ scrollMarginTop: 90 }}>{tr('My terms for clients')}</h2>
      <ActionForm action={saveTerms} className="card formcard" style={{ marginBottom: 18 }} okText>
        <label className="f">{tr('Auto-reply when a client writes (in English, optional)')}
          <textarea className="inp" name="auto_reply" maxLength={300} defaultValue={p.auto_reply ?? ''} placeholder={tr('e.g. Thanks for your message! I am on a job and will answer after 6pm.')} style={{ minHeight: 64 }} /></label>
        <span className="mu xs">{tr('Sent once when a client writes and you have not written in that chat for 12 hours. It is marked as an auto-reply and does not count as your reply time.')}</span>
        <label className="f">{tr('Smallest job I take, $ (optional)')}<input className="inp" name="min_job" type="number" min={1} max={100000} defaultValue={p.min_job ?? ''} placeholder="150" style={{ maxWidth: 160 }} /></label>
        <span className="mu xs">{tr('Clients see “Takes jobs from …” on your page, so nobody writes about a job that is too small for you.')}</span>
        {/* empty and 0 are two different answers: "ask before the visit" and "no visit fee" (0089) */}
        <label className="f">{tr('Visit fee, $ (optional)')}<input className="inp" name="trip_fee" inputMode="decimal" autoComplete="off" maxLength={10} defaultValue={p.trip_fee != null ? String(Number(p.trip_fee)) : ''} placeholder="95" style={{ maxWidth: 160 }} aria-describedby="fee-why" /></label>
        <span className="mu xs" id="fee-why">{tr('Clients see it on your card and page, and read that it counts toward the job if they hire you. 0 means no visit fee. If you leave it empty, your page says: “{words}”', { words: tr('The pro has not set a visit fee: ask before the visit.') })}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
      </ActionForm>

      <h2 className="h3" id="replies" style={{ scrollMarginTop: 90 }}>{tr('Ready replies for the chat')} <span className="mu sm">({(snips ?? []).length}/10)</span></h2>
      <div className="card formcard" style={{ marginBottom: 18 }}>
        <span className="mu sm">{tr('Phrases you write often. In a chat with a client they are one tap away above the message box.')}</span>
        {(snips ?? []).map((x: any) => <form key={x.id} action={deleteSnippet} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={x.id} /><span className="sm" style={{ flex: 1, minWidth: 0 }}>{x.body}</span><button className="btn ghost sm" aria-label={tr('Remove')}>✕</button></form>)}
        {(snips ?? []).length < 10 && <ActionForm action={addSnippet} className="chips" okText><input className="inp" name="body" required minLength={2} maxLength={300} aria-label={tr('New ready reply')} placeholder={tr('e.g. I can come tomorrow between 8 and 10 am.')} style={{ flex: '1 1 260px' }} /><button className="btn sm">+ {tr('Add')}</button></ActionForm>}
      </div>

      <h2 className="h3">{tr('New jobs')}</h2>
      <div className="card bk" style={{ marginBottom: 18 }}>
        <span><b>{accepting ? `● ${tr('Taking new jobs')}` : `⏸ ${tr('Not taking new jobs')}`}</b><br />
          <span className="mu sm">{accepting ? tr('Clients can book you and see your open times.')
            : `${p.paused_until ? tr('Back on {date}.', { date: shortDay(p.paused_until, lang) }) : tr('Until you turn it back on.')} ${tr('New clients see “not taking new jobs” and can only write (no notification to you). Booked visits, your clients’ chats and quotes you sent go on.')}`}</span></span>
        {accepting
          ? <ActionForm action={setAccepting} className="chips"><input type="hidden" name="take" value="0" />
              {/* the day the pro takes jobs again: tomorrow at the earliest */}
              <label className="sm mu">{tr('back on (optional)')} <input className="inp" type="date" name="until" min={pacificDayPlus(1)} max={pacificDayPlus(366)} style={{ width: 'auto', padding: '6px 8px' }} /></label>
              <button className="btn ghost sm">⏸ {tr('Pause new jobs')}</button></ActionForm>
          : <ActionForm action={setAccepting}><input type="hidden" name="take" value="1" /><button className="btn sm">▶ {tr('Take jobs again')}</button></ActionForm>}
      </div>

      <h2 className="h3">{tr('My schedule')}</h2>
      <ActionForm action={saveSchedule} className="card formcard" style={{ marginBottom: 18 }} okText>
        <span className="mu sm">{tr('Choose your working days and hours for each day. Clients only see open times inside them.')}</span>
        <div className="sched">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => { const r: any = rule(d); return (
            <label key={d} className="sched-row">
              <span><input type="checkbox" name={`on_${d}`} defaultChecked={Boolean(r)} /> {tr(DAYS[d])}</span>
              <select className="inp" name={`start_${d}`} defaultValue={r?.start_time?.slice(0, 5) ?? '08:00'} aria-label={tr('From')}>{HOURS.map((h) => <option key={h}>{h}</option>)}</select>
              <span className="mu">—</span>
              <select className="inp" name={`end_${d}`} defaultValue={r?.end_time?.slice(0, 5) ?? '17:00'} aria-label={tr('To')}>{HOURS.map((h) => <option key={h}>{h}</option>)}</select>
            </label>); })}
        </div>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save schedule')}</button>
      </ActionForm>

      <Link className="card desk-link" href="/friends?tab=friends" style={{ display: 'block', padding: '14px 16px', textDecoration: 'none', color: 'var(--ink)' }}>
        <b>🛠 {tr('Friends and messages from other pros')}</b><br /><span className="mu sm">{tr('Moved to your pro network: friends, who can write to you, pros you need, stores and tools.')} →</span>
      </Link>
    </div></section>
  );
}
