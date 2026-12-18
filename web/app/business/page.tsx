import TechOnly from '@/app/business/TechOnly';
import { getLang, getT } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { serviceById, TRADE_KEYS } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, slotLabel } from '@/lib/time';
import { setStatus } from '../account/actions';
import AutoRefresh from '@/components/AutoRefresh';
import { addTechnician, answerManager, assign, inviteManager, inviteTechnician, leaveOffice, removeMember } from './actions';
import { TEAM_WAITS } from '@/lib/invites';
import InviteShare from '@/components/InviteShare';
import { TRADES, type Trade } from '@/lib/catalog';

export const metadata = { title: 'Business' };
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
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr("Business")}</h2><p className="mu">{tr("Demo mode: the business office turns on when the database is connected.")}</p></div></section>;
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
  // Open jobs: every job that waits for the office (no technician yet, or a visit nobody confirmed), however old, plus the
  // newest of the others; the Jobs tab counts the first kind, so the list never shows fewer than the tab says.
  const JOB = '*, pro:pros!bookings_pro_id_fkey(id, display_name, slug), proposed:pros!bookings_swap_proposed_pro_fkey(display_name), client:profiles!bookings_client_id_fkey(full_name, phone)';
  const openJobs = () => sb.from('bookings').select(JOB).eq('company_id', co.id).not('status', 'in', '(done,cancelled)').order('created_at', { ascending: false });
  const [{ data: waitingJobs }, { data: newest }, { data: team }, { data: invites }, { data: staff }, { data: waiting }] = await Promise.all([
    openJobs().or('pro_id.is.null,status.eq.requested').limit(200),
    openJobs().limit(50),
    sb.from('pros').select('id, display_name, slug, status, online_until').eq('company_id', co.id),
    sb.from('company_invites').select('code, role, email, expires_at, prefill, created_at, opened_at').eq('company_id', co.id).is('used_by', null).gt('expires_at', new Date().toISOString()),
    sb.rpc('company_staff_list', { cid: co.id }),
    owner ? sb.rpc('company_waiting_managers', { cid: co.id }) : Promise.resolve({ data: [] }),
  ]);
  const bookings = [...(waitingJobs ?? []), ...(newest ?? [])].filter((b: any, i, all) => all.findIndex((x: any) => x.id === b.id) === i);
  const roleOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, m.role]));
  // Owner removes anyone but themself; a manager removes technicians.
  const canRemove = (id: string) => id !== me.id && roleOf.has(id) && roleOf.get(id) !== 'owner' && (co.role === 'owner' || roleOf.get(id) === 'technician');
  const removeBox = (id: string) => canRemove(id) && (
    <details className="rm-member">
      <summary className="linkbtn xs">{tr('Remove from team…')}</summary>
      <form action={removeMember}>
        <input type="hidden" name="company" value={co.id} /><input type="hidden" name="member" value={id} />
        <p className="xs mu">{tr('They lose access to company jobs and office chats right away. Their open visits come back to Open jobs to reassign, and the clients are told. Their reviews and job count stay with them.')}</p>
        <button className="btn ghost sm">{tr('Remove from team')}</button>
      </form>
    </details>
  );
  const officeOnly = ((staff ?? []) as any[]).filter((m) => m.role !== 'technician' && !(team ?? []).some((t) => t.id === m.profile_id));
  const techs = (team ?? []).filter((t) => t.status === 'verified');

  return (
    <section className="sec pad"><div className="in">
      <AutoRefresh seconds={30} />
      <div className="eyebrow">{tr("Business office")}</div><h2 style={{ marginBottom: 4 }}>{co.name}</h2>
      <p className="mu sm" style={{ marginTop: 0 }}>{co.status === 'verified' ? <>{tr('Public page:')} <Link href={`/company/${co.slug}`}>/company/{co.slug}</Link></> : tr('Waiting for license verification. Your page goes public after the check.')} · <Link href="/business/profile">{tr("Edit company page")}</Link></p>
      <Link href="/business/board" className="btn" style={{ marginBottom: 18 }}>{tr("Open day board")}</Link>
      {sp.error && <div className="err" role="alert">{tr(sp.error)}</div>}

      <h3 id="jobs">{tr("Open jobs")}</h3>
      {/* Unassigned first, then visits nobody confirmed yet (audit p10): what needs the office now is on top. */}
      {(() => { const un = bookings.filter((b: any) => !b.pro_id).length; const rq = bookings.filter((b: any) => b.pro_id && b.status === 'requested').length;
        return (un > 0 || rq > 0) && <p className="sm" style={{ margin: '-4px 0 10px' }}>{un > 0 && <span className="badge p">{tr('Unassigned')}: {un}</span>} {rq > 0 && <span className="badge cu">{tr('To confirm')}: {rq}</span>}</p>; })()}
      <div className="list">
        {[...bookings].sort((x: any, y: any) => (x.pro_id ? (x.status === 'requested' ? 1 : 2) : 0) - (y.pro_id ? (y.status === 'requested' ? 1 : 2) : 0)).map((b: any) => (
          <div key={b.id} className="card formcard">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span><span className="status">{tr(STATUS[b.status] ?? b.status)}</span>
                <h3 style={{ margin: '4px 0' }}>{svcName(serviceById(b.service_id ?? ''), lang) || tr('Estimate visit')}</h3>
                <span className="mu sm">{b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : `${tr('Preferred')}: ${tr(b.day_pref === 'week' ? 'this week' : b.day_pref ?? 'any day')}`} · {b.address} · {b.client?.full_name || tr('Client')}{b.client?.phone ? ` · ${b.client.phone}` : ''}</span>
                {b.notes && <span className="mu xs" style={{ display: 'block' }}>“{b.notes}”</span>}</span>
              <span className="sm">{b.pro ? <>{tr('Tech:')} <b>{b.pro.display_name}</b><br /><span className="mu xs">{tr(b.chosen_by === 'client' ? 'Chosen by client: changes need their OK' : 'Assigned by office')}</span></> : <span className="badge p">{tr("Unassigned")}</span>}</span>
            </div>
            {b.proposed && <div className="note">{tr('Waiting for the client to approve {name}.', { name: b.proposed.display_name })}</div>}
            <form action={assign} className="row2" style={{ alignItems: 'end' }}>
              <input type="hidden" name="id" value={b.id} />
              <label className="f">{tr(b.pro ? (b.chosen_by === 'client' ? 'Propose another technician' : 'Change technician') : 'Assign technician')}
                <select className="inp" name="pro" required defaultValue="">
                  <option value="" disabled>{tr("Choose…")}</option>
                  {techs.filter((t) => t.id !== b.pro?.id).map((t) => <option key={t.id} value={t.id}>{t.display_name}{t.online_until && new Date(t.online_until) > new Date() ? ` · ${tr('online')}` : ''}</option>)}
                </select></label>
              {!b.starts_at && (b.quote_id && !String(b.address ?? '').trim()
                ? <span className="mu xs">{tr('The client picks the time and address')}</span>
                : <label className="f">{tr("Arrival time")}<input className="inp" type="datetime-local" name="time" /></label>)}
              <button className="btn">{tr(b.pro && b.chosen_by === 'client' ? 'Send proposal' : 'Save')}</button>
            </form>
            {b.status === 'requested' && b.pro && <ActionForm action={setStatus}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value="confirmed" /><button className="btn ghost sm">{tr("Confirm for the technician")}</button></ActionForm>}
          </div>
        ))}
        {!bookings.length && <div className="card empty">{tr("No open jobs.")}</div>}
      </div>

      <h3 id="team" style={{ marginTop: 30 }}>{tr("Team")}</h3>
      <div className="list">
        {sp.error && <div className="err" role="alert">{tr(sp.error)}</div>}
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
        {(team ?? []).map((t) => <div key={t.id} className="card bk"><span><b>{t.display_name}</b> {roleOf.get(t.id) && roleOf.get(t.id) !== 'technician' && <span className="badge">{tr(roleOf.get(t.id) === 'owner' ? 'Owner' : 'Manager')}</span>}<br /><span className="inv-steps xs"><span className="on">✓ {tr('Joined the team')}</span><span className={t.status === 'verified' ? 'on' : ''}>{t.status === 'verified' ? '✓' : '○'} {tr(t.status === 'verified' ? 'Verified' : 'waiting for verification')}</span></span>{removeBox(t.id)}</span><Link className="btn ghost sm" href={`/pro/${t.slug}`}>{tr("Profile")}</Link></div>)}
        {/* A technician link works only once the license is checked (the database refuses it before): until then it is not offered. */}
        {(invites ?? []).filter((i: any) => teamOk || i.role !== 'technician').map((i: any) => ({ ...i, pf: prefillOf(i.prefill) })).map((i: any) => (
          <div key={i.code} className="card formcard">
            <span className="sm"><b>{i.pf.name || tr(i.role === 'manager' ? 'Invite link (manager):' : 'Invite link (technician):')}</b>{i.email && <span className="mu"> {tr('only for {email}', { email: i.email })}</span>}
              {i.pf.trade && <span className="mu"> · {tr(TRADES[i.pf.trade as Trade].name)}{i.pf.area ? ` · ${i.pf.area}` : ''}</span>}
              <br /><span className="inv-steps xs">
                <span className="on">✓ {tr('Link created')}</span>
                <span className={i.opened_at ? 'on' : ''}>{i.opened_at ? '✓' : '○'} {tr('Signed in with the link')}</span>
                <span>○ {tr('Joined the team')}</span>
                <span>○ {tr('Verified')}</span>
                <span className="mu">{tr('Link works until {date}', { date: dateLabel(i.expires_at, lang) })}</span>
              </span>
              <code style={{ wordBreak: 'break-all' }} className="xs">{origin}/invite/{i.code}</code></span>
            <InviteShare url={`${origin}/invite/${i.code}`} company={co.name} who={i.pf.name.split(' ')[0] || undefined} />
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
