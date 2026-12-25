/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import MoneyCard from './MoneyCard';
import CheckChip from './CheckChip';
import type { FirstStep } from './ProChecks';
import StepButton, { LateButton } from './StepButton';
import { serviceById } from '@/lib/catalog';
import { FORMS, nForm, svcName, type Lang, type T } from '@/lib/i18n-core';
import { HIDDEN_AMOUNT, usd } from '@/lib/money';
import { inviteEnd, invitePlace, myInvites, type InviteWith } from '@/lib/job-invites';
import { proToday, type KeptJob, type TodayJob } from '@/lib/pro-today';
import { friendAsks } from '@/lib/social';
import { pacificDayPlus, pacificToday, shortDay, slotLabel } from '@/lib/time';
import { phoneOfNotes, type OfflineDay, type OfflineJob, type OfflineToday } from '@/lib/today-offline';
import { waitFor } from '@/lib/wait';
import KeepToday from './KeepToday';
import { startChat } from '@/app/messages/actions';
import { supabaseServer } from '@/lib/supabase/server';

/** How many lines of one kind Today shows before "and n more" (a busy day stays short). */
const SHOW = 3;
const first = (name: string | null | undefined) => String(name ?? '').trim().split(/\s+/)[0] || '';
/** The client as the pro sees them on the job's page: "Ken T." */
const shortName = (name: string | null | undefined) => { const n = String(name ?? '').trim().split(/\s+/); return n[0] ? `${n[0]}${n[1] ? ` ${n[1][0]}.` : ''}` : ''; };
/** Notes kept on the phone stay short: the whole text is on the job's page. */
const NOTES_MAX = 600;

/** Today's and tomorrow's visits as the "No connection" page lists them (kept on the phone by KeepToday, package 7):
 *  each text is ready to show, in the pro's language. The job under way (on the way or started) is kept apart with its
 *  date written out, so it still shows first after midnight; the confirmed visits go under their day, with the time. */
function keptDays(kept: KeptJob[], uid: string, tr: T, lang: Lang, job: (j: KeptJob) => string): OfflineToday {
  const today = pacificToday(), tomorrow = pacificDayPlus(1);
  const days: Record<string, OfflineDay> = { [today]: { label: shortDay(today, lang), jobs: [] }, [tomorrow]: { label: shortDay(tomorrow, lang), jobs: [] } };
  const going: OfflineJob[] = [];
  const ST: Record<string, string> = { confirmed: 'Confirmed', on_the_way: 'On the way', in_progress: 'Work in progress' };
  for (const j of kept) {
    const on = j.starts_at ? pacificToday(new Date(j.starts_at)) : '';
    const under = j.status !== 'confirmed';
    if (!under && !days[on]) continue;
    const { text, tel, telText } = phoneOfNotes(j.notes);
    const row: OfflineJob = {
      id: j.id, t: !j.starts_at ? tr('Time to be agreed') : under ? `${shortDay(on, lang)} · ${slotLabel(j.starts_at, tr)[1]}` : slotLabel(j.starts_at, tr)[1],
      job: job(j), who: shortName(j.client), addr: j.address ?? '',
      notes: text.length > NOTES_MAX ? `${text.slice(0, NOTES_MAX).trimEnd()}…` : text, tel, telText, st: tr(ST[j.status] ?? ''),
    };
    if (under) going.push(row); else days[on].jobs.push(row);
  }
  return { v: 1, uid, at: Date.now(), lang, going, days, w: {
    today: tr('Today'), tomorrow: tr('Tomorrow'), call: tr('Call'), dir: tr('Directions'), none: tr('No visits today.'),
    offline: tr('You are offline. These are the visits saved on this phone, so something may have changed since.'),
    saved: tr('Saved: {t}'),
  } };
}

/**
 * The pro's day, first thing in the account (Today): the job of the moment with its one next step, then one "Do now"
 * list of everything that waits for the pro (oldest and most urgent first), then today's other visits. Numbers here are
 * the lists themselves, so they match the tabs: requests to confirm are the Requests tab's, and waiting clients are the
 * chats where the client spoke last (pro_waiting_chats, also behind the Messages tab).
 */
