import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { serviceById, TRADE_KEYS } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, dateLabel, inlineSlot, pacificParts, pacificToday, prefLabel, slotLabel } from '@/lib/time';
import { assignOptions, lateness, quickSlots, teamPlan, timing } from '@/lib/office';
import AssignForm from '@/components/AssignForm';
import { closeOfficeRequest } from '@/app/orders/actions';
import { overdueDays } from '@/lib/invoices';
import { usd } from '@/lib/money';
import { waitFor } from '@/lib/wait';
import { setStatus } from '../account/actions';
import AutoRefresh from '@/components/AutoRefresh';
import { addTechnician, answerManager, cancelInvite, inviteManager, inviteTechnician, leaveOffice, removeMember, saveOfficePhone } from './actions';
import { TEAM_WAITS } from '@/lib/invites';
import InviteShare from '@/components/InviteShare';
import { TRADES, type Trade } from '@/lib/catalog';
import Stars from '@/components/Stars';
import { reviewStars, starText } from '@/lib/reviews';
import { ReplyForm } from '@/app/account/reviews/ReviewTools';

export const generateMetadata = titled('Business');
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { assigning: 'Needs a technician', needs_time: 'Price agreed: waiting for the client to pick a time', requested: 'Waiting for technician', confirmed: 'Confirmed', on_the_way: 'On the way', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };

/** What the office filled in for an invite, as plain text (anything else in the saved data is left out). */
const prefillOf = (v: unknown) => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const txt = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 60) : '');
  return { name: txt(o.name), trade: TRADE_KEYS.find((t) => t === o.trade) ?? '', area: txt(o.area) };
};

