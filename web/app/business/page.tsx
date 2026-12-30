import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import ShortSlot from '@/components/ShortSlot';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { TRADES, type Trade } from '@/lib/catalog';
import { notesText } from '@/lib/request-frame';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, dateLabel, inlineSlot, pacificParts, pacificToday, slotLabel } from '@/lib/time';
import { lastAsked } from '@/lib/asked-at';
import { companyOrders, officeWaits, reportsToAnswer } from '@/lib/order-count';
import { visitUnclosed } from '@/lib/orders';
import { extra, read } from '@/lib/read';
import { allRows, cannotSend, clientPhone, dayNo, extraOfficeJobs, lateness, officeBookable, officeTarget, soonFirst, standsFrom, teamPlan, timing, whyNobody, wishedDay } from '@/lib/office';
import { jobHours, lengthWords } from '@/lib/visit-length';
import AskCheck from '@/components/AskCheck';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { shownName } from '@/lib/shown-name';
import { overdueDays } from '@/lib/invoices';
import { refusalOf } from '@/lib/refusal';
import { HIDDEN_AMOUNT, usd } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { waitFor } from '@/lib/wait';
import AutoRefresh from '@/components/AutoRefresh';
import InPlace from '@/components/InPlace';
import Press from '@/components/Press';
import { confirmVisit, keepTechnician } from './actions';
import AssignBox from './AssignBox';
import CardSaid from './CardSaid';
import { savedAway, savedSay } from './Saved';
import TeamHash from './TeamHash';
import TechWays from './TechWays';
import WaitsOwner, { waitedCompany } from './WaitsOwner';
import Stars from '@/components/Stars';
import { reviewStars, starText } from '@/lib/reviews';
import { ReplyForm } from '@/app/account/reviews/ReviewTools';
import { textLang } from '@/lib/text-lang';
import Spoken from '@/components/Spoken';

export const generateMetadata = titled('Business');
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { assigning: 'Needs a technician', needs_time: 'Price agreed: waiting for the client to pick a time', requested: 'Waiting for technician', confirmed: 'Confirmed', on_the_way: 'On the way', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };

