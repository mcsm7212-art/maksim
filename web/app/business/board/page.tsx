import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-core';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { redirect } from 'next/navigation';
import { setStatus } from '@/app/account/actions';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, inlineSlot, pacificParts, slotLabel } from '@/lib/time';
import { assignNotes, assignOptions, assignWords, clientPhone, dayNo, dayWindows, lateness, lengthList, milesTo, pausedOn, pauseWords, quickSlots, standsFrom, teamPlan, timing, wishedDay, type PlanTech } from '@/lib/office';
import { visitDays } from '@/lib/office-free';
import { lengthWords } from '@/lib/visit-length';
import { tooEarly, visitUnclosed } from '@/lib/orders';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import AssignForm from '@/components/AssignForm';
import AutoRefresh from '@/components/AutoRefresh';
import Saved from '../Saved';

export const generateMetadata = titled('Day board');
/* eslint-disable @typescript-eslint/no-explicit-any */
// The status word is in the page's own text colour; its colour shows only in the card's edge and dot (readable on any screen).
const STATUS: Record<string, [string, string]> = {
  assigning: ['Needs tech', '#F0A04B'], needs_time: ['Client picks time', '#F0A04B'], requested: ['Waiting', '#F0A04B'], confirmed: ['Confirmed', '#8FB8FF'],
  on_the_way: ['On the way', '#E2B48C'], in_progress: ['Working', '#3CCB7F'], done: ['Done', '#7A7068'], cancelled: ['Cancelled', '#7A7068'],
};
const NEXT: Record<string, [string, string] | undefined> = { requested: ['confirmed', 'Confirm'], confirmed: ['on_the_way', 'On the way'], on_the_way: ['in_progress', 'Start'], in_progress: ['done', 'Done'] };
const KEY = /^\d{4}-\d{2}-\d{2}$/;