export default async function ProToday({ uid, tr, lang, newPro, hide, start, team }: { uid: string; tr: T; lang: Lang; newPro: boolean; hide: boolean; start?: { next: FirstStep | null; done: number; of: number };
  /** the company a technician works for: its name and a way to reach its office stay on top of Today */
  team?: { id: string; slug: string; name: string } | null }) {
  const [d, invites, asks, office] = await Promise.all([proToday(uid), myInvites().then((x) => x.open), friendAsks(),
    team ? supabaseServer().then((sb) => sb.from('company_private').select('office_phone').eq('company_id', team.id).maybeSingle()).then((r) => (r.data as any)?.office_phone ?? null) : Promise.resolve(null)]);
  const officeTel = office ? String(office).replace(/[^\d+]/g, '') : '';
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usd(n));
  const job = (j: { service_id: string | null; title?: string | null }) => j.title || svcName(serviceById(j.service_id ?? ''), lang) || tr('Estimate visit');
  const when = (iso: string | null) => (iso ? slotLabel(iso, tr).join(' · ') : tr('Time to be agreed'));

  // Jobs with a colleague (0097): the ones both said yes to stand with today's visits, and with their address among the visits
  // kept on the phone. One that belongs to a visit of mine is that visit already.
  const together = invites.filter((v) => v.status === 'yes' && !(v.mine && v.bookingId));
  const withWhom = (v: InviteWith) => tr(v.mine ? 'Job with {name}' : 'Helping {name}', { name: first(v.name) });
  const days = [pacificToday(), pacificDayPlus(1)]; const on = (v: InviteWith) => pacificToday(new Date(v.startsAt));
  // (one that began last night and still goes on is today's too: what is over is not in the list)
  const jobsToday = together.filter((v) => on(v) <= days[0]);
  const keptInvites = d.kept ? await Promise.all(together.filter((v) => on(v) <= days[1]).slice(0, 10).map(async (v): Promise<KeptJob> => { const p = await invitePlace(v.id);
    return { id: v.id, service_id: null, status: on(v) < days[0] ? 'in_progress' : 'confirmed', starts_at: v.startsAt, address: p?.address || v.city, notes: `${v.task}${!v.mine && p?.phone ? `\n📞 ${p.phone}` : ''}`, title: withWhom(v), client: v.name }; })) : [];
  const kept = d.kept && [...d.kept, ...keptInvites].sort((a, b) => String(a.starts_at ?? '').localeCompare(String(b.starts_at ?? '')));

  type Line = { key: string; href: string; kind: string; text: React.ReactNode; note?: React.ReactNode; hot?: boolean };
  type Group = { id: string; lines: Line[]; more?: [string, string] };
  // Visits of past days first (0102): the client waits for a word, and the job cannot be billed or rated before it.
  const past = [...d.unclosed.map((j) => ({ j, note: tr('The day has passed: say how it went') })), ...d.halfDone.map((j) => ({ j, note: tr('Started on another day and not marked done yet.') }))];
  const groups: Group[] = [
    { id: 'past', more: ['/orders', 'All requests'], lines: past.map(({ j, note }) => ({ key: j.id, href: `/orders/${j.id}#how`, kind: tr('Visit'), hot: true,
      text: <><b>{job(j)}</b> · {when(j.starts_at)}{first(j.client) && ` · ${first(j.client)}`}</>, note })) },
    { id: 'requests', more: ['/orders', 'All requests'], lines: d.requests.map((r) => {
      const soon = r.starts_at && new Date(r.starts_at).getTime() - Date.now() < 2 * 36e5;
      return { key: r.id, href: `/orders/${r.id}`, kind: tr('Visit request'), hot: Boolean(soon),
        text: <><b>{job(r)}</b> · {when(r.starts_at)}{first(r.client) && ` · ${first(r.client)}`}</>,
        note: `${soon ? tr('Needs your OK: starts in less than 2 hours') : tr('Needs your OK')} · ${tr('waiting {t}', { t: waitFor(r.asked_at ?? r.created_at, tr) })}` };
    }) },
    // a colleague asks me to help: they wait for my answer; and mine that nobody answered, one day before the job
    { id: 'invites', more: ['/friends?tab=friends#jobs', 'All job invites'], lines: invites.filter((v) => v.status === 'asked' && (!v.mine || new Date(v.startsAt).getTime() - Date.now() < 864e5)).map((v) => ({ key: v.id, href: `/friends/job/${v.id}`, kind: tr('Job invite'),
      hot: new Date(v.startsAt).getTime() - Date.now() < 864e5,
      text: <><b>{v.mine ? tr('{name} has not answered your invite', { name: first(v.name) }) : tr('{name} invites you to a job', { name: first(v.name) })}</b> · {when(v.startsAt)}</>,
      note: v.mine ? tr('Write, call or invite somebody else') : `${tr('Needs your answer')} · ${tr('waiting {t}', { t: waitFor(v.createdAt, tr) })}` })) },
    { id: 'waiting', more: ['/messages', 'All messages'], lines: d.waiting.map((w) => ({ key: w.conversation_id, href: `/messages/${w.conversation_id}`, kind: tr('Chat'),
      hot: Date.now() - new Date(w.since).getTime() > 36e5,
      text: <>{tr('{name} is waiting for your reply', { name: first(w.client_name) || tr('A client') })}</>,
      note: `${tr('waiting {t}', { t: waitFor(w.since, tr) })}${w.quiet ? ` · 🔕 ${tr('while paused')}` : ''}` })) },
    // what the reminders did so far, so the pro decides whether to remind now (on the invoice's page)
    { id: 'overdue', lines: d.overdue.map((v) => ({ key: v.id, href: `/invoice/${v.id}#reminders`, kind: tr('Invoice'), hot: true,
      text: <>{tr('Invoice')} {v.number} · {amt(v.total)}{first(v.client) && ` · ${first(v.client)}`}</>,
      note: `${nForm(v.late, lang, FORMS.late)} · ${v.auto_remind === false ? `🔕 ${tr('reminders off')}` : v.reminders ? nForm(v.reminders, lang, FORMS.reminders) : tr('no reminder sent yet')}` })) },
    { id: 'claimed', lines: d.claimed.map((v) => ({ key: v.id, href: `/invoice/${v.id}`, kind: tr('Invoice'), hot: true,
      text: <>{tr('Invoice')} {v.number} · {amt(v.total)}: {tr('the client says it is paid')}</>, note: tr('Check and mark it paid') })) },
    { id: 'invoice', more: ['/orders', 'All requests'], lines: d.toInvoice.map((b: any) => ({ key: b.id, href: `/orders/${b.id}#invoice`, kind: tr('To invoice'),
      text: <><b>{job({ service_id: b.service_id, title: b.quote?.title ?? b.photo?.title })}</b> · {tr('done')} {slotLabel(b.done_at, tr)[0]}</>, note: tr('Create invoice') })) },
    { id: 'reviews', more: ['/account/reviews', 'All reviews'], lines: d.reviews.map((r: any) => ({ key: r.id, href: `/account/reviews#r-${r.id}`, kind: tr('Review'),
      text: <>{tr('Review from {name}', { name: first(r.author_name) || tr('a client') })}{r.overall ? ` · ${'★'.repeat(Math.round(r.overall))}` : ''}</>, note: tr('Reply…') })) },
    { id: 'quotes', more: ['/messages', 'All messages'], lines: d.quotes.map((q) => ({ key: q.id, href: `/messages/${q.conversation_id}`, kind: tr('Quote'),
      text: <>“{q.title}” · {amt(q.total)}</>, note: tr('no answer yet · {t}', { t: waitFor(q.created_at, tr) }) })) },
    // last: it holds nobody's work up
    { id: 'friends', more: ['/friends?tab=friends', 'All friend requests'], lines: asks.map((a) => ({ key: a.id, href: `/friends?tab=friends#r-${a.id}`, kind: tr('Friend request'),
      text: <b>{tr('{a} wants to add you as a friend.', { a: a.name })}</b>, note: tr('waiting {t}', { t: waitFor(a.since, tr) }) })) },
  ];
  const total = groups.reduce((n, g) => n + g.lines.length, 0);
  const cur = d.current;

  return <>
    {kept && <KeepToday snap={keptDays(kept, uid, tr, lang, job)} />}
    {team && <div className="card office-bar">
      <span><span className="mu xs">{tr('Your company')}</span><br /><b>{team.name}</b> <span className="mu xs">· {tr('the office gives you visits and decides about them')}</span></span>
      <span className="chips">
        {officeTel.replace(/\D/g, '').length >= 7 && <a className="btn ghost sm" href={`tel:${officeTel}`}>📞 {tr('Call the office')}</a>}
        <form action={startChat}><input type="hidden" name="company" value={team.slug} /><button className="btn ghost sm">💬 {tr('Write to the office')}</button></form>
      </span>
    </div>}
    {cur && <NowJob j={cur} tr={tr} job={job(cur)} me={d.me} />}
    {!cur && d.next && <Link className="card today-next" href={`/orders/${d.next.id}`}>{tr('Next visit')}: <b>{when(d.next.starts_at)}</b> · {job(d.next)}{first(d.next.client) && ` · ${first(d.next.client)}`}</Link>}

    <div className="today-cols">
    <section className="card do-now" aria-labelledby="do-now-h">
      <h2 id="do-now-h" className="do-h">{tr('Do now')} {total > 0 && <span className="do-n">{total}</span>}</h2>
      {total > 0 ? <ul className="do-list">
        {groups.flatMap((g) => [
          ...g.lines.slice(0, SHOW).map((l) => <li key={`${g.id}-${l.key}`}><Link href={l.href} className={l.hot ? 'hot' : undefined}>
            <span className="do-t">{l.text}</span><span className="do-s"><span className="do-k">{l.kind}</span>{l.note && <> · <span className="do-w">{l.note}</span></>}</span></Link></li>),
          ...(g.lines.length > SHOW ? [<li key={`${g.id}-more`} className="do-more">{g.more
            ? <Link href={g.more[0]}>{tr('and {n} more', { n: g.lines.length - SHOW })} · {tr(g.more[1])} →</Link>
            : <span className="mu sm">{tr('and {n} more', { n: g.lines.length - SHOW })}</span>}</li>] : []),
        ])}
      </ul>
        : newPro && start ? <div className="do-empty do-start">
            <p className="sm" style={{ margin: 0 }}>{tr('New requests, messages and quotes will show up here. Clients find a full profile first.')}</p>
            {/* the one next step, on the first screen, and how far the start is */}
            {start.next && <p className="do-next" style={{ margin: 0 }}>{tr('Next step')}: {start.next.open
              ? <CheckChip target={start.next.open} className="lnk">{tr(start.next.what)}</CheckChip>
              : <Link href={start.next.href}>{tr(start.next.what)}</Link>} <span className="mu xs">· {tr(start.next.gives)}</span></p>}
            <Link className="sm" href="#first-steps">{tr('First steps: {a} of {b} done', { a: start.done, b: start.of })} →</Link>
          </div>
        : <p className="sm do-empty">{tr(newPro ? 'New requests, messages and quotes will show up here. Start with the steps below: clients find a full profile first.' : 'Nothing waits for you right now. New requests and messages show up here.')}{' '}
          <Link href={newPro ? '#first-steps' : '/account/calendar'}>{tr(newPro ? 'First steps' : 'See your visits')} →</Link></p>}
    </section>

    {(d.visits.length > 0 || jobsToday.length > 0 || (cur && d.next) || d.owedCount > 0 || d.paid7.count > 0) && <div className="today-side">
    {(d.visits.length > 0 || jobsToday.length > 0 || (cur && d.next)) && <section className="card today-visits" aria-labelledby="visits-h">
      {/* the number is the list under it: the job of the moment stands above, and is not counted here again */}
      <h2 id="visits-h" className="do-h">{d.visits.length + jobsToday.length > 0 ? <>{tr(d.currentToday ? 'More visits today' : 'Visits today')} <span className="mu sm">({d.visits.length + jobsToday.length})</span></> : tr(d.currentToday ? 'No more visits today' : 'No visits today')}</h2>
      {d.visits.length > 0 && <ul className="today-list">{d.visits.slice(0, SHOW).map((v) => (
        <li key={v.id}><Link href={`/orders/${v.id}`}><span className="num">{v.starts_at ? slotLabel(v.starts_at, tr)[1] : ''}</span>
          <span>{job(v)}</span><span className="mu">{first(v.client)}</span></Link></li>))}</ul>}
      {jobsToday.length > 0 && <ul className="today-list">{jobsToday.slice(0, SHOW).map((v) => (
        <li key={v.id}><Link href={`/friends/job/${v.id}`}><span className="num">{on(v) < days[0] ? tr('until {time}', { time: slotLabel(inviteEnd(v).toISOString(), tr)[1] }) : slotLabel(v.startsAt, tr)[1]}</span>
          <span>🤝 {withWhom(v)}</span><span className="mu">{v.city}</span></Link></li>))}</ul>}
      {d.visits.length > SHOW && <Link className="sm" href="/account/calendar">{tr('See all ({n})', { n: d.visits.length })} →</Link>}
      {d.next && <Link className="today-next" href={`/orders/${d.next.id}`}>{tr('Next visit')}: <b>{when(d.next.starts_at)}</b> · {job(d.next)}</Link>}
    </section>}
    <MoneyCard d={d} tr={tr} lang={lang} hide={hide} />
    </div>}
    </div>
  </>;
}

