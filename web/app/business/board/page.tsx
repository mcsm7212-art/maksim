import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { redirect } from 'next/navigation';
import { setStatus } from '@/app/account/actions';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, pacificParts, prefLabel, slotLabel } from '@/lib/time';
import { assignOptions, clientPhone, dayWindows, lateness, milesTo, quickSlots, teamPlan, timing, type PlanTech } from '@/lib/office';
import { tooEarly, visitUnclosed } from '@/lib/orders';
import AssignForm from '@/components/AssignForm';
import AutoRefresh from '@/components/AutoRefresh';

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

export default async function Board({ searchParams }: { searchParams: Promise<{ day?: string; view?: string; error?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  const svc = (id: string | null) => svcName(serviceById(id ?? ''), lang) || tr('Estimate visit');
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Day board")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const sp = await searchParams; const me = await getMe(); const dayQ = sp.day && KEY.test(sp.day) ? sp.day : undefined;
  const week = sp.view === 'week';
  // A link to one day (from an email or a bookmark) opens that day after sign-in too.
  if (!me) redirect(`/login?next=${encodeURIComponent(`/business/board${dayQ || week ? `?${[dayQ ? `day=${dayQ}` : '', week ? 'view=week' : ''].filter(Boolean).join('&')}` : ''}`)}`);
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/join/company'); }
  const r = dayRange(dayQ, week ? 7 : 1);
  const here = `/business/board?${dayQ ? `day=${dayQ}&` : ''}${week ? 'view=week' : ''}`.replace(/[?&]$/, '');
  const sb = await supabaseServer();
  const now = Date.now();
  const L = lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US';
  const [{ data: day }, { data: queue }, { data: waiting }, { data: reqRows }] = await Promise.all([
    sb.from('bookings').select('*, client_name, client:profiles!bookings_client_id_fkey(full_name, phone)').eq('company_id', co.id)
      .gte('starts_at', r.start.toISOString()).lt('starts_at', r.end.toISOString()).neq('status', 'cancelled').order('starts_at').limit(1000),
    week ? Promise.resolve({ data: [] as any[] }) : sb.from('bookings').select('*, client_name').eq('company_id', co.id).in('status', ['assigning', 'requested']).is('pro_id', null).order('created_at'),
    // A job from an accepted quote waits for the client to pick the time and address: it has no time, so no day shows it.
    week ? Promise.resolve({ data: [] as any[] }) : sb.from('bookings').select('id, service_id, client_name, pro:pros!bookings_pro_id_fkey(display_name)').eq('company_id', co.id).eq('status', 'needs_time').order('created_at'),
    sb.from('office_requests').select('booking_id, kind').eq('company_id', co.id).is('closed_at', null),
  ]);
  const jobs = (day ?? []) as any[];
  // Everyone with a visit on the board has a column, also a technician who left the team during a visit (it stays theirs).
  const plan = await teamPlan(sb, co.id, new Date(Math.min(r.start.getTime(), now) - 864e5), new Date(Math.max(r.end.getTime(), now + 8 * 864e5)),
    jobs.map((b) => b.pro_id).filter(Boolean));
  const techOf = new Map<string, PlanTech>(plan.map((t) => [t.id, t]));
  const people = plan.filter((t) => (t.onTeam && t.status !== 'suspended') || jobs.some((b) => b.pro_id === t.id));
  const asks = (reqRows ?? []) as { booking_id: string; kind: string }[];
  const clock = (iso: string) => slotLabel(iso, tr)[1];
  const span = ([a, b]: [number, number]) => `${clock(new Date(a).toISOString())}–${clock(new Date(b).toISOString())}`;
  const online = (t: PlanTech) => t.online;

  // Every bill of a job that has one (a second bill after a void one, a bill for extra work): each opens.
  const billable = jobs.filter((b) => ['in_progress', 'done'].includes(b.status)).map((b) => b.id);
  const { data: invs } = billable.length ? await sb.from('invoices').select('id, number, status, booking_id, created_at').in('booking_id', billable).neq('status', 'void').order('created_at') : { data: [] as any[] };
  const invsOf = (bid: string) => ((invs ?? []) as any[]).filter((x) => x.booking_id === bid);
  const INV: Record<string, string> = { draft: 'Draft', sent: 'Awaiting payment', paid: 'Paid' };
  const nowLocal = (() => { const p = pacificParts(new Date()); const pad = (n: number) => String(n).padStart(2, '0'); return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}`; })();
  const slots = quickSlots(tr, clock);
  const words = { visit: tr('{name} already has a visit at that time.'), calendar: tr('{name} is busy at that time in their own calendar.'), off: tr('{name} does not work that day.'), hours: tr('That time is outside the hours of {name}.'), pick: tr('Ready times') };

  /** The office gives the visit to a technician, or another one, with the same form as on the office page. */
  const assignBox = (b: any) => {
    const tm = timing(b, now);
    const asked = asks.some((q) => q.booking_id === b.id && q.kind === 'other_tech');
    const proposal = Boolean(b.pro_id) && tm.byClient && !asked;
    const timeMode = tm.clientPicks || proposal ? 'none' : tm.askTime || tm.passed || tm.late ? 'required' : 'optional';
    // keyed by the technician and time: a change by someone else starts the form again (see the office page)
    return <AssignForm key={`${b.pro_id ?? ''}|${b.starts_at ?? ''}`} id={b.id} seen={b.starts_at ?? null} shown={b.pro_id ?? ''} techs={assignOptions(plan, b, tr, timeMode !== 'none' && !asked)} back={here}
      label={tr(b.pro_id ? (proposal ? 'Propose another technician' : 'Technician (keep or change)') : 'Assign technician')} choose={tr('Choose…')} time={timeMode}
      timeLabel={tr(tm.passed ? 'New arrival time (the old one has passed)' : tm.late ? 'New arrival time (agreed with the client)' : tm.askTime ? 'Arrival time' : 'New arrival time (empty keeps the time)')}
      min={nowLocal} slots={tm.clientPicks ? [] : slots} at={b.starts_at ? new Date(b.starts_at).getTime() : null} button={tr(proposal ? 'Send proposal' : 'Save')} words={words} />;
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
        <div className="bjob-top"><b className="sm">{b.starts_at ? clock(b.starts_at) : tr('No time yet')}</b><span className="xs"><span aria-hidden="true" style={{ color }}>● </span>{tr(label)}</span></div>
        <Link className="sm" href={`/orders/${b.id}`}>{svc(b.service_id)}</Link>
        <span className="mu xs">{b.address}{b.client?.full_name || b.client_name ? ` · ${b.client?.full_name || b.client_name}` : ''}{ph.tel ? <> · <a href={`tel:${ph.tel}`}>📞 {ph.text}</a></> : null}</span>
        {/* where the visit is now: set off, at work, finished (from the technician's own buttons) */}
        {b.status === 'on_the_way' && <span className="xs">🚗 {tr('On the way since {t}', { t: b.on_way_at ? clock(b.on_way_at) : '—' })}{b.eta_at ? ` · ${tr('arrives around {t}', { t: clock(b.eta_at) })}` : ''}</span>}
        {b.status === 'in_progress' && <span className="xs">🔧 {tr('Working since {t}', { t: b.started_at ? clock(b.started_at) : '—' })}</span>}
        {b.status === 'done' && b.done_at && <span className="xs">✓ {tr('Done at {t}', { t: clock(b.done_at) })}</span>}
        {late === 'not_set_off' && <span className="xs late-t">⚠ {tr('Not on the way yet: the visit was at {t}', { t: clock(b.starts_at) })}</span>}
        {late === 'overdue' && <span className="xs late-t">⚠ {tr('The arrival time {t} has passed', { t: clock(b.eta_at) })}</span>}
        {late === 'eta_late' && <span className="xs late-t">⚠ {tr('Arrives about {n} min after the visit time', { n: Math.round((new Date(b.eta_at).getTime() - new Date(b.starts_at).getTime()) / 6e4) })}</span>}
        {b.status === 'confirmed' && b.chosen_by === 'office' && <span className="mu xs">{b.tech_seen_at ? `👁 ${tr('Seen at {t}', { t: clock(b.tech_seen_at) })}` : `○ ${tr('Not opened yet')}`}</span>}
        {/* straight-line miles by the job's ZIP code or city: from the phone's live place, else from where they work */}
        {mi != null && <span className="mu xs">📍 {tr(tech?.pointKind === 'live' ? 'about {n} mi from the job now' : 'works about {n} mi from the job', { n: mi })}</span>}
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

  /** A technician's day in words: day off, the free windows within their hours, or no hours set. */
  const dayWords = (t: PlanTech, y: number, m: number, d: number, n: number) => {
    const w = dayWindows(t, y, m, d);
    if (w.state === 'off') return n ? tr('Works outside their usual days') : tr('Day off');
    if (w.state === 'unknown') return tr('No working hours set');
    const free = w.free.map(span).join(', ');
    return `${free ? tr('Free {t}', { t: free }) : tr('No free time left')}${w.blocked ? ` · ${tr('busy in their own calendar part of the day')}` : ''}`;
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
      {sp.error && <div className="err" role="alert">{tr(sp.error)}</div>}
      <p className="mu sm" style={{ marginTop: 0 }}>{tr(jobs.length === 1 ? '{n} job' : '{n} jobs', { n: jobs.length })} · {tr('{a} of {b} technicians online', { a: people.filter((t) => t.onTeam && online(t)).length, b: people.filter((t) => t.onTeam).length })}{late.length ? <> · <b className="late-t">{tr('Late now: {n}', { n: late.length })}</b></> : null} · {tr('updates every 30 seconds')}</p>

      {!week && (queue ?? []).filter((b: any) => !b.starts_at || (new Date(b.starts_at) >= r.start && new Date(b.starts_at) < r.end)).length > 0 && <div className="card formcard" style={{ borderColor: '#F0A04B', marginBottom: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tr('Waiting for a technician')}</h2>
        {(queue ?? []).filter((b: any) => !b.starts_at || (new Date(b.starts_at) >= r.start && new Date(b.starts_at) < r.end)).map((b: any) => (
          <div key={b.id} className="list" style={{ borderTop: '1px solid var(--line)', paddingTop: 10, gap: 6 }}>
            <span className="sm"><Link href={`/orders/${b.id}`}>{svc(b.service_id)}</Link>{b.address ? ` · ${b.address}` : ''}<br /><span className="mu xs">{b.client_name || tr('Client')} · {timing(b, now).clientPicks ? tr('The client picks the time and address') : b.starts_at ? `${tr("Client's time")}: ${slotLabel(b.starts_at, tr).join(' · ')}` : `${tr('Preferred')}: ${prefLabel(b.day_pref, b.created_at, tr)}`}</span></span>
            {assignBox(b)}
          </div>
        ))}
      </div>}

      {!week && (waiting ?? []).length > 0 && <div className="card formcard" style={{ marginBottom: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tr('Waiting for the client to pick a time')} ({(waiting ?? []).length})</h2>
        {(waiting ?? []).map((b: any) => (
          <span key={b.id} className="sm" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}><Link href={`/orders/${b.id}`}>{svc(b.service_id)}</Link> · {b.pro?.display_name ?? tr('Unassigned')}<br />
            <span className="mu xs">{b.client_name || tr('Client')}</span></span>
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
            {t.onTeam && t.status !== 'verified' && <span className="badge p">{tr('Not checked yet: no visits until the check')}</span>}
            <p className="mu xs" style={{ margin: '0 0 8px' }}>{dayWords(t, r.y, r.m, r.d, mine.length)}</p>
            <div className="list" style={{ gap: 8 }}>{mine.map((b) => <Job key={b.id} b={b} />)}{!mine.length && <div className="mu xs bcol-empty">{tr('No visits this day')}</div>}</div>
          </div>); })}
        {!people.length && <div className="card empty">{tr("No verified technicians yet. Invite them from the Business page.")}</div>}
      </div>}

      {week && <div className="week">
        {Array.from({ length: 7 }, (_, i) => r.dayAt(i)).map((d) => {
          const list = jobs.filter((b) => { const t = new Date(b.starts_at).getTime(); return t >= d.start.getTime() && t < d.end.getTime(); });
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
                  <li key={b.id}><Link href={`/orders/${b.id}`}><b>{clock(b.starts_at)}</b> · {b.pro_id ? techOf.get(b.pro_id)?.name ?? tr('a technician') : tr('Unassigned')} · {svc(b.service_id)}</Link>
                    <span className="xs"> <span aria-hidden="true" style={{ color }}>●</span> {tr(lb)}{lt ? <b className="late-t"> · {tr('late')}</b> : null}</span></li>); })}
              </ul>
              {free.length > 0 && <span className="xs">{tr('Free: {names}', { names: free.map((t) => t.name.split(' ')[0]).join(', ') })}</span>}
              {off.length > 0 && <span className="mu xs">{tr('Day off: {names}', { names: off.map((t) => t.name.split(' ')[0]).join(', ') })}</span>}
            </div>);
        })}
      </div>}
    </div></section>
  );
}
