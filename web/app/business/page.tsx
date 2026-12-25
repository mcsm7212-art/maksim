import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { notesText } from '@/lib/request-frame';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, dateLabel, inlineSlot, pacificParts, pacificToday, slotLabel } from '@/lib/time';
import { lastAsked } from '@/lib/asked-at';
import { officeWaits } from '@/lib/order-count';
import { visitUnclosed } from '@/lib/orders';
import { read } from '@/lib/read';
import { allRows, assignNotes, assignOptions, assignWords, clientPhone, dayNo, lateness, lengthList, officeBookable, quickSlots, standsFrom, teamPlan, timing, whyNobody, wishedDay } from '@/lib/office';
import { lengthWords } from '@/lib/visit-length';
import AskCheck from '@/components/AskCheck';
import AssignForm from '@/components/AssignForm';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { shownName } from '@/lib/shown-name';
import { closeOfficeRequest } from '@/app/orders/actions';
import { overdueDays } from '@/lib/invoices';
import { refusalOf } from '@/lib/refusal';
import { HIDDEN_AMOUNT, usd } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { waitFor } from '@/lib/wait';
import { setStatus } from '../account/actions';
import AutoRefresh from '@/components/AutoRefresh';
import Saved from './Saved';
import TeamHash from './TeamHash';
import WaitsOwner, { waitedCompany } from './WaitsOwner';
import Stars from '@/components/Stars';
import { reviewStars, starText } from '@/lib/reviews';
import { ReplyForm } from '@/app/account/reviews/ReviewTools';

export const generateMetadata = titled('Business');
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { assigning: 'Needs a technician', needs_time: 'Price agreed: waiting for the client to pick a time', requested: 'Waiting for technician', confirmed: 'Confirmed', on_the_way: 'On the way', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };

