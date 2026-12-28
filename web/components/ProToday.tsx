/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import ShortSlot from '@/components/ShortSlot';
import MoneyCard from './MoneyCard';
import CheckChip from './CheckChip';
import { firstSteps } from './ProChecks';
import StepButton, { LateButton } from './StepButton';
import { serviceById } from '@/lib/catalog';
import { FORMS, nForm, svcName, type Lang, type T } from '@/lib/i18n-core';
import { HIDDEN_AMOUNT, usd, usdShort } from '@/lib/money';
import { askedPrice, ownUnit, stepAsk } from '@/lib/order-price';
import { lateWords } from '@/lib/invoices';
import { inviteEnd, invitePlace, myInvites, type InviteWith } from '@/lib/job-invites';
import { jobWords } from '@/lib/job-name';
import { noteHref } from '@/lib/notes-seen';
import { ANSWER_HOURS } from '@/lib/orders';
import { jobHours } from '@/lib/visit-length';
import { dayOfVisit, visitDays } from '@/lib/office-free';
import { ownTitle, proReady, proToday, type KeptJob, type TodayJob } from '@/lib/pro-today';
import { extra } from '@/lib/read';
import { frameText, notesText } from '@/lib/request-frame';
import AutoRefresh from './AutoRefresh';
import { firstShown, nameForms, nameInText } from '@/lib/shown-name';
import { friendAsks } from '@/lib/social';
import { inlineDay, pacificDayPlus, pacificToday, shortDay, slotLabel } from '@/lib/time';
import { phoneOfNotes, type OfflineDay, type OfflineJob, type OfflineToday } from '@/lib/today-offline';
import { waitFor } from '@/lib/wait';
import KeepToday from './KeepToday';
import Press from './Press';
import WaitConfirm, { WaitSaid } from './WaitConfirm';
import { openChat } from '@/app/messages/actions';
import { supabaseServer } from '@/lib/supabase/server';
import { textLang } from '@/lib/text-lang';

/** How many lines of one kind Today shows before "and n more" (a busy day stays short); of the people who wait, all kinds
 *  together, a few more. */
const SHOW = 3, SHOW_WAIT = 5;
/** The client as the pro sees them on the job's page: "Ken T." */
const shortName = (name: string | null | undefined, tr: T) => { const whole = firstShown(name, tr), n = String(name ?? '').trim().split(/\s+/); return whole.includes(' ') ? whole : n[0] ? `${n[0]}${n[1] ? ` ${n[1][0]}.` : ''}` : ''; };
/** A request that closes within this time (milliseconds) goes first and says when. */
const CLOSES_SOON = 3 * 36e5;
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
    // a job of several days stands under each of its days that is kept, the later ones as "Day 2 of 3" (0109)
    const nth = (day: string) => { const [y, m, d] = day.split('-').map(Number); return j.starts_at ? dayOfVisit(j.starts_at, jobHours(j), y, m, d) : 0; };
    const stands = under ? [] : [today, tomorrow].filter((d) => nth(d) > 0);
    if (!under && !stands.length) continue;
    const { text: said, tel, telText } = phoneOfNotes(j.notes), text = notesText(said, tr, lang);
    const row = (t: string): OfflineJob => ({
      id: j.id, t, job: job(j), who: shortName(j.client, tr), addr: j.address ?? '',
      notes: text.length > NOTES_MAX ? `${text.slice(0, NOTES_MAX).trimEnd()}…` : text, tel, telText, st: tr(ST[j.status] ?? ''),
    });
    if (under) going.push(row(j.starts_at ? `${shortDay(on, lang)} · ${slotLabel(j.starts_at, tr)[1]}` : tr('Time to be agreed')));
    else for (const d of stands) days[d].jobs.push(row(nth(d) > 1 ? tr('Day {a} of {b}', { a: nth(d), b: visitDays(jobHours(j)) }) : slotLabel(j.starts_at!, tr)[1]));
  }
  return { v: 1, uid, at: Date.now(), lang, going, days, w: {
    today: tr('Today'), tomorrow: tr('Tomorrow'), call: tr('Call'), dir: tr('Directions'), none: tr('No visits today.'),
    offline: tr('You are offline. These are the visits saved on this phone, so something may have changed since.'),
    saved: tr('Saved: {t}'),
  } };
}

