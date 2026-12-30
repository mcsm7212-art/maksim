import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import ShortSlot from '@/components/ShortSlot';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import ConfirmButton from '@/components/ConfirmButton';
import { StaysOpen } from '@/components/Fold';
import { getMe } from '@/lib/auth';
import { busyIsOld, syncBusy } from '@/lib/calendar-sync';
import { getLang, getT, titled } from '@/lib/i18n';
import { busyBlocks } from '@/lib/ics';
import { inviteEnd, myInvites } from '@/lib/job-invites';
import { requestClosing } from '@/lib/orders';
import { FORMS, nForm } from '@/lib/i18n-core';
import { callName } from '@/lib/display-name';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, dateLabel, inlineDay, inlineSlot, pacificParts, slotLabel } from '@/lib/time';
import { jobHours, visitDays } from '@/lib/visit-length';
import { waitFor } from '@/lib/wait';
import { makeFeedLink, saveBusyLink, syncNow } from './actions';

export const generateMetadata = titled('Calendar');

/** How many jobs after the seven days are named. */
const LATER = 5;

export default async function CalendarPage() {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/calendar" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('Calendar')}</h2><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/calendar');
  if (!me.pro) redirect('/account');
  const sb = await supabaseServer();
  // (a database that does not answer never looks like a free week, nor like a calendar link that was never made)
  let priv = read(await sb.from('pro_private').select('*').eq('pro_id', me.id).maybeSingle());
  // Re-read busy times when the last try is older than 30 minutes (Today does it too, behind the page).
  if (priv?.busy_ics_url && busyIsOld(priv)) {
    await syncBusy(me.id, priv.busy_ics_url);
    // a different query on purpose: the same request twice in one page render returns the first (memoized) answer
    priv = read(await sb.from('pro_private').select('pro_id, calendar_token, busy_ics_url, busy_synced_at, busy_tried_at, busy_sync_error').eq('pro_id', me.id).maybeSingle());
  }
  // The pro's week: visits from the start of today to the end of the 7th day (Bay Area days), and busy times from
  // their own calendar in the same days.
  const n = pacificParts(new Date());
  const from = atPacific(n.y, n.m, n.d, 0).toISOString(); const until = atPacific(n.y, n.m, n.d + 7, 0).toISOString();
  // (a job agreed with a colleague takes its hours too, 0097; it has its own row below, so it is not "busy in your calendar")
  const JOB = 'id, status, starts_at, hours, job_hours, address, client_name, ' + JOB_NAME_COLS;
  const [jobs, past, busy, { count }, open, ahead] = await Promise.all([
    sb.from('bookings').select(JOB)
      .eq('pro_id', me.id).in('status', ['requested', 'confirmed', 'on_the_way', 'in_progress']).gte('last_day', from).lt('starts_at', until).order('starts_at').limit(100).then(read),
    // visits of past days nobody closed (a longer job: its last day is over, 0109): they stay here until the pro says how each one went (0102)
    sb.from('bookings').select(JOB).eq('pro_id', me.id).in('status', ['confirmed', 'on_the_way']).lt('last_day', from).order('starts_at').limit(50).then(read),
    sb.from('pro_busy').select('starts_at, ends_at').eq('pro_id', me.id).eq('from_invite', false).lt('starts_at', until).gt('ends_at', from).order('starts_at').limit(1000).then(read),
    sb.from('pro_busy').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).eq('from_invite', false).gt('ends_at', new Date().toISOString()),
    myInvites().then((x) => x.open),
    sb.from('bookings').select(JOB).eq('pro_id', me.id).in('status', ['requested', 'confirmed']).gte('starts_at', until).order('starts_at').limit(LATER + 1).then(read),
  ]);
  const invites = open.filter((v) => new Date(v.startsAt) < new Date(until));
  type Item = { key: string; at: string; node: React.ReactNode };
  const dayOf = (iso: string) => { const p = pacificParts(new Date(iso)); return Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(n.y, n.m - 1, n.d)) / 864e5); };
  const clock = (iso: string) => slotLabel(iso, tr)[1];
  const STATE: Record<string, [string, string]> = { requested: ['Needs your OK', 'p'], confirmed: ['Confirmed', 'ok'], on_the_way: ['On the way', 'ok'], in_progress: ['In progress', 'ok'] };
  const days = new Map<number, Item[]>();
  const add = (d: number, it: Item) => { if (d < 0 || d > 6) return; if (!days.has(d)) days.set(d, []); days.get(d)!.push(it); };
  const firstOf = (j: any) => String(j.client_name ?? '').trim().split(/\s+/)[0];
  const nameOf = (j: any) => jobName(j, lang, tr('Estimate visit'));
  for (const j of (jobs ?? []) as any[]) {
    const first = firstOf(j); const name = nameOf(j);
    const [state, tone] = requestClosing(j) ? ['Not confirmed in time', 'n'] : STATE[j.status] ?? ['', 'n'];
    // a job of several days stands on each of its days
    const count = visitDays(jobHours(j));
    for (let i = 0; i < count; i++) add(dayOf(j.starts_at) + i, { key: `${j.id}-${i}`, at: j.starts_at, node: <Link className={`cal-row s-${j.status}`} href={`/orders/${j.id}`}>
      <span className="cal-t num">{i ? tr('Day {a} of {b}', { a: i + 1, b: count }) : clock(j.starts_at)}</span>
      <span className="cal-w"><b>{name}</b>{first && ` · ${first}`}{j.address && <span className="mu xs"> · {String(j.address).split(',').slice(-2, -1)[0]?.trim() || j.address}</span>}<ShortSlot job={j} tr={tr} totalShown={i > 0} /></span>
      <span className={`badge ${tone}`}>{tr(state)}</span></Link> });
  }
  // A time that goes over midnight stands on every day of the week it touches, "(continued)" after its first one; one that ends at midnight
  // does not touch the next day.
  const midnight = (d: number) => atPacific(n.y, n.m, n.d + d, 0).getTime();
  const daysOf = (s: number, e: number) => [0, 1, 2, 3, 4, 5, 6].filter((d) => s < midnight(d + 1) && e > midnight(d));
  /** When it ends, said on day d: "until 3:00 PM", "until 3:00 PM Wed 12/30"; at the midnight of a later day the last day it takes. */
  const ends = (e: number, d: number) => { const iso = new Date(e).toISOString();
    return e <= midnight(d + 1) ? tr('until {time}', { time: clock(iso) }) : e === midnight(dayOf(iso)) ? tr('last day: {day}', { day: inlineDay(new Date(e - 1).toISOString(), tr, lang) }) : tr('until {time}', { time: inlineSlot(iso, tr, lang) }); };
  // Jobs with a colleague: agreed ones, and invites that still wait for an answer (they take no time yet).
  for (const v of invites) {
    const yes = v.status === 'yes'; const name = callName(v.name); const s = new Date(v.startsAt).getTime(), e = inviteEnd(v).getTime();
    for (const d of daysOf(s, e)) { const on = s < midnight(d);
      add(d, { key: `i${v.id}-${d}`, at: v.startsAt, node: <Link className={`cal-row ${yes ? 's-confirmed' : 's-requested'}`} href={`/friends/job/${v.id}`}>
        <span className="cal-t num">{on ? '…' : clock(v.startsAt)}</span>
        <span className="cal-w"><b>🤝 {tr(v.mine ? 'Job with {name}' : 'Helping {name}', { name })}</b>{on && ` ${tr('(continued)')}`}<span className="mu xs"> · {ends(e, d)} · {v.city}</span></span>
        <span className={`badge ${yes ? 'ok' : 'p'}`}>{tr(yes ? 'Agreed' : v.mine ? 'No answer yet' : 'Needs your answer')}</span></Link> }); }
  }
  // Busy times of their own calendar. A long one is kept in pieces of 14 days: they are one again here, and no end is said, as another piece may follow.
  for (const b of busyBlocks(((busy ?? []) as any[]).map((x) => ({ start: new Date(x.starts_at), end: new Date(x.ends_at) })), Infinity)) {
    const s = b.start.getTime(), e = b.end.getTime(), at = b.start.toISOString(), long = e - s >= 14 * 864e5;
    for (const d of daysOf(s, e)) { const on = s < midnight(d), all = s <= midnight(d) && e >= midnight(d + 1);
      add(d, { key: `b${s}-${d}`, at, node: <div className="cal-row cal-busy">
        <span className="cal-t num">{all ? tr('All day') : on ? '…' : clock(at)}</span>
        <span className="cal-w mu">{tr('Busy in your own calendar')}{on && ` ${tr('(continued)')}`}{!long && !(all && e === midnight(d + 1)) && ` · ${ends(e, d)}`}</span></div> }); }
  }
  // What is planned after these seven days, the soonest first: a job promised for the week after next stood nowhere on this page.
  type After = { key: string; at: string; href: string; name: string; who: string; state: string; tone: string };
  const after: After[] = [
    ...((ahead ?? []) as any[]).map((j): After => ({ key: j.id, at: j.starts_at, href: `/orders/${j.id}`, name: nameOf(j), who: firstOf(j), state: STATE[j.status]?.[0] ?? '', tone: STATE[j.status]?.[1] ?? 'n' })),
    ...open.filter((v) => !invites.includes(v)).map((v): After => ({ key: `i${v.id}`, at: v.startsAt, href: `/friends/job/${v.id}`, name: `🤝 ${tr(v.mine ? 'Job with {name}' : 'Helping {name}', { name: callName(v.name) })}`, who: '',
      state: v.status === 'yes' ? 'Agreed' : v.mine ? 'No answer yet' : 'Needs your answer', tone: v.status === 'yes' ? 'ok' : 'p' })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const agreed = invites.filter((v) => v.status === 'yes' && !(v.mine && v.bookingId)).length;
  const visits = (jobs ?? []).length; const waiting = (jobs ?? []).filter((j: any) => j.status === 'requested' && !requestClosing(j)).length;
  const dayName = (d: number) => d === 0 ? tr('Today') : d === 1 ? tr('Tomorrow') : slotLabel(atPacific(n.y, n.m, n.d + d, 12).toISOString(), tr)[0];
  const shown = [0, 1, ...[2, 3, 4, 5, 6].filter((d) => days.has(d))];
  // how fresh the busy times from the pro's own calendar are
  const good = priv?.busy_synced_at as string | null | undefined;
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL || `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  const feed = priv?.calendar_token ? `${origin}/api/cal/${priv.calendar_token}.ics` : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr('Today')}</Link> · {tr('Calendar')}</div>
      <h1 className="cal-h1">{tr('Calendar')}</h1>
      <p className="mu sm" style={{ marginTop: 0 }}>{visits || agreed
        ? [`${tr('Next 7 days')}: ${nForm(visits, lang, FORMS.visits)}`, waiting ? tr('waiting for your OK: {n}', { n: waiting }) : '', agreed ? tr('jobs with colleagues: {n}', { n: agreed }) : ''].filter(Boolean).join(' · ')
        : tr('Nothing booked in the next 7 days.')}</p>
      {(past ?? []).length > 0 && <section className="card cal-day cal-past" aria-labelledby="cal-past-h">
        <h2 id="cal-past-h" className="cal-dh">{tr('The day has passed: say how it went')} <span className="mu sm">({(past ?? []).length})</span></h2>
        {((past ?? []) as any[]).map((j) => <Link key={j.id} className="cal-row s-requested" href={`/orders/${j.id}#how`}>
          <span className="cal-t num">{slotLabel(j.starts_at, tr)[0]}</span>
          <span className="cal-w"><b>{nameOf(j)}</b>{firstOf(j) && ` · ${firstOf(j)}`}<span className="mu xs"> · {clock(j.starts_at)}</span></span>
          <span className="badge p">{tr('Say how it went')}</span></Link>)}
      </section>}
      <div className="cal-week">
        {shown.map((d) => { const items = (days.get(d) ?? []).sort((a, b) => a.at.localeCompare(b.at)); return (
          <section key={d} className="card cal-day" aria-labelledby={`cal-d${d}`}>
            <h2 id={`cal-d${d}`} className="cal-dh">{dayName(d)}</h2>
            {items.length ? items.map((it) => <div key={it.key}>{it.node}</div>) : <p className="mu sm" style={{ margin: 0 }}>{tr('Nothing booked')}</p>}
          </section>); })}
        {after.length > 0 && <section className="card cal-day" aria-labelledby="cal-after">
          <h2 id="cal-after" className="cal-dh">{tr('After these 7 days')}</h2>
          {after.slice(0, LATER).map((x) => <Link key={x.key} className={`cal-row ${x.tone === 'ok' ? 's-confirmed' : 's-requested'}`} href={x.href}>
            <span className="cal-t num">{slotLabel(x.at, tr)[0]}</span>
            <span className="cal-w"><b>{x.name}</b>{x.who && ` · ${x.who}`}<span className="mu xs"> · {clock(x.at)}</span></span>
            <span className={`badge ${x.tone}`}>{tr(x.state)}</span></Link>)}
          {after.length > LATER && <Link className="sm" href="/orders">{tr('All requests')} →</Link>}
        </section>}
      </div>

      <h2 id="sync" className="cal-sync-h">{tr('Calendar sync')}</h2>
      {priv?.busy_ics_url && <div className={`card cal-fresh ${priv?.busy_sync_error ? 'bad' : ''}`} role="status">
        {priv?.busy_sync_error
          ? <><b>⚠ {tr('Busy times were not updated')}</b> <span className="mu sm">({tr('{t} ago', { t: waitFor(priv.busy_tried_at ?? priv.busy_synced_at ?? new Date().toISOString(), tr) })})</span>
              <span className="sm">{tr(priv.busy_sync_error)}</span>
              <span className="mu sm">{good ? tr('Busy times from the last good read ({t} ago) are kept, so your free times stay as they were.', { t: waitFor(good, tr) }) : tr('No busy times were read yet.')}</span></>
          : <><b>✓ {tr('Busy times from your calendar: {n}', { n: nForm(count ?? 0, lang, FORMS.busyBlocks) })}</b>
              <span className="mu sm">{good ? tr('Last updated {t} ago. It updates when you open Today or this page (every 30 minutes at most) or press Sync now.', { t: waitFor(good, tr) }) : ''}</span></>}
        <ActionForm action={syncNow}><button className="btn ghost sm">↻ {tr('Sync now')}</button></ActionForm>
      </div>}

      <div className="card formcard" style={{ marginBottom: 16 }}>
        <h3 style={{ margin: 0 }}>1. {tr('NovaFides jobs in your phone calendar')}</h3>
        <p className="mu sm" style={{ margin: 0 }}>{tr('Subscribe once: new and changed jobs appear in your Google, Apple or Outlook calendar by themselves.')} {tr('Apple Calendar checks the link about every 15 minutes; Google Calendar refreshes it only every few hours, sometimes once a day, so a new job can show up there late.')}</p>
        {feed ? <>
          <code style={{ wordBreak: 'break-all', padding: 10, border: '1px solid var(--line)', borderRadius: 10 }}>{feed}</code>
          <div className="chips"><a className="btn sm" href={feed.replace(/^https?:/, 'webcal:')}>{tr('Open in Apple Calendar')}</a>
            <a className="btn ghost sm" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feed.replace(/^https?:/, 'webcal:'))}`} target="_blank" rel="noreferrer">{tr('Add to Google Calendar')}</a></div>
          <span className="mu xs">{tr('Keep this link private: anyone who has it sees your visits without signing in: the time, the address, the client’s name and request, and the phone if they gave one.')}</span>
          <ActionForm action={makeFeedLink} okText className="list"><ConfirmButton ask={tr('Make a new link? The old one stops working at once: add the new one to your calendar again.')} className="btn ghost sm wrapbtn">{tr('Make a new link (the old one stops working)')}</ConfirmButton></ActionForm>
        </> : <ActionForm action={makeFeedLink}><button className="btn wrapbtn">{tr('Create my calendar link')}</button></ActionForm>}
      </div>

      <StaysOpen className="card formcard cal-import" open={!priv?.busy_ics_url || Boolean(priv?.busy_sync_error)}>
        <summary><h3 style={{ margin: 0, display: 'inline' }}>2. {tr('Block busy time from your own calendar')}</h3></summary>
        <p className="mu sm" style={{ margin: 0 }}>{tr('Paste the secret iCal address of your calendar. Times when you are busy there disappear from your free slots on NovaFides. We store only the times, not the titles.')}</p>
        <details className="grp"><summary>{tr('Where to find the secret address')}</summary>
          <p className="sm">{tr('Google Calendar (on a computer): Settings → your calendar → Integrate calendar → “Secret address in iCal format”.')}</p>
          <p className="sm">{tr('Apple iCloud: Calendar app → calendar info → Public Calendar → copy link.')}</p>
          <p className="sm">{tr('Outlook: Settings → Calendar → Shared calendars → Publish a calendar → ICS link.')}</p>
        </details>
        <ActionForm action={saveBusyLink} className="list" keep okText>
          <input className="inp" name="url" defaultValue={priv?.busy_ics_url ?? ''} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" aria-label={tr('Secret iCal address of your calendar')} />
          <div className="chips"><button className="btn sm">{tr('Save and sync')}</button></div>
        </ActionForm>
        {good && <span className="mu xs">{tr('Last good read')}: {dateLabel(good, lang)} {slotLabel(good, tr)[1]}</span>}
      </StaysOpen>
    </div></section>
  );
}