export default async function Business({ searchParams }: { searchParams: Promise<{ error?: string; open?: string; saved?: string; kept?: string; joined?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  // The arrival-time field cannot go back in time (Bay Area clock, as the database checks it).
  const np = pacificParts(new Date()); const pad = (n: number) => String(n).padStart(2, '0');
  const nowLocal = `${np.y}-${pad(np.m)}-${pad(np.d)}T${pad(np.h)}:${pad(np.min)}`;
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Business")}</h1><p className="mu">{tr("Demo mode: the business office turns on when the database is connected.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/business');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) {
    const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />;
    // a manager who accepted an invite and waits for the owner is not sent to register a company
    const waits = await waitedCompany(); if (waits) return <WaitsOwner company={waits} />;
    redirect('/join/company');
  }
  const sp = await searchParams;
  const sb = await supabaseServer();
  const owner = co.role === 'owner';
  const now = Date.now(); const today = pacificToday();
  const dayA = atPacific(np.y, np.m, np.d, 0), dayB = atPacific(np.y, np.m, np.d + 1, 0);
  // Open jobs: every job that waits for the office (no technician yet, or a visit nobody confirmed), however old, plus the
  // newest of the others and every job someone asked the office about; the Jobs tab counts the first kind, so the list
  // never shows fewer than the tab says. Everything is read strictly (lib/read.ts): when the database does not answer, the page
  // says that it did not load, and never "Nothing waits for the office right now."
  const JOB = `*, ${JOB_NAME_COLS}, client_name, pro:pros!bookings_pro_id_fkey(id, display_name, slug), proposed:pros!bookings_swap_proposed_pro_fkey(display_name), client:profiles!bookings_client_id_fkey(full_name, phone)`;
  const openJobs = () => sb.from('bookings').select(JOB).eq('company_id', co.id).not('status', 'in', '(done,cancelled)').order('created_at', { ascending: false });
  const [waitingJobs, newest, staff, waiting, reqRows, dayRows, chats, unpaid] = await Promise.all([
    openJobs().or(officeWaits()).limit(200).then(read),
    openJobs().limit(50).then(read),
    sb.rpc('company_staff_list', { cid: co.id }).then(read),
    owner ? sb.rpc('company_waiting_managers', { cid: co.id }).then(read) : [],
    // what technicians and clients asked the office (0088): "can't make it", "another technician"
    sb.from('office_requests').select('id, booking_id, kind, note, author_id, created_at').eq('company_id', co.id).is('closed_at', null).order('created_at').then(read),
    // today's visits (also the jobs of several days that last today): the day's summary and who is late
    sb.from('bookings').select('id, status, starts_at, hours, done_at, eta_at, pro_id').eq('company_id', co.id).or(standsFrom(dayA)).lt('starts_at', dayB.toISOString()).neq('status', 'cancelled').then(read),
    sb.rpc('office_waiting_chats', { cid: co.id }).then(read),
    allRows<any>((a, b) => sb.from('invoices').select('id, total, status, issued_at, due_days, client_paid_at').eq('company_id', co.id).eq('status', 'sent').order('id').range(a, b)),
  ]);
  const reqs = (reqRows ?? []) as { id: string; booking_id: string; kind: 'cant_make' | 'other_tech'; note: string; author_id: string | null; created_at: string }[];
  const listed = new Set([...(waitingJobs ?? []), ...(newest ?? [])].map((b: any) => b.id));
  const askedIds = [...new Set(reqs.map((r) => r.booking_id))].filter((x) => !listed.has(x));
  const askedJobs = askedIds.length ? read(await openJobs().in('id', askedIds)) : [];
  const bookings = [...(waitingJobs ?? []), ...(newest ?? []), ...(askedJobs ?? [])].filter((b: any, i, all) => all.findIndex((x: any) => x.id === b.id) === i);
  // when each request was last put to the technician (sent, moved by the client, or its time picked)
  const rqIds = bookings.filter((b: any) => b.status === 'requested').map((b: any) => b.id);
  const askedAt = await lastAsked(sb, rqIds);
  // the team as the office plans with it (the next two weeks, and the days of every job listed here, so a job weeks
  // ahead still shows who is free then): free or busy at a visit's time, visits that day, distance
  const at = bookings.map((b: any) => (b.starts_at ? new Date(b.starts_at).getTime() : NaN)).filter((t) => Number.isFinite(t));
  const plan = await teamPlan(sb, co.id, new Date(Math.max(now - 30 * 864e5, Math.min(now - 864e5, ...at.map((t) => t - 864e5)))),
    new Date(Math.min(now + 120 * 864e5, Math.max(now + 15 * 864e5, ...at.map((t) => t + 15 * 864e5))))); // (the longest visit takes 14 days)
  // Public reviews of company jobs: the office hears about each one and can answer it here (one reply per review,
  // from the technician or the office, whoever answers first). Low marks with no answer come first.
  const teamReviews = read(await sb.from('reviews')
    .select(`id, author_name, overall, punctuality, workmanship, cleanliness, communication, pricing, body, service_id, created_at, booking:bookings(${JOB_NAME_COLS}), pro:pros(display_name, slug), review_replies(body, created_at)`)
    .eq('company_id', co.id).eq('hidden', false).lte('publish_at', new Date().toISOString())
    .order('publish_at', { ascending: false }).limit(30));
  const nameOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, m.name]));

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
  // the page is closed to clients, or it is open and nobody of the team can be booked: clients see it, so the owner must too
  const nobody = co.status === 'verified' && !(await officeBookable(sb, co.id)) ? whyNobody(plan) : null;
  const refusal = co.status === 'suspended' ? await refusalOf('company', co.id) : null; // (one stopped long ago may have no reason written)
  const attention: { href: string; text: string; hot?: boolean }[] = [
    ...(co.status === 'suspended' ? [{ href: '#status', text: tr(refusal ? 'Not approved: read why and what to do' : 'Not approved: ask support why'), hot: true }] : []),
    ...(nobody ? [{ href: '/business/team', text: tr(nobody), hot: true }] : []),
    ...(unassigned ? [{ href: '#jobs', text: tr('Unassigned: {n}', { n: unassigned }), hot: true }] : []),
    ...(reqs.length ? [{ href: jobOf.has(reqs[0].booking_id) ? `#job-${reqs[0].booking_id}` : '#asks', text: tr('Asked the office: {n}', { n: reqs.length }), hot: true }] : []),
    ...(late.length ? [{ href: '/business/board', text: tr('Late now: {n}', { n: late.length }), hot: true }] : []),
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
  const slotWords = (iso: string) => slotLabel(iso, tr)[1];
  const slots = quickSlots(tr, slotWords);
  const reviews = ((teamReviews ?? []) as any[]).map((r) => ({ r, n: reviewStars(r), reply: Array.isArray(r.review_replies) ? r.review_replies[0] : r.review_replies }))
    .sort((a, b) => Number(!b.reply && b.n < 3) - Number(!a.reply && a.n < 3));
  const reviewCard = ({ r, n, reply }: { r: any; n: number; reply: any }) => {
    const pro = Array.isArray(r.pro) ? r.pro[0] : r.pro;
    return (
      <div key={r.id} className={`card formcard${!reply && n < 3 ? ' rev-low' : ''}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><b>{r.author_name}</b><Stars n={n} label={tr('{n} of 5 stars', { n: starText(n) })} /></div>
        {!reply && n < 3 && <span className="badge p">{tr('Low rating, no answer yet: answer it first')}</span>}
        <div className="mu xs rev-meta">{pro?.slug ? <Link href={`/pro/${pro.slug}#reviews`}>{pro.display_name}</Link> : pro?.display_name} · {jobName(r.booking ?? r, lang, tr('Service'))} · {dateLabel(r.created_at, lang)}</div>
        {r.body && <div>{r.body}</div>}
        {reply ? <div className="rv"><div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Reply')} · {dateLabel(reply.created_at, lang)}</b>{reply.body}</div></div>
          : <ReplyForm review={r.id} waitUntil={n < 3 ? new Date(new Date(r.created_at).getTime() + 36e5).toISOString() : null} />}
      </div>
    );
  };

  return (
    <section className="sec pad"><div className="in">
      <AutoRefresh seconds={30} />
      <TeamHash />
      <div className="eyebrow">{tr("Business office")}</div><h1 className="pt" style={{ marginBottom: 4 }}>{co.name}</h1>
      <p id="status" className="mu sm" style={{ marginTop: 0 }}>{co.status === 'verified' ? <>{tr('Public page:')} <Link href={`/company/${co.slug}`}>/company/{co.slug}</Link></>
        : co.status === 'suspended' ? <><span className="badge p">{tr('Not approved')}</span> {tr('Questions about the check: support@novafides.pro')}</>
        : tr('Waiting for license verification. Your page goes public after the check.')} · <Link href="/business/profile">{tr(owner ? 'Edit company page' : 'Company page')}</Link></p>
      {sp.joined && co.status === 'pending' && <p className="okmsg" role="status">{tr('The company is registered. NovaFides checks the license by hand, and the answer comes to Notifications and by email. Technicians can join after the check.')}</p>}
      <AskCheck kind="company" id={co.id} tr={tr} lang={lang} mayAsk={owner} number={co.license_no} />
      <div className="chips" style={{ marginBottom: 14 }}>
        <Link href="/business/board" className="btn">{tr("Open day board")}</Link>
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
          {orphanAsks.map((r) => { const b = jobOf.get(r.booking_id);
            // a visit the technician set off for keeps its technician (the job card says so): the office calls, or cancels it
            const moving = Boolean(b && ['on_the_way', 'in_progress'].includes(b.status)); return (
            <div key={r.id} className="card formcard office-ask">
              <span><b>{r.kind === 'cant_make' ? tr('{name} can’t make it to a visit', { name: b?.pro?.display_name ?? nameOf.get(r.author_id ?? '') ?? tr('A technician') })
                : tr('{name} asks for another technician', { name: (b?.client?.full_name || b?.client_name)?.split(' ')[0] || tr('The client') })}</b>
                <span className="mu xs"> · {inlineSlot(r.created_at, tr, lang)}</span></span>
              {b && <span className="mu sm">{jobName(b, lang, tr('Estimate visit'))}{b.starts_at ? ` · ${slotLabel(b.starts_at, tr).join(' · ')}` : ''}{b.pro ? ` · ${tr('Tech:')} ${b.pro.display_name}` : ''}</span>}
              {r.note && <span className="sm">“{r.note}”</span>}
              <span className="chips">
                <Link className="btn ghost sm" href={`/orders/${r.booking_id}`}>{tr('Open the visit')}</Link>
                <ActionForm action={closeOfficeRequest}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="back" value="/business" /><button className="btn ghost sm">{tr('Keep the technician')}</button></ActionForm>
              </span>
              <span className="mu xs">{moving ? tr('The technician is already on the way, so the visit cannot go to someone else now. Call them; to cancel the visit, open it.')
                : tr(r.kind === 'cant_make' ? 'The client does not see this. To cancel the visit, open it.' : 'The technician does not see this. To cancel the visit, open it.')}</span>
            </div>); })}
        </div>
      </>}

      <h3 id="jobs" style={{ marginTop: 24, scrollMarginTop: 80 }}>{tr("Open jobs")}</h3>
      {/* what the assign form did, or why it could not: here, because its card moves to another place of the list */}
      {sp.error && <div className="err" role="alert" style={{ marginBottom: 12 }}>{tr(sp.error)}</div>}
      <Saved id={sp.saved} company={co.id} kept={sp.kept === '1'} />
      {/* Unassigned first, then visits nobody confirmed yet (audit p10): what needs the office now is on top. */}
      {(unassigned > 0 || toConfirm > 0) && <p className="sm" style={{ margin: '-4px 0 10px' }}>{unassigned > 0 && <span className="badge p">{tr('Unassigned: {n}', { n: unassigned })}</span>} {toConfirm > 0 && <span className="badge cu">{tr('To confirm: {n}', { n: toConfirm })}</span>}</p>}
      <div className="list">
        {(() => {
          // what waits for the office comes first: no technician, an ask, a request to confirm, a time to set (a visit under
          // way needs nothing from the office). Four cards show, and every job with no technician or with an ask (an ask's
          // link opens its card); the rest open with "Show more", so the phone page stays short.
          const under = (b: any) => ['on_the_way', 'in_progress'].includes(b.status);
          const rank = (b: any) => { const tm = timing(b); return !b.pro_id ? 0 : reqs.some((r) => r.booking_id === b.id) || visitUnclosed(b) ? 1 : b.status === 'requested' ? 2 : !under(b) && (tm.passed || tm.late || tm.askTime) ? 3 : 4; };
          const sorted = [...bookings].sort((x: any, y: any) => rank(x) - rank(y));
          const shown = Math.max(4, sorted.filter((b: any) => rank(b) <= 1).length);
          const jobCard = (b: any) => { const ask = reqs.filter((r) => r.booking_id === b.id);
          const tm = timing(b, now, ask.length > 0);
          const since = askedAt.get(b.id) ?? b.created_at;
          // The client asked for another technician: the office's pick applies at once (no proposal to the client), and
          // the technician on it now is not offered again ("Keep the technician" answers the request instead).
          const asked = ask.some((r) => r.kind === 'other_tech');
          const proposal = Boolean(b.pro) && tm.byClient && !asked;
          const timeMode = tm.clientPicks || proposal ? 'none' : tm.askTime || tm.passed || tm.late ? 'required' : 'optional';
          const opts = assignOptions(plan, b, tr, timeMode !== 'none' && !asked);
          const ph = clientPhone(b);
          // A settled visit (a technician on it, no ask open, its time still good) keeps its form folded: the phone page
          // stays short, and what waits for the office keeps its form open.
          // every card keeps its form folded behind one button (the phone page stays short); what waits for the office says
          // what to do on that button; the request card's "Give it to another technician" opens it (?open=)
          const ended = visitUnclosed(b); // its day is over: "Say how it went" is the button of the card, a new time the way beside it
          const fold = Boolean(b.pro) && !ask.length && (ended || (!tm.passed && !tm.late && !tm.askTime));
          const act = !b.pro ? 'Assign technician…' : proposal ? 'Propose another technician…' : ask.length ? 'Give it to another technician…'
            : tm.passed || tm.late || tm.askTime ? 'Set a new time…' : 'Change technician or time…';
          // its key: when someone else changes the technician or the time, the form starts again from what is true now (an
          // auto-refresh never keeps an old pick next to the new technician, which would save over their change)
          const form = <AssignForm key={`${b.pro_id ?? ''}|${b.starts_at ?? ''}|${b.hours ?? ''}`} id={b.id} seen={b.starts_at ?? null} shown={b.pro_id ?? ''} techs={opts} notes={assignNotes(plan, b, tr)}
                    label={tr(b.pro ? (proposal ? 'Propose another technician' : asked ? 'Give it to another technician' : 'Technician (keep or change)') : 'Assign technician')}
                    choose={tr('Choose…')} time={timeMode}
                    timeLabel={tr(tm.passed ? 'New arrival time (the old one has passed)' : tm.late ? 'New arrival time (agreed with the client)' : tm.askTime ? 'Arrival time' : tm.begun ? 'New arrival time (empty: only the length changes)' : 'New arrival time (empty keeps the time)')}
                    min={nowLocal} slots={tm.clientPicks ? [] : slots} hours={b.hours ?? null} lens={lengthList(b.hours, lang)} at={b.starts_at && timeMode !== 'required' ? new Date(b.starts_at).getTime() : null}
                    button={tr(proposal ? 'Send proposal' : 'Save')}
                    words={assignWords(tr)} />;
          return (
          <div key={b.id} id={`job-${b.id}`} className="card formcard job-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span><span className="status">{tr(ended ? 'The day has passed: say how it went' : b.status === 'needs_time' && !b.quote_id ? 'Waiting for the client to pick a time' : STATUS[b.status] ?? b.status)}</span>
                <h3 style={{ margin: '4px 0' }}><Link href={`/orders/${b.id}`}>{jobName(b, lang, tr('Estimate visit'))}</Link></h3>
                <span className="mu sm">{b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : `${tr('Preferred')}: ${wishedDay(b, tr, lang)}`}{b.hours ? ` · ${lengthWords(b.hours, lang)}` : ''}{b.address ? ` · ${b.address}` : ''}{b.address && ['assigning', 'needs_time', 'requested'].includes(b.status) ? ` (${tr('area: the exact address once the visit is confirmed')})` : ''} · {shownName(b.client?.full_name || b.client_name, tr, 'Client')}{b.client?.phone && b.client.phone.replace(/\D/g, '') !== ph.tel.replace(/\D/g, '') ? ` · ${b.client.phone}` : ''}</span>
                {ph.notes && <span className="mu xs" style={{ display: 'block' }}>“{notesText(ph.notes, tr, lang)}”</span>}
                {ph.tel && <span className="xs" style={{ display: 'block' }}>{tr('Client phone:')} <a href={`tel:${ph.tel}`}>{ph.text}</a></span>}
                {b.status === 'requested' && <span className="mu xs" style={{ display: 'block' }}>⏳ {tr('waiting {t}', { t: waitFor(since, tr) })}{b.starts_at && !tm.closed ? ` · ${tr(b.quote_id && b.pro ? 'confirm by {time}' : 'closes at {time}', { time: inlineSlot(new Date(new Date(b.starts_at).getTime() - 36e5).toISOString(), tr, lang) })}` : ''}</span>}</span>
              <span className="sm">{b.pro ? <>{tr('Tech:')} <b>{b.pro.display_name}</b><br /><span className="mu xs">{tr(b.chosen_by === 'client' ? 'Chosen by client: changes need their OK' : 'Assigned by office')}</span>
                {b.chosen_by === 'office' && ['confirmed', 'needs_time'].includes(b.status) && <><br /><span className="xs">{b.tech_seen_at ? `👁 ${tr('{name} saw it at {time}', { name: b.pro.display_name.split(' ')[0], time: inlineSlot(b.tech_seen_at, tr, lang) })}` : `○ ${tr('{name} has not opened it yet', { name: b.pro.display_name.split(' ')[0] })}`}</span></>}</> : <span className="badge p">{tr("Unassigned")}</span>}</span>
            </div>
            {ended && <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href={`/orders/${b.id}#how`}>{tr('Say how it went')}</Link>}
            {ask.map((r) => <div key={r.id} className="note sm office-ask" style={{ margin: 0 }}>
              <span>{r.kind === 'cant_make' ? `🙋 ${tr('The technician can’t make it')}` : `🔄 ${tr('The client asks for another technician: your pick applies at once')}`}{r.note ? `: “${r.note}”` : ''} <span className="mu xs">· {inlineSlot(r.created_at, tr, lang)}</span></span>
              <span className="chips" style={{ marginTop: 6 }}>
                <ActionForm action={closeOfficeRequest}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="back" value="/business" /><button className="btn ghost sm">{tr('Keep the technician')}</button></ActionForm>
                <Link className="btn ghost sm" href={`/orders/${r.booking_id}`}>{tr('Open the visit')}</Link>
              </span>
              <span className="mu xs" style={{ display: 'block' }}>{under(b) ? tr('The technician is already on the way, so the visit cannot go to someone else now. Call them; to cancel the visit, open it.')
                : tr(r.kind === 'cant_make' ? 'The client does not see this. To cancel the visit, open it.' : 'The technician does not see this. To cancel the visit, open it.')}</span>
            </div>)}
            {b.proposed && !tm.closed && !['on_the_way', 'in_progress'].includes(b.status) && <div className="note">{tr('Waiting for the client to approve {name}.', { name: b.proposed.display_name })}</div>}
            {tm.late && <p className="note sm">{tr(b.quote_id && b.pro ? 'Too late to confirm: less than an hour is left. The agreed price stays, and the client picks another time.' : 'Less than an hour is left before the visit, so the time the client asked for can no longer be confirmed. The request closes by itself, and the client hears it.')}</p>}
            {['on_the_way', 'in_progress'].includes(b.status) ? <p className="mu xs">{tr('The visit is under way: the technician cannot be changed now.')}</p> : tm.closed && tm.byClient ? null
              : <details className="bd-change" open={sp.open === b.id || undefined}><summary className={fold ? 'linkbtn sm' : 'btn sm'}>{tr(act)}</summary>{form}</details>}
            {tm.clientPicks && !['on_the_way', 'in_progress'].includes(b.status) && <span className="mu xs">{tr('The client picks the time and address')}</span>}
            {b.status === 'requested' && b.pro && !tm.closed && <ActionForm action={setStatus}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value="confirmed" /><input type="hidden" name="seen_pro" value={b.pro_id} />{b.starts_at && <input type="hidden" name="seen" value={b.starts_at} />}<button className="btn ghost sm">{tr("Confirm for the technician")}</button></ActionForm>}
          </div>
        ); };
          return <>
            {sorted.slice(0, shown).map(jobCard)}
            {sorted.length > shown && <details className="more-box" open={sorted.slice(shown).some((b: any) => b.id === sp.open) || undefined}><summary className="btn ghost sm">{tr('Show {n} more', { n: sorted.length - shown })}</summary>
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