/**
 * The pro's day, first thing in the account (Today): "Waiting for you", the people who wait for this pro's word (requests to
 * confirm, calls to make, chats to answer) in one list with one next action each; the job of the moment with its next step;
 * then "Do now", the rest of the pro's own work; then today's other visits. Numbers here are the lists themselves, so they
 * match the tabs: requests to confirm are the Requests tab's, and waiting clients are the chats where the client spoke last
 * (pro_waiting_chats, also behind the Messages tab).
 */
export default async function ProToday({ uid, tr, lang, newPro, hide, team, calendar }: { uid: string; tr: T; lang: Lang; newPro: boolean; hide: boolean;
  /** the pro's own calendar cannot be read since then (syncBusyLater); null: nothing to say */ calendar?: { good: string | null } | null;
  /** the company a technician works for: its name and a way to reach its office stay on top of Today */
  team?: { id: string; slug: string; name: string } | null }) {
  const [d, ready, invites, asks, office] = await Promise.all([proToday(uid), proReady(uid), myInvites().then((x) => x.open), friendAsks(),
    team ? supabaseServer().then((sb) => sb.from('company_private').select('office_phone').eq('company_id', team.id).maybeSingle()).then((r) => extra<any>(r)?.office_phone ?? null) : Promise.resolve(null)]);
  const first = (name: string | null | undefined) => firstShown(name, tr);
  const officeTel = office ? String(office).replace(/[^\d+]/g, '') : '';
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usd(n));
  const job = (j: { service_id: string | null; title?: string | null }) => jobWords(j.title ?? '', lang) || svcName(serviceById(j.service_id ?? ''), lang) || tr('Estimate visit');
  const when = (iso: string | null) => (iso ? slotLabel(iso, tr).map((x) => x.replace(/ /g, '\u00a0')).join(' · ') : tr('Time to be agreed')); // "10:00 AM" is never torn in two

  // Jobs with a colleague (0097): the ones both said yes to stand with today's visits, and with their address among the visits
  // kept on the phone. One that belongs to a visit of mine is that visit already.
  const together = invites.filter((v) => v.status === 'yes' && !(v.mine && v.bookingId));
  const withWhom = (v: InviteWith) => tr(v.mine ? 'Job with {name}' : 'Helping {name}', { name: first(v.name) });
  const days = [pacificToday(), pacificDayPlus(1)]; const on = (v: InviteWith) => pacificToday(new Date(v.startsAt));
  // (one that began last night and still goes on is today's too: what is over is not in the list)
  const jobsToday = together.filter((v) => on(v) <= days[0]);
  // The next job after today, whichever comes first: a visit of mine, or one promised to a colleague.
  const mate = together.find((v) => on(v) > days[0]);
  const ahead = mate && (!d.next?.starts_at || Date.parse(mate.startsAt) < Date.parse(d.next.starts_at)) ? { href: `/friends/job/${mate.id}`, label: 'Next job', at: mate.startsAt as string | null, what: `🤝 ${withWhom(mate)}`, who: '' }
    : d.next && { href: `/orders/${d.next.id}`, label: 'Next visit', at: d.next.starts_at, what: job(d.next), who: first(d.next.client) };
  const keptInvites = d.kept ? await Promise.all(together.filter((v) => on(v) <= days[1]).slice(0, 10).map(async (v): Promise<KeptJob> => { const p = await invitePlace(v.id);
    return { id: v.id, service_id: null, status: on(v) < days[0] ? 'in_progress' : 'confirmed', starts_at: v.startsAt, address: p?.address || v.city, notes: `${v.task}${!v.mine && p?.phone ? `\n📞 ${p.phone}` : ''}`, title: withWhom(v), client: v.name }; })) : [];
  const kept = d.kept && [...d.kept, ...keptInvites].sort((a, b) => String(a.starts_at ?? '').localeCompare(String(b.starts_at ?? '')));

  // Who waits for a word from this pro, in one order: a request that closes soon, then whoever waits longest. A chat with an
  // unanswered call-back request stands here once, as a call.
  type Wait = { key: string; href: string; kind: string; text: React.ReactNode; notes: (string | false)[]; since: string; closes?: number; act: React.ReactNode; call?: boolean };
  const part = (body: string, label: string) => frameText(body, tr, lang).split('\n').find((l) => l.startsWith(`${tr(label)}: `))?.slice(tr(label).length + 2).trim() ?? '';
  const waits: Wait[] = [
    ...d.requests.map((r): Wait => {
      const left = r.starts_at ? new Date(r.starts_at).getTime() - 36e5 - Date.now() : Infinity; // it closes an hour before the visit (requestClosing)
      return { key: r.id, href: `/orders/${r.id}`, kind: tr('Visit request'), since: r.asked_at ?? r.created_at, closes: left < CLOSES_SOON ? left : undefined,
        text: <><b>{job(r)}</b>{` · ${[when(r.starts_at), first(r.client), r.address].filter(Boolean).join(' · ')}`.replace(/ · /g, '\u00a0· ')}</>, notes: [left < CLOSES_SOON && tr(r.quote_id ? 'confirm within {t}' : 'closes in {t}', { t: waitFor(new Date().toISOString(), tr, Date.now() + left) }), r.busy && `⚠ ${tr('Busy in your own calendar')}`],
        act: <WaitConfirm id={r.id} at={r.starts_at} pro={uid} what={`${job(r)} · ${when(r.starts_at)}`} /> };
    }),
    // a client reported a problem: my answer has 48 hours (/rules), whatever became of the job
    ...d.reports.map((r): Wait => {
      const left = new Date(r.created_at).getTime() + ANSWER_HOURS * 36e5 - Date.now(), href = `/orders/${r.booking_id}#problem-${r.id}`, name = job({ service_id: r.booking.service_id ?? null, title: ownTitle(r.booking) }), who = first(r.booking.client_name);
      return { key: r.id, href, kind: tr('Problem on a job'), since: r.created_at, text: <><b>{name}</b>{who && ` · ${who}`}</>,
        notes: [left > 0 ? tr('answer within {t}', { t: waitFor(new Date().toISOString(), tr, Date.now() + left) }) : tr('the 48 hours have passed')],
        act: <Link className="btn sm" href={href} aria-label={`${tr('Answer')}: ${name}`}>{tr('Answer')}</Link> };
    }),
    ...d.waiting.map((w): Wait => {
      const who = first(w.client_name) || tr('A client'), a = w.ask, quiet = w.quiet && `🔕 ${tr('while paused')}`, href = `/messages/${w.conversation_id}`;
      if (!a?.call) return { key: w.conversation_id, href, kind: tr(a ? 'Estimate request' : 'Chat'), since: w.since, text: tr('{name} is waiting for your reply', { name: who }), notes: [quiet],
        act: <Link className="btn sm" href={href} aria-label={`${tr('Answer')}: ${who}`}>{tr('Answer')}</Link> };
      const phone = part(a.body, 'Phone'), problem = part(a.body, 'Problem');
      return { key: w.conversation_id, href, kind: tr('Call-back request'), since: a.at, call: true, notes: [part(a.body, 'When'), quiet],
        text: <><b>{who}</b> · <span className="num">{phone}</span>{problem && <> · <span lang={textLang(problem)}>{problem.length > 60 ? `${problem.slice(0, 60).trimEnd()}…` : problem}</span></>}</>,
        act: <a className="btn sm" href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`${tr('Call')}: ${who}, ${phone}`}>{tr('Call')}</a> };
    }),
  ].sort((a, b) => (a.closes ?? Infinity) - (b.closes ?? Infinity) || new Date(a.since).getTime() - new Date(b.since).getTime());

  type Line = { key: string; href: string; kind: string; text: React.ReactNode; note?: React.ReactNode; hot?: boolean };
  type Group = { id: string; lines: Line[]; more?: [string, string] };
  // Visits of past days first (0102): the client waits for a word, and the job cannot be billed or rated before it.
  const past = [...d.unclosed.map((j) => ({ j, note: tr('The day has passed: say how it went') })), ...d.halfDone.map((j) => ({ j, note: tr('Started on another day and not marked done yet.') }))];
  const groups: Group[] = [
    { id: 'past', more: ['/orders', 'All requests'], lines: past.map(({ j, note }) => ({ key: j.id, href: `/orders/${j.id}#how`, kind: tr('Visit'), hot: true,
      text: <><b>{job(j)}</b> · {when(j.starts_at)}{first(j.client) && ` · ${first(j.client)}`}</>, note })) },
    // the hours clients are offered come from an old copy of the pro's own calendar, or from none
    { id: 'calendar', lines: calendar ? [{ key: 'calendar', href: '/account/calendar#sync', kind: tr('Calendar'), hot: true, text: <b>{tr('Your own calendar cannot be read')}</b>,
      note: calendar.good ? tr('Its busy times are from {t} ago: a client may ask for an hour that is taken.', { t: waitFor(calendar.good, tr) }) : tr('No busy times were read yet: a client may ask for an hour that is taken.') }] : [] },
    // a colleague asks me to help: they wait for my answer; and mine that nobody answered, one day before the job
    { id: 'invites', more: ['/friends?tab=friends#jobs', 'All job invites'], lines: invites.filter((v) => v.status === 'asked' && (!v.mine || new Date(v.startsAt).getTime() - Date.now() < 864e5)).map((v) => ({ key: v.id, href: `/friends/job/${v.id}`, kind: tr('Job invite'),
      hot: new Date(v.startsAt).getTime() - Date.now() < 864e5,
      text: <><b>{v.mine ? tr('{name} has not answered your invite', { name: first(v.name) }) : tr('{name} invites you to a job', { name: first(v.name) })}</b> · {when(v.startsAt)}</>,
      note: v.mine ? tr('Write, call or invite somebody else') : `${tr('Needs your answer')} · ${tr('waiting {t}', { t: waitFor(v.askedAt, tr) })}` })) },
    // what the reminders did so far, so the pro decides whether to remind now (on the invoice's page)
    { id: 'overdue', lines: d.overdue.map((v) => ({ key: v.id, href: `/invoice/${v.id}#reminders`, kind: tr('Invoice'), hot: true,
      text: <>{tr('Invoice')} {v.number} · {amt(v.total)}{first(v.client) && ` · ${first(v.client)}`}</>,
      note: `${lateWords(v, v.late, lang)} · ${v.auto_remind === false ? `🔕 ${tr('reminders off')}` : v.reminders ? nForm(v.reminders, lang, FORMS.reminders) : tr('no reminder sent yet')}` })) },
    { id: 'claimed', lines: d.claimed.map((v) => ({ key: v.id, href: `/invoice/${v.id}`, kind: tr('Invoice'), hot: true,
      text: <>{tr('Invoice')} {v.number} · {amt(v.total)}: {tr('the client says it is paid')}</>, note: tr('Check and mark it paid') })) },
    { id: 'invoice', more: ['/orders', 'All requests'], lines: d.toInvoice.map((b: any) => ({ key: b.id, href: `/orders/${b.id}#invoice`, kind: tr('To invoice'),
      text: <><b>{job({ service_id: b.service_id, title: ownTitle(b) })}</b> · {tr('done')} {inlineDay(b.done_at, tr, lang)}</>, note: tr('Create invoice') })) },
    { id: 'reviews', more: ['/account/reviews', 'All reviews'], lines: d.reviews.map((r: any) => ({ key: r.id, href: `/account/reviews#r-${r.id}`, kind: tr('Review'),
      text: <>{nameForms(tr('Review from {name}', { name: firstShown(r.author_name, tr, lang) || tr('a client') }), lang)}{r.overall ? ` · ${'★'.repeat(Math.round(r.overall))}` : ''}</>, note: tr('Reply…') })) },
    // a past client put a job of this pro on the site: it shows on the pro's page after a yes
    { id: 'projects', more: ['/account/projects', 'Client projects'], lines: d.projects.map((x) => ({ key: x.id, href: noteHref(`/account/projects#p-${x.id}`), kind: tr('Client project'),
      text: <>{tr('{a} shared a project with your work. Was it your job?', { a: first(x.author_name) || tr('A client') })}</>, note: tr('waiting {t}', { t: waitFor(x.created_at, tr) }) })) },
    // the price is agreed and the client has not picked a time: nothing to do but remind them in the chat
    { id: 'pick', more: ['/orders', 'All requests'], lines: d.toPick.map((j) => ({ key: j.id, href: j.chat ? `/messages/${j.chat}` : `/orders/${j.id}`, kind: tr('Price agreed'),
      text: <><b>{job(j)}</b>{first(j.client) && ` · ${first(j.client)}`}</>, note: `${tr('waiting for the client to pick a time')} · ${waitFor(j.agreed_at ?? j.created_at, tr)}` })) },
    { id: 'quotes', more: ['/messages', 'All messages'], lines: d.quotes.map((q) => ({ key: q.id, href: `/messages/${q.conversation_id}`, kind: tr('Quote'),
      text: <><span lang={textLang(jobWords(q.title ?? '', lang))}>{tr('“{q}”', { q: jobWords(q.title ?? '', lang) })}</span> · {amt(q.total)}</>, note: tr('no answer yet · {t}', { t: waitFor(q.created_at, tr) }) })) },
    // last: it holds nobody's work up
    { id: 'friends', more: ['/friends?tab=friends', 'All friend requests'], lines: asks.map((a) => ({ key: a.id, href: `/friends?tab=friends#r-${a.id}`, kind: tr('Friend request'),
      text: <b>{tr('{a} wants to add you as a friend.', { a: a.name })}</b>, note: tr('waiting {t}', { t: waitFor(a.since, tr) }) })) },
  ];
  const total = groups.reduce((n, g) => n + g.lines.length, 0);
  const cur = d.current; const stopped = d.mine.status === 'suspended'; // a stopped page gets nothing new: its card says what to do
  const steps = newPro && !stopped && ready.photos != null && ready.jobs != null ? firstSteps(d.mine, ready.photos, ready.jobs) : null; const next = steps?.find((x) => !x.done);
  // with a job under way the list stays short, so its next step is in sight too
  const many = cur && cur.status !== 'confirmed' ? SHOW : SHOW_WAIT, shown = waits.slice(0, many), rest = waits.slice(many);

  return <>
    {kept && <KeepToday snap={keptDays(kept, uid, tr, lang, job)} />}
    {team && <div className="card office-bar">
      <span><span className="mu xs">{tr('Your company')}</span><br /><b>{team.name}</b> <span className="mu xs">· {tr('the office gives you visits and decides about them')}</span></span>
      <span className="chips">
        {officeTel.replace(/\D/g, '').length >= 7 && <a className="btn ghost sm" href={`tel:${officeTel}`}>📞 {tr('Call the office')}</a>}
        <Press action={openChat} nav><input type="hidden" name="company" value={team.slug} /><button className="btn ghost sm">💬 {tr('Write to the office')}</button></Press>
      </span>
    </div>}
    <WaitSaid />
    {waits.length > 0 && <section className="card do-now wait-now" aria-labelledby="wait-h">
      <h2 id="wait-h" className="do-h">{tr('Waiting for you')} <span className="do-n">{waits.length}</span></h2>
      <ul className="wait-list">
        {shown.map((w) => <li key={w.key}>
          <div className="do-list"><Link href={w.href} className={w.closes != null || Date.now() - new Date(w.since).getTime() > 36e5 ? 'hot' : undefined}><span className="do-t">{w.text}</span>
            <span className="do-s"><span className="do-k">{w.kind}</span> · <span className="do-w">{[...(w.closes != null ? w.notes : []), tr('waiting {t}', { t: waitFor(w.since, tr) }), ...(w.closes != null ? [] : w.notes)].filter(Boolean).join(' · ')}</span></span></Link></div>
          {w.act}</li>)}
      </ul>
      {shown.some((w) => w.call) && <p className="mu xs" style={{ margin: '6px 0 0' }}>{tr('Called already? Write it in the chat, and the line goes away.')}</p>}
      {rest.length > 0 && <p className="do-more" style={{ margin: '6px 0 0' }}>{tr('and {n} more', { n: rest.length })}
        {rest.some((w) => w.href.startsWith('/orders')) && <> · <Link href="/orders">{tr('All requests')} →</Link></>}{rest.some((w) => w.href.startsWith('/messages')) && <> · <Link href="/messages">{tr('All messages')} →</Link></>}</p>}
    </section>}
    {cur && <NowJob j={cur} tr={tr} job={job(cur)} me={d.me} />}
    {!cur && ahead && <Link className="card today-next" href={ahead.href}>{tr(ahead.label)}: <b>{when(ahead.at)}</b> · {ahead.what}{ahead.who && ` · ${ahead.who}`}</Link>}

    <div className="today-cols">
    {(total > 0 || (!waits.length && !stopped)) && <section className="card do-now" aria-labelledby="do-now-h">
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
        : steps ? <div className="do-empty do-start">
            <p className="sm" style={{ margin: 0 }}>{tr('New requests, messages and quotes will show up here. Clients find a full profile first.')}</p>
            {/* the one next step, on the first screen, and how far the start is */}
            {next && <p className="do-next" style={{ margin: 0 }}>{tr('Next step')}: {next.open
              ? <CheckChip target={next.open} className="lnk">{tr(next.what)}</CheckChip>
              : <Link href={next.href}>{tr(next.what)}</Link>} <span className="mu xs">· {tr(next.gives)}</span></p>}
            {next && <Link className="sm" href="#first-steps">{tr('First steps: {a} of {b} done', { a: steps.filter((x) => x.done).length, b: steps.length })} →</Link>}
          </div>
        : <p className="sm do-empty">{tr('Nothing waits for you right now. New requests and messages show up here.')} <Link href="/account/calendar">{tr('See your visits')} →</Link></p>}
    </section>}

    {(d.visits.length > 0 || jobsToday.length > 0 || (cur && ahead) || d.owedCount > 0 || Boolean(d.paid7?.count)) && <div className="today-side">
    {(d.visits.length > 0 || jobsToday.length > 0 || (cur && ahead)) && <section className="card today-visits" aria-labelledby="visits-h">
      {/* the number is the list under it: the job of the moment stands above, and is not counted here again */}
      <h2 id="visits-h" className="do-h">{d.visits.length + jobsToday.length > 0 ? <>{tr(d.currentToday ? 'More visits today' : 'Visits today')} <span className="mu sm">({d.visits.length + jobsToday.length})</span></> : tr(d.currentToday ? 'No more visits today' : 'No visits today')}</h2>
      {d.visits.length > 0 && <ul className="today-list">{d.visits.slice(0, SHOW).map((v) => (
        <li key={v.id}><Link href={`/orders/${v.id}`}><span className="num">{nthDay(v, tr) ?? (v.starts_at ? slotLabel(v.starts_at, tr)[1] : '')}</span>
          <span>{job(v)}<ShortSlot job={v} tr={tr} totalShown={Boolean(v.day)} /></span><span className="mu">{first(v.client)}</span></Link></li>))}</ul>}
      {jobsToday.length > 0 && <ul className="today-list">{jobsToday.slice(0, SHOW).map((v) => (
        <li key={v.id}><Link href={`/friends/job/${v.id}`}><span className="num">{on(v) < days[0] ? tr('until {time}', { time: slotLabel(inviteEnd(v).toISOString(), tr)[1] }) : slotLabel(v.startsAt, tr)[1]}</span>
          <span>🤝 {withWhom(v)}</span><span className="mu">{v.city}</span></Link></li>))}</ul>}
      {(d.visits.length > SHOW || jobsToday.length > SHOW) && <Link className="sm" href="/account/calendar">{tr('See all ({n})', { n: d.visits.length + jobsToday.length })} →</Link>}
      {cur && ahead && <Link className="today-next" href={ahead.href}>{tr(ahead.label)}: <b>{when(ahead.at)}</b> · {ahead.what}</Link>}
    </section>}
    <MoneyCard d={d} tr={tr} lang={lang} hide={hide} />
    </div>}
    </div>
    <AutoRefresh seconds={0} calm />
  </>;
}