/** The job of the moment: where and when, and its one next step as a big button (the other steps are on its page);
 *  "On my way" asks the minutes and shows the client's note first, and each step waits for Undo before it is sent. */
function NowJob({ j, tr, job, me }: { j: TodayJob; tr: T; job: string; me: string }) {
  const step: Record<string, [string, string, string]> = {
    confirmed: ['on_the_way', 'On my way', 'Next visit today'],
    on_the_way: ['in_progress', 'Start work', 'On the way'],
    in_progress: ['done', 'Job done', 'Work in progress'],
  };
  const [to, label, head] = step[j.status] ?? ['', '', ''];
  const started = j.status === 'in_progress' && j.starts_at && new Date(j.starts_at).getTime() < Date.now() - 864e5;
  return (
    <section className={`card now-job s-${j.status}`} aria-labelledby="now-h">
      <div className="now-top"><span className="now-k">{tr(head)}</span>{j.starts_at && <span className="num">{slotLabel(j.starts_at, tr).join(' · ')}</span>}</div>
      <h2 id="now-h">{job}</h2>
      <p className="mu sm" style={{ margin: 0 }}>{[first(j.client), j.address].filter(Boolean).join(' · ')}</p>
      {started && <p className="note sm" style={{ margin: 0 }}>{tr('Started on another day and not marked done yet.')}</p>}
      {/* the client was told that the price comes in a quote before the work: said here while there is still time to send it */}
      {j.unpriced && j.status !== 'in_progress' && <p className="mu sm" style={{ margin: 0 }}>{tr('No price agreed yet: send a quote.')}</p>}
      <div className="now-acts">
        {to && <div className="now-step"><StepButton key={`${j.id}-${j.status}`} id={j.id} to={to as 'on_the_way' | 'in_progress' | 'done'} label={tr(label)} me={me} /></div>}
        <Link className="btn ghost" href={`/orders/${j.id}`}>{tr('Open job')} →</Link>
      </div>
      {/* on the way there: the free maps link and "Running late" (not once the work has started) */}
      {j.status !== 'in_progress' && <div className="chips now-tools">
        {j.address && <a className="btn ghost sm" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(j.address)}`} target="_blank" rel="noopener noreferrer">🗺 {tr('Directions')}</a>}
        <LateButton key={`${j.id}-${j.starts_at}`} id={j.id} base={j.eta_at ?? j.starts_at} me={me} />
      </div>}
    </section>
  );
}