export default async function Business({ searchParams }: { searchParams: Promise<{ open?: string; saved?: string; did?: string; joined?: string }> }) {
  const tr = await getT(); const lang = await getLang(); const np = pacificParts(new Date());
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Business")}</h1><p className="mu">{tr("Demo mode: the business office turns on when the database is connected.")}</p></div></section>;
  const sp = await searchParams, open = officeTarget(sp.open);
  const me = await getMe();
  if (!me) redirect(open ? `/login?next=${encodeURIComponent(`/business?open=${open}#job-${open}`)}` : '/login?next=/business');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) {
    const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />;
    // a manager who accepted an invite and waits for the owner is not sent to register a company
    const waits = await waitedCompany(); if (waits) return <WaitsOwner company={waits} />;
    redirect('/join/company');
  }
  if (await otherRole('company')) return <RolePrompt kind="company" back="/business" />;
  const sb = await supabaseServer();
  const owner = co.role === 'owner';
  const now = Date.now(); const today = pacificToday();
  const dayA = atPacific(np.y, np.m, np.d, 0), dayB = atPacific(np.y, np.m, np.d + 1, 0);
  // Open jobs: every job that waits for the office (no technician yet, or a visit nobody confirmed), however old, plus the
  // newest of the others and every job someone asked the office about; the Jobs tab counts the first kind, so the list
  // never shows fewer than the tab says. Everything is read strictly (lib/read.ts): when the database does not answer, the page
  // says that it did not load, and never "Nothing waits for the office right now."
  const JOB = `*, job_hours, ${JOB_NAME_COLS}, client_name, pro:pros!bookings_pro_id_fkey(id, display_name, slug), proposed:pros!bookings_swap_proposed_pro_fkey(display_name), client:profiles!bookings_client_id_fkey(full_name, phone)`;
  const openJobs = () => sb.from('bookings').select(JOB).eq('company_id', co.id).not('status', 'in', '(done,cancelled)').order('created_at', { ascending: false });
  const [waitingJobs, newest, staff, waiting, reqRows, dayRows, chats, unpaid, reports] = await Promise.all([
    openJobs().or(officeWaits()).limit(200).then(read),
    openJobs().limit(50).then(read),
    sb.rpc('company_staff_list', { cid: co.id }).then(read),
    owner ? sb.rpc('company_waiting_managers', { cid: co.id }).then(read) : [],
    // what technicians and clients asked the office (0088): "can't make it", "another technician"
    sb.from('office_requests').select('id, booking_id, kind, note, author_id, created_at').eq('company_id', co.id).is('closed_at', null).order('created_at').then(read),
    // today's visits (also the jobs of several days that last today): the day's summary and who is late
    sb.from('bookings').select('id, status, starts_at, hours, job_hours, done_at, eta_at, pro_id').eq('company_id', co.id).or(standsFrom(dayA)).lt('starts_at', dayB.toISOString()).neq('status', 'cancelled').then(read),
    sb.rpc('office_waiting_chats', { cid: co.id }).then(read),
    allRows<any>((a, b) => sb.from('invoices').select('id, total, status, issued_at, due_days, client_paid_at').eq('company_id', co.id).eq('status', 'sent').gt('total', 0).order('id').range(a, b)), // (a bill of $0 asks for nothing)
    reportsToAnswer(me.id, companyOrders(co.id)),
  ]);
  const reqs = (reqRows ?? []) as { id: string; booking_id: string; kind: 'cant_make' | 'other_tech'; note: string; author_id: string | null; created_at: string }[];
  const listed = new Set<string>([...(waitingJobs ?? []), ...(newest ?? [])].map((b: any) => b.id));
  // Include a directly linked older job even when it has no request and is not one of the most recent cards.
  // Stay inside this office's open jobs, and avoid a single long URL for a queue of many requests.
  const askedIds = extraOfficeJobs(listed, reqs, open);
  const askedJobs: any[] = [];
  for (let i = 0; i < askedIds.length; i += 100) askedJobs.push(...(read(await openJobs().in('id', askedIds.slice(i, i + 100))) ?? []));
  const bookings = [...(waitingJobs ?? []), ...(newest ?? []), ...askedJobs].filter((b: any, i, all) => all.findIndex((x: any) => x.id === b.id) === i);
  // when each request was last put to the technician (sent, moved by the client, or its time picked)
  const rqIds = bookings.filter((b: any) => b.status === 'requested').map((b: any) => b.id);
  const askedAt = await lastAsked(sb, rqIds);
  // the team as the office plans with it (the next month, and the days of every job listed here, so a job weeks
  // ahead still shows who is free then): free or busy at a visit's time, visits that day, distance
  const at = bookings.map((b: any) => (b.starts_at ? new Date(b.starts_at).getTime() : NaN)).filter((t) => Number.isFinite(t));
  const [plan, barred] = await Promise.all([teamPlan(sb, co.id, new Date(Math.max(now - 30 * 864e5, Math.min(now - 864e5, ...at.map((t) => t - 864e5)))),
    new Date(Math.min(now + 120 * 864e5, Math.max(now + 30 * 864e5, ...at.map((t) => t + 15 * 864e5))))), cannotSend(sb, bookings.map((b: any) => b.id))]); // (the longest visit takes 14 days)
  // Public reviews of company jobs: the office hears about each one and can answer it here (one reply per review,
  // from the technician or the office, whoever answers first). Low marks with no answer come first.
  const teamReviews = read(await sb.from('reviews')
    .select(`id, author_name, overall, punctuality, workmanship, cleanliness, communication, pricing, body, service_id, created_at, booking:bookings(${JOB_NAME_COLS}), pro:pros(display_name, slug), review_replies(body, created_at)`)
    .eq('company_id', co.id).eq('hidden', false).lte('publish_at', new Date().toISOString())
    .order('publish_at', { ascending: false }).limit(30));
  const nameOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, shownName(m.name, tr, 'Team member')]));

  // ── what needs the office now ──
  const unassigned = bookings.filter((b: any) => !b.pro_id).length;
  const toConfirm = bookings.filter((b: any) => b.pro_id && b.status === 'requested' && !timing(b).closed).length;
  // visits of a past day nobody closed (0102): the technician or the office says how each one went
  const notClosed = bookings.filter((b: any) => visitUnclosed(b));
  const day = ((dayRows ?? []) as any[]).filter((b) => dayNo(b, np.y, np.m, np.d) > 0);
  const late = day.filter((b) => lateness(b, now));
  const waitChats = (chats ?? []) as { conversation_id: string; since: string }[];
  const money = ((unpaid ?? []) as any[]).map((v) => ({ total: Number(v.total), late: overdueDays(v, today), claimed: Boolean(v.client_paid_at) }));
  const sum = (xs: { total: number }[]) => Math.round(xs.reduce((n, v) => n + v.total * 100, 0)) / 100;
  const overdue = money.filter((v) => v.late > 0);
  // "Hide amounts" (set on the money pages, kept on this device) hides the sums here too: only the counts show
  const hide = await moneyHidden();
  const amt = (xs: { total: number }[]) => (hide ? HIDDEN_AMOUNT : usd(sum(xs)));
  const jobOf = new Map<string, any>(bookings.map((b: any) => [b.id, b]));
  const orphanAsks = reqs.filter((r) => !jobOf.has(r.booking_id));
  // A technician who had set off and could not make it: the client was told so at once and waits for word from the office (0109).
  const cant = reqs.filter((r) => r.kind === 'cant_make').map((r) => r.booking_id);
  const turned = cant.length ? ((extra(await sb.from('booking_events').select('booking_id, created_at, payload').eq('type', 'turned_back').in('booking_id', cant)) ?? []) as { booking_id: string; created_at: string; payload: { told?: boolean } | null }[]) : [];
  // Who asked: a technician of now, or one who has left the team since and whose words still wait here with the visit (0109).
  const away1 = [...new Set(reqs.map((r) => r.author_id).filter((x): x is string => Boolean(x) && !nameOf.has(x!)))];
  const gone = new Map((away1.length ? ((extra(await sb.from('pros').select('id, display_name').in('id', away1)) ?? []) as { id: string; display_name: string }[]) : []).map((p) => [p.id, p.display_name]));
  const whoSaid = (r: { author_id: string | null }) => nameOf.get(r.author_id ?? '') ?? gone.get(r.author_id ?? '') ?? tr('A technician');
  const cantWords = (r: { booking_id: string; created_at: string }, name: string) => (turned.some((e) => e.booking_id === r.booking_id && e.payload?.told !== false && Date.parse(e.created_at) >= Date.parse(r.created_at))
    ? `${tr('The client knows that {name} turned back, and waits for word from your office.', { name })} ${tr('To cancel the visit, open it.')}` : tr('The client does not see this note. To cancel the visit, open it.'));
  // the page is closed to clients, or it is open and nobody of the team can be booked: clients see it, so the owner must too
  const nobody = co.status === 'verified' && !(await officeBookable(sb, co.id)) ? whyNobody(plan) : null;
  const refusal = co.status === 'suspended' ? await refusalOf('company', co.id) : null; // (one stopped long ago may have no reason written)
  const attention: { href: string; text: string; hot?: boolean }[] = [
    ...(co.status === 'suspended' ? [{ href: '#status', text: tr(refusal ? 'The page is closed by NovaFides: read why and what to do' : 'The page is closed by NovaFides: ask support why'), hot: true }] : []),
    ...(nobody ? [{ href: '/business/team', text: tr(nobody), hot: true }] : []),
    ...(unassigned ? [{ href: '#jobs', text: tr('Unassigned: {n}', { n: unassigned }), hot: true }] : []),
    ...(reqs.length ? [{ href: jobOf.has(reqs[0].booking_id) ? `#job-${reqs[0].booking_id}` : '#asks', text: tr('Asked the office: {n}', { n: reqs.length }), hot: true }] : []),
    ...(late.length ? [{ href: '/business/board', text: tr('Late now: {n}', { n: late.length }), hot: true }] : []),
    // a client wrote about a problem: the technician or the office answers within 48 hours (/rules)
    ...(reports.length ? [{ href: reports.length === 1 ? `/orders/${reports[0].booking_id}#problem-${reports[0].id}` : '/orders#reports', text: tr('Problem reports to answer: {n}', { n: reports.length }), hot: true }] : []),
    ...(notClosed.length ? [{ href: notClosed.length === 1 ? `/orders/${notClosed[0].id}#how` : '#jobs', text: tr('The day has passed, not closed: {n}', { n: notClosed.length }), hot: true }] : []),
    ...(toConfirm ? [{ href: '#jobs', text: tr('To confirm: {n}', { n: toConfirm }) }] : []),
    ...(waitChats.length ? [{ href: '/messages', text: `${tr('Chats waiting for an answer: {n}', { n: waitChats.length })} · ${tr('longest {t}', { t: waitFor(waitChats[0].since, tr) })}`, hot: now - new Date(waitChats[0].since).getTime() > 36e5 }] : []),
    ...(overdue.length ? [{ href: '/business/invoices', text: tr('Overdue invoices: {n} · {sum}', { n: overdue.length, sum: amt(overdue) }), hot: true }] : []),
    ...(money.length ? [{ href: '/business/invoices', text: tr('Unpaid invoices: {n} · {sum}', { n: money.length, sum: amt(money) }) }] : []),
    ...((waiting ?? []).length ? [{ href: '/business/team', text: tr('Managers waiting for your answer: {n}', { n: (waiting ?? []).length }), hot: true }] : []),
  ];
  const sumDay = { done: day.filter((b) => b.status === 'done').length, working: day.filter((b) => b.status === 'in_progress').length,
    going: day.filter((b) => b.status === 'on_the_way').length, coming: day.filter((b) => b.status === 'confirmed').length,
    waiting: day.filter((b) => ['requested', 'assigning', 'needs_time'].includes(b.status)).length };
  // what the last press did stands in the card of its visit; at the top of the list only when that visit is not on it
  const away = sp.saved && !jobOf.has(sp.saved) ? await savedAway(sp.saved, sp.did, co.id, tr, lang) : {};
  // whom of the team the office can write to: not somebody who keeps the office too
  const keepers = new Set(((staff ?? []) as any[]).filter((m) => m.role !== 'technician').map((m) => m.profile_id));
  const ways = (id: string | null, className?: string) => { const t = plan.find((x) => x.id === id); return t ? { el: <TechWays id={t.id} name={t.name} phone={t.phone} chat={t.onTeam && !keepers.has(t.id)} tr={tr} className={className} />, phone: Boolean(t.phone), chat: t.onTeam && !keepers.has(t.id) } : null; };
  const keep = (r: { id: string; booking_id: string }, /** the technician the card shows */ pro?: string) => <Press action={keepTechnician} at={`/business#job-${r.booking_id}`}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="id" value={r.booking_id} />{pro && <input type="hidden" name="shown" value={pro} />}<button className="btn ghost sm">{tr('Keep the technician')}</button></Press>;
  const reviews = ((teamReviews ?? []) as any[]).map((r) => ({ r, n: reviewStars(r), reply: Array.isArray(r.review_replies) ? r.review_replies[0] : r.review_replies }))
    .sort((a, b) => Number(!b.reply && b.n < 3) - Number(!a.reply && a.n < 3));
  const reviewCard = ({ r, n, reply }: { r: any; n: number; reply: any }) => {
    const pro = Array.isArray(r.pro) ? r.pro[0] : r.pro;
    return (
      <div key={r.id} className={`card formcard${!reply && n < 3 ? ' rev-low' : ''}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><b>{shownName(r.author_name, tr, 'Client')}</b><Stars n={n} label={tr('{n} of 5 stars', { n: starText(n) })} /></div>
        {!reply && n < 3 && <span className="badge p" style={{ alignSelf: 'flex-start' }}>{tr('Low rating, no answer yet: answer it first')}</span>}
        <div className="mu xs rev-meta">{pro?.slug ? <Link href={`/pro/${pro.slug}#reviews`}>{pro.display_name}</Link> : pro?.display_name} · {jobName(r.booking ?? r, lang, tr('Job by agreement'))} · {dateLabel(r.created_at, lang)}</div>
        {r.body && <div lang={textLang(r.body)}>{r.body}</div>}
        {reply ? <InPlace id={`reply-${r.id}`} className="rv"><div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Reply')} · {dateLabel(reply.created_at, lang)}</b><span lang={textLang(reply.body)}>{reply.body}</span></div></InPlace>
          : <ReplyForm review={r.id} words={r.body} waitUntil={n < 3 ? new Date(new Date(r.created_at).getTime() + 36e5).toISOString() : null} />}
      </div>
    );
  };

  return (
    <section className="sec pad"><div className="in">
      <AutoRefresh seconds={30} />
      <TeamHash />
      <div className="eyebrow">{tr("Business office")}</div><h1 className="pt" style={{ marginBottom: 4 }}>{co.name}</h1>
      <p id="status" className="mu sm" style={{ marginTop: 0 }}>{co.status === 'verified' ? <>{tr('Public page:')} <Link href={`/company/${co.slug}`}>/company/{co.slug}</Link></>
        : co.status === 'suspended' ? <><span className="badge p">{tr('Page closed by NovaFides')}</span> {tr('Questions about the check: support@novafides.pro')}</>
        : tr('Waiting for license verification. Your page goes public after the check.')} · <Link href="/business/profile">{tr(owner ? 'Edit company page' : 'Company page')}</Link></p>
      {sp.joined && co.status === 'pending' && <p className="okmsg" role="status">{tr('The company is registered. NovaFides checks the license by hand. The answer comes to Notifications, and by email if your emails are on. Technicians can join after the check.')}{Object.hasOwn(TRADES, sp.joined) && <><br />{tr('It keeps the trade of your first press: {trade}. To change the trade, write to support@novafides.pro.', { trade: tr(TRADES[sp.joined as Trade].name) })}</>}</p>}
      <AskCheck kind="company" id={co.id} tr={tr} lang={lang} mayAsk={owner} number={co.license_no} />
      <div className="chips" style={{ marginBottom: 14 }}>
        <Link href="/business/board" className="btn">{tr("Open the schedule")}</Link>
        <Link href="/business/board?view=week" className="btn ghost">{tr('Week')}</Link>
        <Link href="/business/invoices" className="btn ghost">{tr('Company invoices')}</Link>
        <Link href="/business/team" className="btn ghost">{tr('Team')}</Link>
      </div>

      {/* what needs the office now, most urgent first; each opens where it is handled */}
      <section className="card office-now" aria-labelledby="now-h">
        <h2 id="now-h" className="do-h">{tr('Needs attention')} {attention.length > 0 && <span className="do-n">{attention.length}</span>}</h2>
        {attention.length ? <ul className="office-now-list">{attention.map((a) => <li key={a.text}><Link href={a.href} className={a.hot ? 'hot' : undefined}>{a.text} →</Link></li>)}</ul>
          : <p className="sm" style={{ margin: 0 }}>✓ {tr('Nothing waits for the office right now.')}</p>}
        <p className="mu sm office-day" style={{ margin: 0 }}>{tr('Today')}: {tr('{n} done', { n: sumDay.done })} · {tr('{n} working', { n: sumDay.working })} · {tr('{n} on the way', { n: sumDay.going })} · {tr('{n} coming up', { n: sumDay.coming })} · {tr('{n} waiting', { n: sumDay.waiting })}</p>
      </section>

      {/* each ask shows on its job card below; here only an ask whose job is not listed (it should not happen) */}
      {orphanAsks.length > 0 && <>
        <h2 className="h3" id="asks">{tr('Asked the office')}</h2>
        <div className="list">
          {orphanAsks.map((r) => (
            <div key={r.id} className="card formcard office-ask">
              <span><b>{r.kind === 'cant_make' ? tr('{name} can’t make it to a visit', { name: whoSaid(r) }) : tr('{name} asks for another technician', { name: tr('The client') })}</b>
                <span className="mu xs"> · {inlineSlot(r.created_at, tr, lang)}</span></span>
              {r.note && <span className="sm" lang={textLang(r.note)}>{tr('“{q}”', { q: r.note })}</span>}
              <span className="chips">
                <Link className="btn ghost sm" href={`/orders/${r.booking_id}`}>{tr('Open the visit')}</Link>
                {!r.author_id || nameOf.has(r.author_id) || r.kind === 'other_tech' ? keep(r) : null}
              </span>
              <span className="mu xs">{r.kind === 'cant_make' ? cantWords(r, whoSaid(r)) : tr('To cancel the visit, open it.')}</span>
            </div>))}
        </div>
      </>}

      <h3 id="jobs" style={{ marginTop: 24, scrollMarginTop: 80 }}>{tr("Open jobs")}</h3>
      <CardSaid {...away} at={now} />
      {open && !jobOf.has(open) && <p className="note sm" id={`job-${open}`} role="status">{tr('This visit has changed since you opened the page. Look at it as it is now, then decide again.')} <Link href={`/orders/${open}`}>{tr('Open the visit')} →</Link></p>}
      {/* Unassigned first, then visits nobody confirmed yet (audit p10): what needs the office now is on top. */}
      {(unassigned > 0 || toConfirm > 0) && <p className="sm" style={{ margin: '-4px 0 10px' }}>{unassigned > 0 && <span className="badge p">{tr('Unassigned: {n}', { n: unassigned })}</span>} {toConfirm > 0 && <span className="badge cu">{tr('To confirm: {n}', { n: toConfirm })}</span>}</p>}
      <div className="list">
        {(() => {
          // what waits for the office comes first: no technician, an ask, a request to confirm, a time to set (a visit under
          // way needs nothing from the office). Four cards show, and every job with no technician or with an ask (an ask's
          // link opens its card); the rest open with "Show more", so the phone page stays short.
          const under = (b: any) => ['on_the_way', 'in_progress'].includes(b.status);
          const rank = (b: any) => { const tm = timing(b); return !b.pro_id ? 0 : reqs.some((r) => r.booking_id === b.id) || visitUnclosed(b) ? 1 : b.status === 'requested' ? 2 : !under(b) && (tm.passed || tm.late || tm.askTime) ? 3 : under(b) ? 4 : 5; };
          const soonest = soonFirst(now), sorted = [...bookings].sort((x: any, y: any) => rank(x) - rank(y) || soonest(x, y)); // (of equals the nearest visit first)
          const shown = Math.max(4, sorted.filter((b: any) => rank(b) <= 1).length);
          const jobCard = (b: any) => { const ask = reqs.filter((r) => r.booking_id === b.id);
          const tm = timing(b, now, ask.length > 0);
          const since = askedAt.get(b.id) ?? b.created_at;
          const ph = clientPhone(b), way = ways(b.pro_id);
          // A settled visit (a technician on it, no ask open, its time still good) keeps its form folded: the phone page
          // stays short, and what waits for the office keeps its form open.
          // every card keeps its form folded behind one button (the phone page stays short); what waits for the office says
          // what to do on that button; the request card's "Give it to another technician" opens it (?open=)
          const ended = visitUnclosed(b); // its day is over: "Say how it went" is the button of the card, a new time the way beside it
          const fold = Boolean(b.pro) && !ask.length && (ended || (!tm.passed && !tm.late && !tm.askTime));
          return (
          <div key={b.id} id={`job-${b.id}`} className="card formcard job-card">
            <CardSaid text={sp.saved === b.id ? savedSay(b, sp.did, tr, lang) : null} at={now} />
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span><span className="status">{tr(ended ? 'The day has passed: say how it went' : b.status === 'needs_time' && !b.quote_id ? 'Waiting for the client to pick a time' : STATUS[b.status] ?? b.status)}</span>
                <h3 style={{ margin: '4px 0' }}><Link href={`/orders/${b.id}`}>{jobName(b, lang, tr('Estimate visit'))}</Link></h3>
                <span className="mu sm">{b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : `${tr('Preferred')}: ${wishedDay(b, tr, lang)}`}{jobHours(b) ? ` · ${lengthWords(jobHours(b), lang)}` : ''}{b.address ? ` · ${b.address}` : ''}{b.address && ['assigning', 'needs_time', 'requested'].includes(b.status) ? ` (${tr('area: the exact address once the visit is confirmed')})` : ''} · {shownName(b.client?.full_name || b.client_name, tr, 'Client')}{ph.tel && b.client?.phone && b.client.phone.replace(/\D/g, '') !== ph.tel.replace(/\D/g, '') ? ` · ${b.client.phone}` : ''}</span>
                <ShortSlot job={b} tr={tr} totalShown />
                {ph.notes && <span className="mu xs" style={{ display: 'block' }}><Spoken text={tr('“{q}”', { q: notesText(ph.notes, tr, lang) })} /></span>}
                {ph.tel && <span className="xs" style={{ display: 'block' }}>{tr('Client phone:')} <a href={`tel:${ph.tel}`}>{ph.text}</a></span>}
                {b.status === 'requested' && <span className="mu xs" style={{ display: 'block' }}>⏳ {tr('waiting {t}', { t: waitFor(since, tr) })}{b.starts_at && !tm.closed ? ` · ${tr(b.quote_id && b.pro ? 'confirm by {time}' : 'closes at {time}', { time: inlineSlot(new Date(new Date(b.starts_at).getTime() - 36e5).toISOString(), tr, lang) })}` : ''}</span>}</span>
              <span className="sm">{b.pro ? <>{tr('Tech:')} <b>{b.pro.display_name}</b><br /><span className="mu xs">{tr(b.chosen_by === 'client' ? 'Chosen by client: changes need their OK' : 'Assigned by office')}</span>
                {b.chosen_by === 'office' && ['confirmed', 'needs_time'].includes(b.status) && <><br /><span className="xs">{b.tech_seen_at ? `👁 ${tr('{name} saw it at {time}', { name: b.pro.display_name.split(' ')[0], time: inlineSlot(b.tech_seen_at, tr, lang) })}` : `○ ${tr('{name} has not opened it yet', { name: b.pro.display_name.split(' ')[0] })}`}</span></>}{way?.el}</> : <span className="badge p">{tr("Unassigned")}</span>}</span>
            </div>
            {ended && <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href={`/orders/${b.id}#how`}>{tr('Say how it went')}</Link>}
            {ask.map((r) => <div key={r.id} className="note sm office-ask" style={{ margin: 0 }}>
              {/* (somebody who is not on this visit any more: they left the team, and the visit waits for another technician) */}
              <span>{r.kind === 'cant_make' ? `🙋 ${r.author_id === b.pro_id ? tr('The technician can’t make it') : tr('{name} can’t make it to a visit', { name: whoSaid(r) })}` : `🔄 ${tr(under(b) ? 'The client asks for another technician' : 'The client asks for another technician: your pick applies at once')}`}{r.note && <>: <span lang={textLang(r.note)}>{tr('“{q}”', { q: r.note })}</span></>} <span className="mu xs">· {inlineSlot(r.created_at, tr, lang)}</span></span>
              <span className="chips" style={{ marginTop: 6 }}>
                {b.pro_id && (r.kind === 'other_tech' || r.author_id === b.pro_id) && keep(r, b.pro_id)}
                <Link className="btn ghost sm" href={`/orders/${r.booking_id}`}>{tr('Open the visit')}</Link>
                {under(b) && ways(b.pro_id, 'btn ghost sm')?.el}
              </span>
              {/* (a visit the technician set off for keeps its technician: the office calls or writes, or cancels it) */}
              <span className="mu xs" style={{ display: 'block' }}>{under(b) ? tr(way?.phone ? 'The technician is already on the way, so the visit cannot go to someone else now. Call them; to cancel the visit, open it.'
                : way?.chat ? 'The technician is already on the way, so the visit cannot go to someone else now. Write to them; to cancel the visit, open it.' : 'The technician is already on the way, so the visit cannot go to someone else now. To cancel the visit, open it.')
                : r.kind === 'cant_make' ? cantWords(r, whoSaid(r)) : tr(keepers.has(b.pro_id) ? 'To cancel the visit, open it.' : 'The technician does not see this. To cancel the visit, open it.')}</span>
            </div>)}
            {b.proposed && !tm.closed && !['on_the_way', 'in_progress'].includes(b.status) && <div className="note">{tr('Waiting for the client to approve {name}.', { name: b.proposed.display_name })}</div>}
            {tm.late && <p className="note sm">{tr(b.quote_id && b.pro ? 'Too late to confirm: less than an hour is left. The agreed price stays, and the client picks another time.' : 'Less than an hour is left before the visit, so the time the client asked for can no longer be confirmed. The request closes by itself, and the client hears it.')}</p>}
            {['on_the_way', 'in_progress'].includes(b.status) ? !ask.length && !ended && <p className="mu xs">{tr('The visit is under way: the technician cannot be changed now.')}</p> : tm.closed && tm.byClient ? null
              : <AssignBox b={b} plan={plan} barred={barred.get(b.id)} asks={ask} tr={tr} lang={lang} open={open === b.id} summary={fold ? 'linkbtn sm' : 'btn sm'} now={now} />}
            {tm.clientPicks && !['on_the_way', 'in_progress'].includes(b.status) && <span className="mu xs">{tr('The client picks the time and address')}</span>}
            {b.status === 'requested' && b.pro && !tm.closed && <Press action={confirmVisit} at={`/business#job-${b.id}`}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="seen_pro" value={b.pro_id} />{b.starts_at && <input type="hidden" name="seen" value={b.starts_at} />}<button className="btn ghost sm">{tr("Confirm for the technician")}</button></Press>}
          </div>
        ); };
          return <>
            {sorted.slice(0, shown).map(jobCard)}
            {sorted.length > shown && <details className="more-box" open={sorted.slice(shown).some((b: any) => b.id === open) || undefined}><summary className="btn ghost sm">{tr('Show {n} more', { n: sorted.length - shown })}</summary>
              <div className="list" style={{ marginTop: 10 }}>{sorted.slice(shown).map(jobCard)}</div></details>}
          </>;
        })()}
        {/* the list reads at most 200 jobs that wait (no technician, or the technician has not confirmed): said, not cut silently */}
        {(waitingJobs ?? []).length >= 200 && <p className="mu xs" style={{ margin: 0 }}>{tr('Showing the 200 newest jobs that wait for a technician. Assign these first to see the older ones.')}</p>}
        {!bookings.length && <div className="card empty">{tr("No open jobs.")}</div>}
      </div>

      <h3 id="reviews" style={{ marginTop: 30 }}>{tr('Reviews of team jobs')}</h3>
      <p className="mu xs" style={{ marginTop: -4 }}>{tr('The newest public reviews of jobs done for the company, low marks with no answer first. The technician or the office can reply once; the reply shows under the review on the technician’s page.')}</p>
      <div className="list">
        {reviews.slice(0, 2).map(reviewCard)}
        {reviews.length > 2 && <details className="more-box"><summary className="btn ghost sm">{tr('Show {n} more', { n: reviews.length - 2 })}</summary><div className="list" style={{ marginTop: 10 }}>{reviews.slice(2).map(reviewCard)}</div></details>}
        {!reviews.length && <div className="card empty">{tr('No public reviews of team jobs yet.')}</div>}
      </div>
    </div></section>
  );
}