/** "Day 2 of 3" on the later days of a job of several days; null on the day it begins. */
const nthDay = (j: TodayJob, tr: T): string | null => (j.day ? tr('Day {a} of {b}', { a: j.day.n, b: j.day.of }) : null);

/** The job of the moment: where and when, and its one next step as a big button (the other steps are on its page);
 *  "On my way" asks the minutes and shows the client's note first, and each step waits for Undo before it is sent. */
function NowJob({ j, tr, job, me }: { j: TodayJob; tr: T; job: string; me: string }) {
  const step: Record<string, [string, string, string]> = {
    confirmed: ['on_the_way', 'On my way', 'Next visit today'],
    on_the_way: ['in_progress', 'Start work', 'On the way'],
    in_progress: ['done', 'Job done', 'Work in progress'],
  };
  const [to, label, head] = step[j.status] ?? ['', '', '']; const first = (name: string | null | undefined) => firstShown(name, tr);
  // before "Start work" on a job without an accepted quote, and "Job done" while a quote has no answer, the pro is asked once, as on the job's page
  const own = askedPrice(j), unit = ownUnit(j);
  const ask = stepAsk(to, j, j.waits, own != null ? `${usdShort(own)}${unit ? ` ${tr(unit)}` : ''}` : null, tr, Number(j.urgent_fee) > 0 ? `+${usdShort(Number(j.urgent_fee))}` : null);
  const started = j.status === 'in_progress' && !j.day && j.starts_at && new Date(j.starts_at).getTime() < Date.now() - 864e5;
  return (
    <section className={`card now-job s-${j.status}`} aria-labelledby="now-h">
      <div className="now-top"><span className="now-k">{tr(head)}</span>{j.starts_at && <span className="num">{nthDay(j, tr) ?? slotLabel(j.starts_at, tr).join(' · ')}</span>}</div>
      <h2 id="now-h">{job}</h2>
      <ShortSlot job={j} tr={tr} totalShown={Boolean(j.day)} />
      <p className="mu sm" style={{ margin: 0 }}>{[first(j.client), j.address].filter(Boolean).join(' · ')}</p>
      {started && <p className="note sm" style={{ margin: 0 }}>{tr('Started on another day and not marked done yet.')}</p>}
      {/* the client was told that the price comes in a quote before the work: said here while there is still time to send it */}
      {j.unpriced && j.status !== 'in_progress' && <p className="mu sm" style={{ margin: 0 }}>{tr('No price agreed yet: send a quote.')}</p>}
      <div className="now-acts">
        {to && <div className="now-step"><StepButton key={`${j.id}-${j.status}`} id={j.id} to={to as 'on_the_way' | 'in_progress' | 'done'} label={tr(label)} me={me} start={j.starts_at} seenPro={j.pro_id} priceAsk={ask} /></div>}
        <Link className="btn ghost" href={`/orders/${j.id}`}>{tr('Open job')} →</Link>
      </div>
      {/* on the way there: the free maps link and "Running late" (not once the work has started) */}
      {j.status !== 'in_progress' && <div className="chips now-tools">
        {j.address && <a className="btn ghost sm" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(j.address)}`} target="_blank" rel="noopener noreferrer">🗺 {tr('Directions')}</a>}
        <LateButton key={`${j.id}-${j.starts_at}`} id={j.id} base={j.eta_at ?? j.starts_at} start={j.starts_at} pro={j.pro_id} me={me} />
      </div>}
    </section>
  );
}