export default async function Business({ searchParams }: { searchParams: Promise<{ error?: string; joined?: string; removed?: string; manager?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  // The arrival-time field cannot go back in time (Bay Area clock, as the database checks it).
  const np = pacificParts(new Date()); const pad = (n: number) => String(n).padStart(2, '0');
  const nowLocal = `${np.y}-${pad(np.m)}-${pad(np.d)}T${pad(np.h)}:${pad(np.min)}`;
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Business")}</h1><p className="mu">{tr("Demo mode: the business office turns on when the database is connected.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/business');
  const co = me.companies.find((c) => c.role !== 'technician');
  // Technicians join only once NovaFides has checked the company's CSLB license (the same rule as in the database).
  const teamOk = co?.status === 'verified' && /^[0-9]{5,8}$/.test((co.license_no ?? '').replace(/\s/g, ''));
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/join/company'); }
  const sp = await searchParams;
  const sb = await supabaseServer();
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  const owner = co.role === 'owner';
  const now = Date.now(); const today = pacificToday();
  const dayA = atPacific(np.y, np.m, np.d, 0), dayB = atPacific(np.y, np.m, np.d + 1, 0);
  // Open jobs: every job that waits for the office (no technician yet, or a visit nobody confirmed), however old, plus the
  // newest of the others and every job someone asked the office about; the Jobs tab counts the first kind, so the list
  // never shows fewer than the tab says.
  const JOB = '*, pro:pros!bookings_pro_id_fkey(id, display_name, slug), proposed:pros!bookings_swap_proposed_pro_fkey(display_name), client:profiles!bookings_client_id_fkey(full_name, phone)';
  const openJobs = () => sb.from('bookings').select(JOB).eq('company_id', co.id).not('status', 'in', '(done,cancelled)').order('created_at', { ascending: false });
  const [{ data: waitingJobs }, { data: newest }, { data: team }, { data: invites }, { data: staff }, { data: waiting }, { data: reqRows }, { data: dayRows }, { data: chats }, { data: unpaid }, { data: priv }] = await Promise.all([
    openJobs().or('pro_id.is.null,status.eq.requested').limit(200),
    openJobs().limit(50),
    sb.from('pros').select('id, display_name, slug, status, online_until, online_area').eq('company_id', co.id).order('display_name'),
    // unused links, the expired ones of the last 30 days too (marked, with a new link a tap away)
    sb.from('company_invites').select('code, role, email, expires_at, prefill, created_at, opened_at, created_by').eq('company_id', co.id).is('used_by', null)
      .gt('expires_at', new Date(now - 30 * 864e5).toISOString()).order('created_at', { ascending: false }),
    sb.rpc('company_staff_list', { cid: co.id }),
    owner ? sb.rpc('company_waiting_managers', { cid: co.id }) : Promise.resolve({ data: [] }),
    // what technicians and clients asked the office (0088): "can't make it", "another technician"
    sb.from('office_requests').select('id, booking_id, kind, note, author_id, created_at').eq('company_id', co.id).is('closed_at', null).order('created_at'),
    // today's visits: the day's summary and who is late
    sb.from('bookings').select('id, status, starts_at, eta_at, pro_id').eq('company_id', co.id).gte('starts_at', dayA.toISOString()).lt('starts_at', dayB.toISOString()).neq('status', 'cancelled'),
    sb.rpc('office_waiting_chats', { cid: co.id }),
    sb.from('invoices').select('id, total, status, issued_at, due_days, client_paid_at').eq('company_id', co.id).eq('status', 'sent').limit(1000),
    sb.from('company_private').select('office_phone').eq('company_id', co.id).maybeSingle(),
  ]);
  const reqs = (reqRows ?? []) as { id: string; booking_id: string; kind: 'cant_make' | 'other_tech'; note: string; author_id: string | null; created_at: string }[];
  const listed = new Set([...(waitingJobs ?? []), ...(newest ?? [])].map((b: any) => b.id));
  const askedIds = [...new Set(reqs.map((r) => r.booking_id))].filter((x) => !listed.has(x));
  const { data: askedJobs } = askedIds.length ? await openJobs().in('id', askedIds) : { data: [] as any[] };
  const bookings = [...(waitingJobs ?? []), ...(newest ?? []), ...(askedJobs ?? [])].filter((b: any, i, all) => all.findIndex((x: any) => x.id === b.id) === i);
  // when each request was last put to the technician (sent, moved by the client, or its time picked)
  const rqIds = bookings.filter((b: any) => b.status === 'requested').map((b: any) => b.id);
  const { data: asks } = rqIds.length ? await sb.from('booking_events').select('booking_id, created_at').in('booking_id', rqIds).in('type', ['created', 'rescheduled', 'time_set']).limit(1000) : { data: [] as any[] };
  const askedAt = new Map<string, string>();
  for (const e of (asks ?? []) as any[]) { const was = askedAt.get(e.booking_id); if (!was || e.created_at > was) askedAt.set(e.booking_id, e.created_at); }
  // the team as the office plans with it (next two weeks): free or busy at a visit's time, visits that day, distance
  const plan = await teamPlan(sb, co.id, new Date(now - 864e5), new Date(now + 15 * 864e5));
  // Public reviews of company jobs: the office hears about each one and can answer it here (one reply per review,
  // from the technician or the office, whoever answers first). Low marks with no answer come first.
  const { data: teamReviews } = await sb.from('reviews')
    .select('id, author_name, overall, punctuality, workmanship, cleanliness, communication, pricing, body, service_id, created_at, pro:pros(display_name, slug), review_replies(body, created_at)')
    .eq('company_id', co.id).eq('hidden', false).lte('publish_at', new Date().toISOString())
    .order('publish_at', { ascending: false }).limit(30);
  const roleOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, m.role]));
  const nameOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, m.name]));
  // Owner removes anyone but themself; a manager removes technicians.
  const canRemove = (id: string) => id !== me.id && roleOf.has(id) && roleOf.get(id) !== 'owner' && (co.role === 'owner' || roleOf.get(id) === 'technician');
  const removeBox = (id: string) => canRemove(id) && (
    <details className="rm-member">
      <summary className="linkbtn xs">{tr('Remove from team…')}</summary>
      <form action={removeMember}>
        <input type="hidden" name="company" value={co.id} /><input type="hidden" name="member" value={id} />
        <p className="xs mu">{tr('They lose access to company jobs and office chats right away. Their visits that are not under way come back to Open jobs to reassign, and the clients are told. A visit already on the way or in progress stays with them until it is done, and the day board keeps showing it. Their reviews and job count stay with them.')}</p>
        <button className="btn ghost sm">{tr('Remove from team')}</button>
      </form>
    </details>
  );
  const officeOnly = ((staff ?? []) as any[]).filter((m) => m.role !== 'technician' && !(team ?? []).some((t) => t.id === m.profile_id));
  const online = (t: any) => Boolean(t.online_until && new Date(t.online_until).getTime() > now);

  // ── what needs the office now ──
  const unassigned = bookings.filter((b: any) => !b.pro_id).length;
  const toConfirm = bookings.filter((b: any) => b.pro_id && b.status === 'requested' && !timing(b).closed).length;
  const day = (dayRows ?? []) as any[];
  const late = day.filter((b) => lateness(b, now));
  const waitChats = (chats ?? []) as { conversation_id: string; since: string }[];
  const money = ((unpaid ?? []) as any[]).map((v) => ({ total: Number(v.total), late: overdueDays(v, today), claimed: Boolean(v.client_paid_at) }));
  const sum = (xs: { total: number }[]) => Math.round(xs.reduce((n, v) => n + v.total * 100, 0)) / 100;
  const overdue = money.filter((v) => v.late > 0);
  const attention: { href: string; text: string; hot?: boolean }[] = [
    ...(unassigned ? [{ href: '#jobs', text: tr('Unassigned: {n}', { n: unassigned }), hot: true }] : []),
    ...(reqs.length ? [{ href: '#asks', text: tr('Asked the office: {n}', { n: reqs.length }), hot: true }] : []),
    ...(late.length ? [{ href: '/business/board', text: tr('Late now: {n}', { n: late.length }), hot: true }] : []),
    ...(toConfirm ? [{ href: '#jobs', text: tr('To confirm: {n}', { n: toConfirm }) }] : []),
    ...(waitChats.length ? [{ href: '/messages', text: `${tr('Chats waiting for an answer: {n}', { n: waitChats.length })} · ${tr('longest {t}', { t: waitFor(waitChats[0].since, tr) })}`, hot: now - new Date(waitChats[0].since).getTime() > 36e5 }] : []),
    ...(overdue.length ? [{ href: '/business/invoices', text: tr('Overdue invoices: {n} · {sum}', { n: overdue.length, sum: usd(sum(overdue)) }), hot: true }] : []),
    ...(money.length ? [{ href: '/business/invoices', text: tr('Unpaid invoices: {n} · {sum}', { n: money.length, sum: usd(sum(money)) }) }] : []),
  ];
  const sumDay = { done: day.filter((b) => b.status === 'done').length, working: day.filter((b) => b.status === 'in_progress').length,
    going: day.filter((b) => b.status === 'on_the_way').length, coming: day.filter((b) => b.status === 'confirmed').length,
    waiting: day.filter((b) => ['requested', 'assigning', 'needs_time'].includes(b.status)).length };
  const jobOf = new Map<string, any>(bookings.map((b: any) => [b.id, b]));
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
        <div className="mu xs">{pro?.slug ? <Link href={`/pro/${pro.slug}#reviews`}>{pro.display_name}</Link> : pro?.display_name} · {svcName(serviceById(r.service_id ?? ''), lang) || tr('Service')} · {dateLabel(r.created_at, lang)}</div>
        {r.body && <div>{r.body}</div>}
        {reply ? <div className="rv"><div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Reply')} · {dateLabel(reply.created_at, lang)}</b>{reply.body}</div></div>
          : <ReplyForm review={r.id} waitUntil={n < 3 ? new Date(new Date(r.created_at).getTime() + 36e5).toISOString() : null} />}
      </div>
    );
  };
  const techCount = (team ?? []).length;

  return (
    <section className="sec pad"><div className="in">
      <AutoRefresh seconds={30} />
      <div className="eyebrow">{tr("Business office")}</div><h1 className="pt" style={{ marginBottom: 4 }}>{co.name}</h1>
      <p className="mu sm" style={{ marginTop: 0 }}>{co.status === 'verified' ? <>{tr('Public page:')} <Link href={`/company/${co.slug}`}>/company/{co.slug}</Link></> : tr('Waiting for license verification. Your page goes public after the check.')} · <Link href="/business/profile">{tr("Edit company page")}</Link></p>
      <div className="chips" style={{ marginBottom: 14 }}>
        <Link href="/business/board" className="btn">{tr("Open day board")}</Link>
        <Link href="/business/board?view=week" className="btn ghost">{tr('Week')}</Link>
        <Link href="/business/invoices" className="btn ghost">{tr('Company invoices')}</Link>
      </div>
      {sp.error && <div className="err" role="alert">{tr(sp.error)}</div>}

      {/* what needs the office now, most urgent first; each opens where it is handled */}
      <section className="card office-now" aria-labelledby="now-h">
        <h2 id="now-h" className="do-h">{tr('Needs attention')} {attention.length > 0 && <span className="do-n">{attention.length}</span>}</h2>
        {attention.length ? <ul className="office-now-list">{attention.map((a) => <li key={a.text}><Link href={a.href} className={a.hot ? 'hot' : undefined}>{a.text} →</Link></li>)}</ul>
          : <p className="sm" style={{ margin: 0 }}>✓ {tr('Nothing waits for the office right now.')}</p>}
        <p className="mu sm office-day" style={{ margin: 0 }}>{tr('Today')}: {tr('{n} done', { n: sumDay.done })} · {tr('{n} working', { n: sumDay.working })} · {tr('{n} on the way', { n: sumDay.going })} · {tr('{n} coming up', { n: sumDay.coming })} · {tr('{n} waiting', { n: sumDay.waiting })}</p>
      </section>

      {reqs.length > 0 && <>
        <h2 className="h3" id="asks">{tr('Asked the office')}</h2>
        <div className="list">
          {reqs.map((r) => { const b = jobOf.get(r.booking_id); return (
            <div key={r.id} className="card formcard office-ask">
              <span><b>{r.kind === 'cant_make' ? tr('{name} can’t make it to a visit', { name: b?.pro?.display_name ?? nameOf.get(r.author_id ?? '') ?? tr('A technician') })
                : tr('{name} asks for another technician', { name: b?.client?.full_name?.split(' ')[0] || tr('The client') })}</b>
                <span className="mu xs"> · {inlineSlot(r.created_at, tr, lang)}</span></span>
              {b && <span className="mu sm">{svcName(serviceById(b.service_id ?? ''), lang) || tr('Estimate visit')}{b.starts_at ? ` · ${slotLabel(b.starts_at, tr).join(' · ')}` : ''}{b.pro ? ` · ${tr('Tech:')} ${b.pro.display_name}` : ''}</span>}
              {r.note && <span className="sm">“{r.note}”</span>}
              <span className="chips">
                <Link className="btn sm" href={`#job-${r.booking_id}`}>{tr('Give it to another technician')}</Link>
                <Link className="btn ghost sm" href={`/orders/${r.booking_id}`}>{tr('Open the visit')}</Link>
                <ActionForm action={closeOfficeRequest}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="back" value="/business" /><button className="btn ghost sm">{tr('Keep the technician')}</button></ActionForm>
              </span>
              <span className="mu xs">{tr(r.kind === 'cant_make' ? 'The client does not see this. To cancel the visit, open it.' : 'The technician does not see this. To cancel the visit, open it.')}</span>
            </div>); })}
        </div>
      </>}

      <h3 id="jobs" style={{ marginTop: 24 }}>{tr("Open jobs")}</h3>
      {/* Unassigned first, then visits nobody confirmed yet (audit p10): what needs the office now is on top. */}
      {(unassigned > 0 || toConfirm > 0) && <p className="sm" style={{ margin: '-4px 0 10px' }}>{unassigned > 0 && <span className="badge p">{tr('Unassigned')}: {unassigned}</span>} {toConfirm > 0 && <span className="badge cu">{tr('To confirm')}: {toConfirm}</span>}</p>}
      <div className="list">
        {[...bookings].sort((x: any, y: any) => (x.pro_id ? (x.status === 'requested' ? 1 : 2) : 0) - (y.pro_id ? (y.status === 'requested' ? 1 : 2) : 0)).map((b: any) => { const tm = timing(b);
          const ask = reqs.filter((r) => r.booking_id === b.id);
          const since = askedAt.get(b.id) ?? b.created_at;
          // The client asked for another technician: the office's pick applies at once (no proposal to the client), and
          // the technician on it now is not offered again ("Keep the technician" answers the request instead).
          const asked = ask.some((r) => r.kind === 'other_tech');
          const proposal = Boolean(b.pro) && tm.byClient && !asked;
          const timeMode = tm.clientPicks || proposal ? 'none' : tm.askTime ? 'required' : 'optional';
          const opts = assignOptions(plan, b, tr, timeMode !== 'none' && !asked);
          return (
          <div key={b.id} id={`job-${b.id}`} className="card formcard job-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span><span className="status">{tr(STATUS[b.status] ?? b.status)}</span>
                <h3 style={{ margin: '4px 0' }}><Link href={`/orders/${b.id}`}>{svcName(serviceById(b.service_id ?? ''), lang) || tr('Estimate visit')}</Link></h3>
                <span className="mu sm">{b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : `${tr('Preferred')}: ${prefLabel(b.day_pref, b.created_at, tr)}`}{b.address ? ` · ${b.address}` : ''}{b.address && ['assigning', 'needs_time', 'requested'].includes(b.status) ? ` (${tr('area: the exact address once the visit is confirmed')})` : ''} · {b.client?.full_name || tr('Client')}{b.client?.phone ? ` · ${b.client.phone}` : ''}</span>
                {b.notes && <span className="mu xs" style={{ display: 'block' }}>“{b.notes}”</span>}
                {b.status === 'requested' && <span className="mu xs" style={{ display: 'block' }}>⏳ {tr('waiting {t}', { t: waitFor(since, tr) })}{b.starts_at && !tm.closed ? ` · ${tr('closes at {time}', { time: inlineSlot(new Date(new Date(b.starts_at).getTime() - 36e5).toISOString(), tr, lang) })}` : ''}</span>}</span>
              <span className="sm">{b.pro ? <>{tr('Tech:')} <b>{b.pro.display_name}</b><br /><span className="mu xs">{tr(b.chosen_by === 'client' ? 'Chosen by client: changes need their OK' : 'Assigned by office')}</span>
                {b.chosen_by === 'office' && ['confirmed', 'needs_time'].includes(b.status) && <><br /><span className="xs">{b.tech_seen_at ? `👁 ${tr('{name} saw it at {time}', { name: b.pro.display_name.split(' ')[0], time: inlineSlot(b.tech_seen_at, tr, lang) })}` : `○ ${tr('{name} has not opened it yet', { name: b.pro.display_name.split(' ')[0] })}`}</span></>}</> : <span className="badge p">{tr("Unassigned")}</span>}</span>
            </div>
            {ask.map((r) => <p key={r.id} className="note sm" style={{ margin: 0 }}>{r.kind === 'cant_make' ? `🙋 ${tr('The technician can’t make it')}` : `🔄 ${tr('The client asks for another technician: your pick applies at once')}`}{r.note ? `: “${r.note}”` : ''}</p>)}
            {b.proposed && !tm.closed && !['on_the_way', 'in_progress'].includes(b.status) && <div className="note">{tr('Waiting for the client to approve {name}.', { name: b.proposed.display_name })}</div>}
            {tm.late && <p className="note sm">{tr('Less than an hour is left before the visit, so the time the client asked for can no longer be confirmed. The request closes by itself, and the client hears it.')}</p>}
            {['on_the_way', 'in_progress'].includes(b.status) ? <p className="mu xs">{tr('The visit is under way: the technician cannot be changed now.')}</p> : tm.closed && tm.byClient ? null
              : <AssignForm id={b.id} seen={b.starts_at ?? null} shown={b.pro_id ?? ''} techs={opts}
                  label={tr(b.pro ? (proposal ? 'Propose another technician' : asked ? 'Give it to another technician' : 'Technician (keep or change)') : 'Assign technician')}
                  choose={tr('Choose…')} time={timeMode}
                  timeLabel={tr(tm.passed ? 'New arrival time (the old one has passed)' : tm.late ? 'New arrival time (agreed with the client)' : tm.askTime ? 'Arrival time' : 'New arrival time (empty keeps the time)')}
                  min={nowLocal} slots={tm.clientPicks ? [] : slots} at={b.starts_at ? new Date(b.starts_at).getTime() : null}
                  button={tr(proposal ? 'Send proposal' : 'Save')}
                  words={{ visit: tr('{name} already has a visit at that time.'), calendar: tr('{name} is busy at that time in their own calendar.'), off: tr('{name} does not work that day.'), hours: tr('That time is outside the hours of {name}.'), pick: tr('Ready times') }} />}
            {tm.clientPicks && !['on_the_way', 'in_progress'].includes(b.status) && <span className="mu xs">{tr('The client picks the time and address')}</span>}
            {b.status === 'requested' && b.pro && !tm.closed && <ActionForm action={setStatus}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value="confirmed" />{b.starts_at && <input type="hidden" name="seen" value={b.starts_at} />}<button className="btn ghost sm">{tr("Confirm for the technician")}</button></ActionForm>}
          </div>
        ); })}
        {!bookings.length && <div className="card empty">{tr("No open jobs.")}</div>}
      </div>

      <h3 id="reviews" style={{ marginTop: 30 }}>{tr('Reviews of team jobs')}</h3>
      <p className="mu xs" style={{ marginTop: -4 }}>{tr('The newest public reviews of jobs done for the company, low marks with no answer first. The technician or the office can reply once; the reply shows under the review on the technician’s page.')}</p>
      <div className="list">
        {reviews.slice(0, 5).map(reviewCard)}
        {reviews.length > 5 && <details className="more-box"><summary className="btn ghost sm">{tr('Show {n} more', { n: reviews.length - 5 })}</summary><div className="list" style={{ marginTop: 10 }}>{reviews.slice(5).map(reviewCard)}</div></details>}
        {!reviews.length && <div className="card empty">{tr('No public reviews of team jobs yet.')}</div>}
      </div>

      <h3 id="team" style={{ marginTop: 30 }}>{tr("Team")}</h3>
      <div className="list">
        {sp.removed && <div className="okmsg" role="status">{tr('Removed from the team. Their office access is closed.')}</div>}
        {sp.manager && <div className="okmsg" role="status">{tr(sp.manager === 'yes' ? 'Approved: the new manager has office access now.' : 'Declined: the person gets no office access.')}</div>}
        {((waiting ?? []) as { code: string; name: string; email: string | null }[]).map((w) => (
          <div key={w.code} className="card formcard wait-mgr">
            <span className="sm"><b>{w.name}</b> {w.email && <span className="mu">· {w.email}</span>}<br />
              {tr('Accepted your manager invite and waits for your answer. A manager sees all jobs, the day board and the office chats, and assigns technicians.')}</span>
            <form action={answerManager} className="chips">
              <input type="hidden" name="code" value={w.code} />
              <button className="btn sm" name="answer" value="yes">{tr('Approve')}</button>
              <button className="btn ghost sm" name="answer" value="no">{tr('Decline')}</button>
            </form>
          </div>))}
        {officeOnly.map((m: any) => <div key={m.profile_id} className="card bk"><span><b>{m.name}</b> <span className="badge">{tr(m.role === 'owner' ? 'Owner' : 'Manager')}</span><br /><span className="mu xs">{tr('Office access: jobs, day board and office chats')}</span>{removeBox(m.profile_id)}</span></div>)}
        {(team ?? []).map((t) => { const today = day.filter((b) => b.pro_id === t.id); return (
          <div key={t.id} className="card bk team-card"><span>
            <b><Link href={`/pro/${t.slug}`}>{t.display_name}</Link></b> {roleOf.get(t.id) && roleOf.get(t.id) !== 'technician' && <span className="badge">{tr(roleOf.get(t.id) === 'owner' ? 'Owner' : 'Manager')}</span>}
            {t.status !== 'verified' && <span className="badge p">{tr(t.status === 'suspended' ? 'Not approved: takes no visits' : 'Not checked yet: no visits until the check')}</span>}
            <br /><span className="xs" style={{ color: online(t) ? 'var(--ok)' : undefined }}>{online(t) ? `● ${tr('online')}${t.online_area ? ` · ${t.online_area}` : ''}` : `○ ${tr('offline')}`}</span>
            <span className="mu xs"> · {today.length === 0 ? tr('no visits today') : today.length === 1 ? tr('1 visit today') : tr('{n} visits today', { n: today.length })}</span>
            {today.some((b) => b.status === 'on_the_way') && <span className="xs"> · 🚗 {tr('on the way')}</span>}
            {today.some((b) => b.status === 'in_progress') && <span className="xs"> · 🔧 {tr('working')}</span>}
            {removeBox(t.id)}</span>
          </div>); })}
        {/* the office's phone for its technicians (Today shows "Call the office"); only the team sees it */}
        <ActionForm action={saveOfficePhone} className="card formcard office-phone" keep okText>
          <input type="hidden" name="company" value={co.id} />
          <label className="f">{tr('Office phone for your technicians')}<input className="inp" name="phone" type="tel" inputMode="tel" maxLength={30} autoComplete="tel" defaultValue={(priv as any)?.office_phone ?? ''} placeholder="(650) 555-0123" /></label>
          <span className="mu xs">{tr('Your technicians see “Call the office” on their Today screen. Only your team sees this number, not clients.')}</span>
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
        </ActionForm>
        <details className="card formcard roles-memo">
          <summary style={{ cursor: 'pointer' }}><b>{tr('Who can do what')}</b> <span className="mu xs">{tr('owner, manager, technician')}</span></summary>
          <ul className="sm" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            <li><b>{tr('Owner')}</b>: {tr('everything below, plus inviting and removing managers and the company page.')}</li>
            <li><b>{tr('Manager')}</b>: {tr('all jobs, the day board and the office chats; assigns technicians, confirms and cancels visits, invites and removes technicians.')}</li>
            <li><b>{tr('Technician')}</b>: {tr('their own visits and Today; steps of the visit, photos and invoices of their jobs. They do not cancel the company’s visits: they tap “I can’t make it” and the office decides.')}</li>
          </ul>
          <p className="mu xs" style={{ margin: '8px 0 0' }}>{tr('To hand the company to a new owner, write to support@novafides.pro from the owner’s email: NovaFides checks the new owner and moves the company.')}</p>
        </details>
        {techCount > 0 && <p className="note sm" style={{ margin: 0 }}>{tr('Technicians who work for you are usually employees: in California a contractor with employees needs workers’ compensation insurance on file with the CSLB.')} <a href="https://www.cslb.ca.gov/contractors/maintain_license/Workers_Compensation.aspx" target="_blank" rel="noopener noreferrer">{tr('CSLB: workers’ compensation')} ↗</a></p>}
        {/* A technician link works only once the license is checked (the database refuses it before): until then it is not offered. */}
        {(invites ?? []).filter((i: any) => teamOk || i.role !== 'technician').map((i: any) => ({ ...i, pf: prefillOf(i.prefill), gone: new Date(i.expires_at).getTime() <= now })).map((i: any) => (
          <div key={i.code} className={`card formcard${i.gone ? ' inv-gone' : ''}`}>
            <span className="sm"><b>{i.pf.name || tr(i.role === 'manager' ? 'Invite link (manager):' : 'Invite link (technician):')}</b>{i.email && <span className="mu"> {tr('only for {email}', { email: i.email })}</span>}
              {i.pf.trade && <span className="mu"> · {tr(TRADES[i.pf.trade as Trade].name)}{i.pf.area ? ` · ${i.pf.area}` : ''}</span>}
              {i.created_by && nameOf.get(i.created_by) && <span className="mu xs"> · {tr('made by {name}', { name: nameOf.get(i.created_by)! })}</span>}
              <br />{i.gone ? <span className="badge p">{tr('Expired on {date}: make a new link', { date: dateLabel(i.expires_at, lang) })}</span>
              : <span className="inv-steps xs">
                <span className="on">✓ {tr('Link created')}</span>
                <span className={i.opened_at ? 'on' : ''}>{i.opened_at ? '✓' : '○'} {tr('Signed in with the link')}</span>
                <span>○ {tr('Joined the team')}</span>
                <span>○ {tr('Verified')}</span>
                <span className="mu">{tr('Link works until {date}', { date: dateLabel(i.expires_at, lang) })}</span>
              </span>}
              {!i.gone && <code style={{ wordBreak: 'break-all' }} className="xs">{origin}/invite/{i.code}</code>}</span>
            <span className="chips">
              {!i.gone && <InviteShare url={`${origin}/invite/${i.code}`} company={co.name} who={i.pf.name.split(' ')[0] || undefined} />}
              <form action={cancelInvite}><input type="hidden" name="code" value={i.code} /><button className="btn ghost sm">{tr(i.gone ? 'Remove' : 'Cancel the link')}</button></form>
            </span>
          </div>))}
        {!teamOk && <div className="note team-waits">{tr(TEAM_WAITS)}</div>}
        {teamOk && <details className="card formcard">
          <summary style={{ cursor: 'pointer' }}><b>+ {tr('Add a technician')}</b> <span className="mu xs">{tr('fill in the basics, the technician finishes the profile')}</span></summary>
          <form action={addTechnician} className="list" style={{ marginTop: 10 }}>
            <input type="hidden" name="company" value={co.id} />
            <div className="row2">
              <label className="f">{tr('Name clients see')}<input className="inp" name="name" required minLength={3} maxLength={60} placeholder="Mike Reyes" /></label>
              <label className="f">{tr('Trade')}<select className="inp" name="trade" defaultValue="plumbing">{TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}</select></label>
            </div>
            <div className="row2">
              <label className="f">{tr('Area you serve')}<input className="inp" name="area" maxLength={60} placeholder="Redwood City" /></label>
              <label className="f">{tr('Years of experience')}<input className="inp" name="years" type="number" min={0} max={60} /></label>
            </div>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Create the invite link')}</button>
            <span className="mu xs">{tr('Then send the link by SMS or email. The technician signs in with their own email, adds a real photo and their services, and joins your team. Reviews and job counts always belong to the technician.')}</span>
          </form>
        </details>}
        {teamOk && <form action={inviteTechnician} className="chips">
          <input type="hidden" name="company" value={co.id} />
          <button className="btn ghost sm">{tr("New technician invite")}</button>
        </form>}
        {co.role === 'manager' && <details className="card formcard leave-office">
          <summary className="linkbtn xs">{tr('Leave {company}…', { company: co.name })}</summary>
          <form action={leaveOffice}>
            <input type="hidden" name="company" value={co.id} />
            <p className="xs mu">{tr('Your office access closes right away and the owner is told. Your own account stays.')}</p>
            <button className="btn ghost sm">{tr('Leave the company')}</button>
          </form>
        </details>}
        {owner && <details className="card formcard">
          <summary style={{ cursor: 'pointer' }}><b>+ {tr('Invite an office manager')}</b> <span className="mu xs">{tr('only the owner can do this')}</span></summary>
          <form action={inviteManager} className="list" style={{ marginTop: 10 }}>
            <input type="hidden" name="company" value={co.id} />
            <label className="f">{tr('The email the manager signs in with')}<input className="inp" name="email" type="email" required maxLength={120} placeholder="office@example.com" autoComplete="off" /></label>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Create the manager invite')}</button>
            <span className="mu xs">{tr('The link works only for this email. The manager does not need a pro profile. After they accept, you approve them here, and only then the office opens to them.')}</span>
          </form>
        </details>}
      </div>
    </div></section>
  );
}