function dayRange(day: string | undefined, days = 1) {
  const today = pacificParts(new Date());
  const m = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const [y, mo, d] = m ? [+m[1], +m[2], +m[3]] : [today.y, today.m, today.d];
  const start = atPacific(y, mo, d, 0), end = atPacific(y, mo, d + days, 0);
  const iso = (t: Date) => { const p = pacificParts(t); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
  return { y, m: mo, d, start, end, key: iso(start), prev: iso(atPacific(y, mo, d - days, 12)), next: iso(atPacific(y, mo, d + days, 12)), isToday: y === today.y && mo === today.m && d === today.d,
    dayAt: (i: number) => { const t = atPacific(y, mo, d + i, 12); const p = pacificParts(t); return { y: p.y, m: p.m, d: p.d, wd: p.weekday, key: iso(t), start: atPacific(p.y, p.m, p.d, 0), end: atPacific(p.y, p.m, p.d + 1, 0) }; } };
}

export default async function Board({ searchParams }: { searchParams: Promise<{ day?: string; view?: string; error?: string; saved?: string; kept?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  const name = (b: any) => jobName(b, lang, tr('Estimate visit'));
  // (the client's profile opens to the office with an agreed visit; until then the database gives "Ken T.")
  const client = (b: any) => shownName(b.client?.full_name || b.client_name, tr, 'Client');
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Day board")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const sp = await searchParams; const me = await getMe(); const dayQ = sp.day && KEY.test(sp.day) ? sp.day : undefined;
  const week = sp.view === 'week';
  // A link to one day (from an email or a bookmark) opens that day after sign-in too.
  if (!me) redirect(`/login?next=${encodeURIComponent(`/business/board${dayQ || week ? `?${[dayQ ? `day=${dayQ}` : '', week ? 'view=week' : ''].filter(Boolean).join('&')}` : ''}`)}`);
  const co = me.companies.find((c) => c.role !== 'technician');
  // (without an office the office page decides: a manager who waits for the owner's answer reads that there)
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/business'); }
  const r = dayRange(dayQ, week ? 7 : 1);
  const here = `/business/board?${dayQ ? `day=${dayQ}&` : ''}${week ? 'view=week' : ''}`.replace(/[?&]$/, '');
  const sb = await supabaseServer();
  const now = Date.now();
  const L = lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US';
  // (read strictly, lib/read.ts: a database that does not answer never looks like a free day)
  const [day, queue, waiting, reqRows] = await Promise.all([
    sb.from('bookings').select(`*, ${JOB_NAME_COLS}, client_name, client:profiles!bookings_client_id_fkey(full_name, phone)`).eq('company_id', co.id)
      .or(standsFrom(r.start)).lt('starts_at', r.end.toISOString()).neq('status', 'cancelled').order('starts_at').limit(1000).then(read),
    week ? [] : sb.from('bookings').select(`*, ${JOB_NAME_COLS}, client_name, client:profiles!bookings_client_id_fkey(full_name, phone)`).eq('company_id', co.id).in('status', ['assigning', 'requested']).is('pro_id', null).order('created_at').then(read),
    // A job from an accepted quote waits for the client to pick the time and address: it has no time, so no day shows it.
    week ? [] : sb.from('bookings').select(`id, hours, ${JOB_NAME_COLS}, client_name, client:profiles!bookings_client_id_fkey(full_name), pro:pros!bookings_pro_id_fkey(display_name)`).eq('company_id', co.id).eq('status', 'needs_time').order('created_at').then(read),
    sb.from('office_requests').select('booking_id, kind').eq('company_id', co.id).is('closed_at', null).then(read),
  ]);
  // the days shown; a job of several days stands on each of its days
  const days = Array.from({ length: week ? 7 : 1 }, (_, i) => r.dayAt(i));
  const jobs = ((day ?? []) as any[]).filter((b) => days.some((d) => dayNo(b, d.y, d.m, d.d) > 0));
  // the jobs nobody has yet: those without a time, and those of the day shown (one of several days on each of them)
  const noTech = ((queue ?? []) as any[]).filter((b) => !b.starts_at || dayNo(b, r.y, r.m, r.d) > 0);
  // Everyone with a visit on the board has a column, also a technician who left the team during a visit (it stays theirs).
  const plan = await teamPlan(sb, co.id, new Date(Math.min(r.start.getTime(), now) - 864e5), new Date(Math.max(r.end.getTime(), now) + 15 * 864e5),
    jobs.map((b) => b.pro_id).filter(Boolean));
  const techOf = new Map<string, PlanTech>(plan.map((t) => [t.id, t]));
  const people = plan.filter((t) => (t.onTeam && t.status !== 'suspended') || jobs.some((b) => b.pro_id === t.id));
  const asks = (reqRows ?? []) as { booking_id: string; kind: string }[];
  const clock = (iso: string) => slotLabel(iso, tr)[1];
  /** The time of a step on the day shown; with its date when it was another day (a visit closed two days later, say). */
  const moment = (iso: string) => { const t = new Date(iso).getTime(); return t >= r.start.getTime() && t < r.end.getTime() ? clock(iso) : inlineSlot(iso, tr, lang); };
  /** When a visit is on that day: "9:00 AM", "9:00 AM · 4 hours" when somebody said how long, "Day 2 of 3" on the later days. */
  const timeOn = (b: any, d: { y: number; m: number; d: number }) => { const n = dayNo(b, d.y, d.m, d.d);
    return n > 1 ? tr('Day {a} of {b}', { a: n, b: visitDays(b.hours) }) : `${clock(b.starts_at)}${b.hours ? ` · ${lengthWords(b.hours, lang)}` : ''}`; };
  const span = ([a, b]: [number, number]) => `${clock(new Date(a).toISOString())}–${clock(new Date(b).toISOString())}`;
  const online = (t: PlanTech) => t.online;

  // Every bill of a job that has one (a second bill after a void one, a bill for extra work): each opens.
  const billable = jobs.filter((b) => ['in_progress', 'done'].includes(b.status)).map((b) => b.id);
  const invs = billable.length ? read(await sb.from('invoices').select('id, number, status, booking_id, created_at').in('booking_id', billable).neq('status', 'void').order('created_at')) : [];
  const invsOf = (bid: string) => ((invs ?? []) as any[]).filter((x) => x.booking_id === bid);
  const INV: Record<string, string> = { draft: 'Draft', sent: 'Awaiting payment', paid: 'Paid' };
  const nowLocal = (() => { const p = pacificParts(new Date()); const pad = (n: number) => String(n).padStart(2, '0'); return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}`; })();
  const slots = quickSlots(tr, clock);
  const words = assignWords(tr);

  /** The office gives the visit to a technician, or another one, with the same form as on the office page. */
  const assignBox = (b: any) => {
    const tm = timing(b, now, asks.some((q) => q.booking_id === b.id));
    const asked = asks.some((q) => q.booking_id === b.id && q.kind === 'other_tech');
    const proposal = Boolean(b.pro_id) && tm.byClient && !asked;
    const timeMode = tm.clientPicks || proposal ? 'none' : tm.askTime || tm.passed || tm.late ? 'required' : 'optional';
    // keyed by the technician and time: a change by someone else starts the form again (see the office page)
    return <AssignForm key={`${b.pro_id ?? ''}|${b.starts_at ?? ''}|${b.hours ?? ''}`} id={b.id} seen={b.starts_at ?? null} shown={b.pro_id ?? ''} techs={assignOptions(plan, b, tr, timeMode !== 'none' && !asked)} notes={assignNotes(plan, b, tr)} back={here}
      label={tr(b.pro_id ? (proposal ? 'Propose another technician' : 'Technician (keep or change)') : 'Assign technician')} choose={tr('Choose…')} time={timeMode}
      timeLabel={tr(tm.passed ? 'New arrival time (the old one has passed)' : tm.late ? 'New arrival time (agreed with the client)' : tm.askTime ? 'Arrival time' : tm.begun ? 'New arrival time (empty: only the length changes)' : 'New arrival time (empty keeps the time)')}
      min={nowLocal} slots={tm.clientPicks ? [] : slots} hours={b.hours ?? null} lens={lengthList(b.hours, lang)} at={b.starts_at && timeMode !== 'required' ? new Date(b.starts_at).getTime() : null} button={tr(proposal ? 'Send proposal' : 'Save')} words={words} />;
  };

  const Job = ({ b }: { b: any }) => {
    const [label, color] = STATUS[b.status] ?? [b.status, '#7A7068'];
    const tm = timing(b, now);
    // A request nobody confirmed an hour before its time is closed (the database closes it within 15 minutes): no
    // confirmation the database would refuse. "On my way" and "Start" open on the visit's day only.
    const early = ['confirmed', 'on_the_way'].includes(b.status) && b.starts_at && tooEarly(b.starts_at);
    const ended = visitUnclosed(b); // its day has passed and nobody closed it: the order's page asks how it went
    const nx = tm.closed || early || ended ? undefined : NEXT[b.status];
    const late = lateness(b, now);
    const tech = b.pro_id ? techOf.get(b.pro_id) : undefined;
    const mi = tech && ['confirmed', 'on_the_way'].includes(b.status) ? milesTo(tech, b.address) : null;
    const ask = asks.filter((q) => q.booking_id === b.id);
    const bills = invsOf(b.id);
    const ph = clientPhone(b); // the phone the client gave with the booking (the office calls about the visit)
    return (
      <div className={`card bjob${late ? ' bjob-late' : ''}`} style={{ borderLeft: `4px solid ${late ? 'var(--cu)' : color}` }}>
        <div className="bjob-top"><b className="sm">{b.starts_at ? timeOn(b, r) : tr('No time yet')}</b><span className="xs"><span aria-hidden="true" style={{ color }}>● </span>{tr(label)}</span></div>
        <Link className="sm" href={`/orders/${b.id}`}>{name(b)}</Link>
        <span className="mu xs">{b.address ? `${b.address} · ` : ''}{client(b)}{ph.tel ? <> · <a href={`tel:${ph.tel}`}>📞 {ph.text}</a></> : null}</span>
        {/* where the visit is now: set off, at work, finished (from the technician's own buttons) */}
        {b.status === 'on_the_way' && <span className="xs">🚗 {tr('On the way since {t}', { t: b.on_way_at ? moment(b.on_way_at) : '—' })}{b.eta_at ? ` · ${tr('arrives around {t}', { t: moment(b.eta_at) })}` : ''}</span>}
        {b.status === 'in_progress' && <span className="xs">🔧 {tr('Working since {t}', { t: b.started_at ? moment(b.started_at) : '—' })}</span>}
        {b.status === 'done' && b.done_at && <span className="xs">✓ {tr('Done at {t}', { t: moment(b.done_at) })}</span>}
        {late === 'not_set_off' && <span className="xs late-t">⚠ {tr('Not on the way yet: the visit was at {t}', { t: moment(b.starts_at) })}</span>}
        {late === 'overdue' && <span className="xs late-t">⚠ {tr('The arrival time {t} has passed', { t: moment(b.eta_at) })}</span>}
        {late === 'eta_late' && <span className="xs late-t">⚠ {tr('Arrives about {n} min after the visit time', { n: Math.round((new Date(b.eta_at).getTime() - new Date(b.starts_at).getTime()) / 6e4) })}</span>}
        {b.status === 'confirmed' && b.chosen_by === 'office' && <span className="mu xs">{b.tech_seen_at ? `👁 ${tr('Seen at {t}', { t: moment(b.tech_seen_at) })}` : `○ ${tr('Not opened yet')}`}</span>}
        {/* straight-line miles by the job's ZIP code or city: from the phone's live place, else from where they work */}
        {mi != null && <span className="mu xs">📍 {nForm(mi, lang, tech?.pointKind === 'live' ? FORMS.milesNow : FORMS.milesWork)}</span>}
        {ask.map((q) => <Link key={q.kind} className="xs late-t" href={`/business#job-${b.id}`}>{q.kind === 'cant_make' ? `🙋 ${tr('The technician can’t make it')}` : `🔄 ${tr('The client asks for another technician')}`} →</Link>)}
        {['in_progress', 'done'].includes(b.status) && (bills.length
          ? bills.map((v: any) => <Link key={v.id} className="xs" href={`/invoice/${v.id}`}>{tr('Invoice')} {v.number} · {tr(INV[v.status] ?? v.status)}</Link>)
          : <Link className="xs" href={`/invoice/new?booking=${b.id}`}>{tr('Create invoice')}</Link>)}
        {nx && b.pro_id && <ActionForm action={setStatus}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value={nx[0]} /><input type="hidden" name="seen_pro" value={b.pro_id} />{nx[0] === 'confirmed' && b.starts_at && <input type="hidden" name="seen" value={b.starts_at} />}<button className="btn ghost sm" style={{ padding: '5px 10px' }}>{tr(nx[1])}</button></ActionForm>}
        {ended && <><span className="xs late-t">⚠ {tr('The day has passed: say how it went')}</span><Link className="btn sm" style={{ alignSelf: 'flex-start' }} href={`/orders/${b.id}#how`}>{tr('Say how it went')}</Link></>}
        {early && b.status === 'confirmed' && <span className="mu xs">🗓 {tr('“On the way” opens on the day of the visit.')}</span>}
        {['assigning', 'requested', 'confirmed'].includes(b.status) && !(tm.closed && tm.byClient) && <details className="bd-change"><summary className="linkbtn xs">{tr('Change technician or time…')}</summary>{assignBox(b)}</details>}
      </div>
    );
  };

  /** A technician's day in words: day off, the free windows within their hours, or no hours set; and that they take no new jobs
   *  on that day yet (the office still sees them free, and may still give them a visit). */
  const dayWords = (t: PlanTech, n: number) => {
    const w = dayWindows(t, r.y, r.m, r.d);
    const off = pausedOn(t, r.key) ? ` · ${pauseWords(t, tr)}` : '';
    if (w.state === 'off') return `${n ? tr('Works outside their usual days') : tr('Day off')}${off}`;
    if (w.state === 'unknown') return `${tr('No working hours set')}${off}`;
    const free = w.free.map(span).join(', ');
    return `${free ? tr('Free {t}', { t: free }) : tr('No free time left')}${w.blocked ? ` · ${tr('busy in their own calendar part of the day')}` : ''}${off}`;
  };
  const late = jobs.filter((b) => lateness(b, now));
  const title = r.isToday && !week ? tr('Today') : r.start.toLocaleDateString(L, { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'short', day: 'numeric' });

  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 1200 }}>
      <AutoRefresh seconds={30} />
      <div className="eyebrow"><Link href="/business">{tr("Business")}</Link> · {co.name}</div>
      <div className="board-head">
        <h1 className="pt" style={{ margin: '6px 0' }}>{week ? tr('Week from {date}', { date: title }) : title}</h1>
        <nav className="chips" aria-label={tr('Pick a day')}>
          <Link className="chip" href={`/business/board?day=${r.prev}${week ? '&view=week' : ''}`}>{tr(week ? '← Previous week' : '← Prev')}</Link>
          {(!r.isToday) && <Link className="chip" href={`/business/board${week ? '?view=week' : ''}`}>{tr('Today')}</Link>}
          <Link className="chip" href={`/business/board?day=${r.next}${week ? '&view=week' : ''}`}>{tr(week ? 'Next week →' : 'Next →')}</Link>
          <Link className="chip" href={`/business/board?day=${r.key}${week ? '' : '&view=week'}`}>{tr(week ? 'Day view' : 'Week view')}</Link>
        </nav>
      </div>
      <form method="get" action="/business/board" className="chips board-date">
        {week && <input type="hidden" name="view" value="week" />}
        <label className="xs mu" htmlFor="bd-day">{tr('Go to a date')}</label>
        <input id="bd-day" className="inp" type="date" name="day" defaultValue={r.key} required style={{ width: 'auto' }} />
        <button className="btn ghost sm">{tr('Open')}</button>
      </form>
      {/* what the assign form did, or why it could not: here, because its card moves to another column or day */}
      <div id="said" style={{ scrollMarginTop: 80 }}>
        {sp.error && <div className="err" role="alert" style={{ marginBottom: 12 }}>{tr(sp.error)}</div>}
        <Saved id={sp.saved} company={co.id} kept={sp.kept === '1'} />
      </div>
      <p className="mu sm" style={{ marginTop: 0 }}>{tr(jobs.length === 1 ? '{n} job' : '{n} jobs', { n: jobs.length })} · {tr('{a} of {b} technicians online', { a: people.filter((t) => t.onTeam && online(t)).length, b: people.filter((t) => t.onTeam).length })}{late.length ? <> · <b className="late-t">{tr('Late now: {n}', { n: late.length })}</b></> : null} · {tr('updates every 30 seconds')}</p>
      {/* the busy times of the team are read for the next 15 days (lib/office teamPlan): "Free 9:00 AM–5:00 PM" of a later day may not be all */}
      {plan.length > 0 && r.end.getTime() > plan[0].until && <p className="mu xs" style={{ marginTop: -6 }}>{tr('More than two weeks ahead: the technicians’ own visits and calendars may not all be here yet. The time is checked when you save a visit.')}</p>}

      {noTech.length > 0 && <div className="card formcard" style={{ borderColor: '#F0A04B', marginBottom: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tr('Waiting for a technician')}</h2>
        {noTech.map((b) => (
          <div key={b.id} className="list" style={{ borderTop: '1px solid var(--line)', paddingTop: 10, gap: 6 }}>
            <span className="sm"><Link href={`/orders/${b.id}`}>{name(b)}</Link>{b.address ? ` · ${b.address}` : ''}<br /><span className="mu xs">{client(b)} · {timing(b, now).clientPicks ? tr('The client picks the time and address') : b.starts_at ? `${tr("Client's time")}: ${slotLabel(b.starts_at, tr).join(' · ')}` : `${tr('Preferred')}: ${wishedDay(b, tr, lang)}`}{b.hours ? ` · ${lengthWords(b.hours, lang)}` : ''}</span></span>
            {assignBox(b)}
          </div>
        ))}
      </div>}

      {!week && (waiting ?? []).length > 0 && <div className="card formcard" style={{ marginBottom: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tr('Waiting for the client to pick a time')} ({(waiting ?? []).length})</h2>
        {(waiting ?? []).map((b: any) => (
          <span key={b.id} className="sm" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}><Link href={`/orders/${b.id}`}>{name(b)}</Link> · {b.pro?.display_name ?? tr('Unassigned')}<br />
            <span className="mu xs">{client(b)}{b.hours ? ` · ${lengthWords(b.hours, lang)}` : ''}</span></span>
        ))}
      </div>}

      {!week && <div className="board">
        {people.map((t) => { const mine = jobs.filter((b) => b.pro_id === t.id); return (
          <div key={t.id} className="bcol">
            <div className="bcol-head">
              <h2 className="h3" style={{ margin: 0 }}><Link href={`/pro/${t.slug}`}>{t.name}</Link></h2>
              <span className="xs" style={{ color: online(t) ? 'var(--ok)' : undefined }}>{online(t) ? `● ${tr('online')}${t.onlineArea ? ` · ${t.onlineArea}` : ''}` : `○ ${tr('offline')}`}</span>
            </div>
            {!t.onTeam && <span className="badge p">{tr('Left the team: keeps the visit that was under way')}</span>}
            {t.onTeam && t.status === 'pending' && <p className="xs" style={{ margin: '0 0 6px' }}><span className="badge p">{tr('Not checked yet')}</span> {tr('The office can give them visits after NovaFides has checked their ID.')}</p>}
            {/* the hours only of somebody the office can give a visit to */}
            {t.onTeam && t.status === 'verified' && <p className="mu xs" style={{ margin: '0 0 8px' }}>{dayWords(t, mine.length)}</p>}
            <div className="list" style={{ gap: 8 }}>{mine.map((b) => <Job key={b.id} b={b} />)}{!mine.length && <div className="mu xs bcol-empty">{tr('No visits this day')}</div>}</div>
          </div>); })}
        {!people.length && <div className="card empty">{tr('No technicians on the team yet.')} <Link href="/business/team">{tr('Open Team')}&nbsp;→</Link></div>}
      </div>}

      {week && <div className="week">
        {days.map((d) => {
          const list = jobs.filter((b) => dayNo(b, d.y, d.m, d.d) > 0);
          const team = people.filter((t) => t.onTeam && t.status === 'verified');
          // free: an hour or more left within their hours that day, after visits (their own ones too) and calendar blocks;
          // a past day or one with no hours set shows nobody as free
          const free = team.filter((t) => { const w = dayWindows(t, d.y, d.m, d.d, now); return w.state === 'open' && w.free.length > 0; });
          const off = team.filter((t) => dayWindows(t, d.y, d.m, d.d, now).state === 'off' && !list.some((b) => b.pro_id === t.id));
          return (
            <div key={d.key} className="card wday">
              <h2 className="h3" style={{ margin: 0 }}><Link href={`/business/board?day=${d.key}`}>{d.start.toLocaleDateString(L, { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric' })}</Link></h2>
              <span className="mu xs">{tr(list.length === 1 ? '{n} job' : '{n} jobs', { n: list.length })}</span>
              <ul className="wday-list">
                {list.map((b) => { const lt = lateness(b, now); const [lb, color] = STATUS[b.status] ?? [b.status, '#7A7068']; return (
                  <li key={b.id}><Link href={`/orders/${b.id}`}><b>{timeOn(b, d)}</b> · {b.pro_id ? techOf.get(b.pro_id)?.name ?? tr('a technician') : tr('Unassigned')} · {name(b)}</Link>
                    <span className="xs"> <span aria-hidden="true" style={{ color }}>●</span> {tr(lb)}{lt ? <b className="late-t"> · {tr('late')}</b> : null}</span></li>); })}
              </ul>
              {free.length > 0 && <span className="xs">{tr('Free: {names}', { names: free.map((t) => `${t.name.split(' ')[0]}${pausedOn(t, d.key) ? ` (${pauseWords(t, tr)})` : ''}`).join(', ') })}</span>}
              {off.length > 0 && <span className="mu xs">{tr('Day off: {names}', { names: off.map((t) => t.name.split(' ')[0]).join(', ') })}</span>}
            </div>);
        })}
      </div>}
    </div></section>
  );
}
