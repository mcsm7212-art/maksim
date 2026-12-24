import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import AutoRefresh from '@/components/AutoRefresh';
import InviteShare from '@/components/InviteShare';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { TRADE_KEYS, TRADES, type Trade } from '@/lib/catalog';
import { TEAM_WAITS } from '@/lib/invites';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, dateLabel, pacificParts } from '@/lib/time';
import { addTechnician, answerManager, cancelInvite, inviteManager, inviteTechnician, leaveOffice, removeMember, saveOfficePhone } from '../actions';

export const generateMetadata = titled('Team');
/* eslint-disable @typescript-eslint/no-explicit-any */

/** What the office filled in for an invite, as plain text (anything else in the saved data is left out). */
const prefillOf = (v: unknown) => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const txt = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 60) : '');
  return { name: txt(o.name), trade: TRADE_KEYS.find((t) => t === o.trade) ?? '', area: txt(o.area) };
};

// The company's team, the bottom bar's Team tab (the office page keeps the jobs, so it stays short on a phone): who works
// here (online, visits today, role), managers waiting for the owner, the office phone for the technicians, invite links
// with their steps, adding a technician or a manager.
export default async function Team({ searchParams }: { searchParams: Promise<{ error?: string; removed?: string; manager?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Team')}</h1><p className="mu">{tr("Demo mode: the business office turns on when the database is connected.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/business/team');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/join/company'); }
  // Technicians join only once NovaFides has checked the company's CSLB license (the same rule as in the database).
  const teamOk = co.status === 'verified' && /^[0-9]{5,8}$/.test((co.license_no ?? '').replace(/\s/g, ''));
  const sp = await searchParams;
  const sb = await supabaseServer();
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  const owner = co.role === 'owner';
  const now = Date.now(); const np = pacificParts(new Date());
  const dayA = atPacific(np.y, np.m, np.d, 0), dayB = atPacific(np.y, np.m, np.d + 1, 0);
  const [{ data: team }, { data: invites }, { data: staff }, { data: waiting }, { data: dayRows }, { data: priv }] = await Promise.all([
    sb.from('pros').select('id, display_name, slug, status, online_until, online_area').eq('company_id', co.id).order('display_name'),
    // unused links, the expired ones of the last 30 days too (marked, with a new link a tap away)
    sb.from('company_invites').select('code, role, email, expires_at, prefill, created_at, opened_at, created_by').eq('company_id', co.id).is('used_by', null)
      .gt('expires_at', new Date(now - 30 * 864e5).toISOString()).order('created_at', { ascending: false }),
    sb.rpc('company_staff_list', { cid: co.id }),
    owner ? sb.rpc('company_waiting_managers', { cid: co.id }) : Promise.resolve({ data: [] }),
    // each technician's visits today (on the way, working)
    sb.from('bookings').select('id, status, pro_id').eq('company_id', co.id).gte('starts_at', dayA.toISOString()).lt('starts_at', dayB.toISOString()).neq('status', 'cancelled'),
    sb.from('company_private').select('office_phone').eq('company_id', co.id).maybeSingle(),
  ]);
  const day = (dayRows ?? []) as any[];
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
  const techCount = (team ?? []).length;

  return (
    <section className="sec pad"><div className="in">
      <AutoRefresh seconds={30} />
      <div className="eyebrow">{tr('Business office')}</div>
      <h1 id="team" className="pt" style={{ marginBottom: 4 }}>{tr('Team')}</h1>
      <p className="mu sm" style={{ marginTop: 0 }}>{co.name} · <Link href="/business">{tr('Back to the office')}</Link></p>
      <div className="list">
        {/* the team's own buttons come back to this page: their error shows here */}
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
        {(team ?? []).map((t) => { const today = day.filter((b) => b.pro_id === t.id); return (
          <div key={t.id} className="card bk team-card"><span>
            <b><Link href={`/pro/${t.slug}`}>{t.display_name}</Link></b> {roleOf.get(t.id) && roleOf.get(t.id) !== 'technician' && <span className="badge">{tr(roleOf.get(t.id) === 'owner' ? 'Owner' : 'Manager')}</span>}
            {t.status !== 'verified' && <span className="badge p">{tr(t.status === 'suspended' ? 'Not approved: takes no visits' : 'Not checked yet: no visits until the check')}</span>}
            <br /><span className="xs" style={{ color: online(t) ? 'var(--ok)' : undefined }}>{online(t) ? `● ${tr('online')}${t.online_area ? ` · ${t.online_area}` : ''}` : `○ ${tr('offline')}`}</span>
            <span className="mu xs"> · {today.length === 0 ? tr('no visits today') : today.length === 1 ? tr('1 visit today') : tr('{n} visits today', { n: today.length })}</span>
            {today.some((b) => b.status === 'on_the_way') && <span className="xs"> · 🚗 {tr('on the way')}</span>}
            {today.some((b) => b.status === 'in_progress') && <span className="xs"> · 🔧 {tr('working')}</span>}
            {(roleOf.get(t.id) ?? 'technician') === 'technician' && <><br /><span className="mu xs">{tr('Technician: their own visits and Today; the office decides about cancels')}</span></>}
            {removeBox(t.id)}</span>
          </div>); })}
        {/* the office's phone for its technicians (Today shows "Call the office"); only the team sees it */}
        {(() => {
          const phoneForm = (cls: string) => <ActionForm action={saveOfficePhone} className={cls} keep okText>
            <input type="hidden" name="company" value={co.id} />
            <label className="f">{tr('Office phone for your technicians')}<input className="inp" name="phone" type="tel" inputMode="tel" maxLength={30} autoComplete="tel" defaultValue={(priv as any)?.office_phone ?? ''} placeholder="(650) 555-0123" /></label>
            <span className="mu xs">{tr('Your technicians see “Call the office” on their Today screen. Only your team sees this number, not clients.')}</span>
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
          </ActionForm>;
          // once set, the number shows in one line and its form opens on a tap
          return (priv as any)?.office_phone
            ? <details className="card formcard office-phone"><summary style={{ cursor: 'pointer' }}><b>{tr('Office phone for your technicians')}</b> <span className="mu xs">{(priv as any).office_phone} · {tr('change')}</span></summary>{phoneForm('list')}</details>
            : phoneForm('card formcard office-phone');
        })()}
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
              {!i.gone && <InviteShare url={`${origin}/invite/${i.code}`} title={`${co.name} · NovaFides`} text={`${i.pf.name ? `${i.pf.name.split(' ')[0]}, ` : ''}${tr('join {company} on NovaFides: open the link, sign in with your email and check your profile.', { company: co.name })}`} />}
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
