import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import TechOnly from '@/app/business/TechOnly';
import ToTop from '@/app/report/ToTop';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import AutoRefresh from '@/components/AutoRefresh';
import InviteShare from '@/components/InviteShare';
import Press from '@/components/Press';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { TRADE_KEYS, TRADES, usd, type Trade } from '@/lib/catalog';
import { TEAM_WAITS } from '@/lib/invites';
import { BARS_COLS, dayNo, pauseOf, pauseWords, standsFrom, techBars } from '@/lib/office';
import { openOffers } from '@/lib/quote-views';
import { extra, read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, dateLabel, pacificParts } from '@/lib/time';
import CardSaid from '../CardSaid';
import TechWays from '../TechWays';
import { addTechnician, answerManager, cancelInvite, inviteManager, inviteTechnician, joinOwnTeam, leaveOffice, removeMember, saveOfficePhone } from '../actions';

export const generateMetadata = titled('Team');
/* eslint-disable @typescript-eslint/no-explicit-any */

/** What the office filled in for an invite, as plain text (anything else in the saved data is left out). */
const prefillOf = (v: unknown) => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const txt = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 60) : '');
  return { name: txt(o.name), trade: TRADE_KEYS.find((t) => t === o.trade) ?? '', area: txt(o.area) };
};

// The company's team, the bottom bar's Team tab (the office page keeps the jobs, so it stays short on a phone): who works
// here (online, visits today, role), managers waiting for the owner, an owner or manager who takes visits too, the office
// phone for the technicians, invite links with their steps, adding a technician or a manager.
export default async function Team({ searchParams }: { searchParams: Promise<{ removed?: string; manager?: string; own?: string; me?: string; saved?: string; phone?: string }> }) {
  if (await otherRole('company')) return <RolePrompt kind="company" back="/business/team" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Team')}</h1><p className="mu">{tr("Demo mode: the business office turns on when the database is connected.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/business/team');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/business'); }
  // Technicians join only once NovaFides has checked the company's CSLB license (the same rule as in the database).
  const teamOk = co.status === 'verified' && /^[0-9]{5,8}$/.test((co.license_no ?? '').replace(/\s/g, ''));
  const sp = await searchParams;
  const sb = await supabaseServer();
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  const owner = co.role === 'owner';
  const now = Date.now(); const np = pacificParts(new Date());
  const dayA = atPacific(np.y, np.m, np.d, 0), dayB = atPacific(np.y, np.m, np.d + 1, 0);
  // (read strictly, lib/read.ts: a team never looks empty because the database did not answer)
  const [team, invites, staff, waiting, dayRows, priv, came, firm, offers, theirs] = await Promise.all([
    sb.from('pros').select('id, display_name, slug, status, accepting, paused_until, online_until, online_area, public_phone, ' + BARS_COLS).eq('company_id', co.id).order('display_name').then((r) => read<any[] | null>(r)),
    // unused links, the expired ones of the last 30 days too (marked, with a new link a tap away)
    sb.from('company_invites').select('code, role, email, expires_at, prefill, created_at, opened_at, created_by').eq('company_id', co.id).is('used_by', null)
      .gt('expires_at', new Date(now - 30 * 864e5).toISOString()).order('created_at', { ascending: false }).then(read),
    sb.rpc('company_staff_list', { cid: co.id }).then(read),
    owner ? sb.rpc('company_waiting_managers', { cid: co.id }).then(read) : [],
    // each technician's visits today (on the way, working), also a job of several days that lasts today
    sb.from('bookings').select('id, status, pro_id, starts_at, hours, job_hours, done_at').eq('company_id', co.id).or(standsFrom(dayA)).lt('starts_at', dayB.toISOString()).neq('status', 'cancelled').then(read),
    sb.from('company_private').select('office_phone').eq('company_id', co.id).maybeSingle().then(read),
    // (a manager may have given no name: the owner knows them by the email the invite was for)
    owner ? sb.from('company_invites').select('used_by, email').eq('company_id', co.id).eq('role', 'manager').not('used_by', 'is', null).then(read) : [],
    sb.from('companies').select('trade').eq('id', co.id).maybeSingle().then((r) => read<{ trade: string } | null>(r)),
    me.pro && co.status === 'verified' ? openOffers(sb, me.id) : 0, // (the owner's or manager's own: they close when they begin to take visits for the company, or take none any more)
    // how many quotes for the company each of the team has open: they stand in chats of the technicians' own, which the office does not read, so the database counts them (null: not known)
    co.status === 'verified' ? sb.rpc('company_open_offers', { cid: co.id }).then((r) => extra<{ pro_id: string; n: number }[] | null>(r)) : [],
  ]);
  // A manager who leaves or is removed loses the chats of the office, not the one of their own with it (from the time as a technician or a client).
  const bosses = ((staff ?? []) as any[]).filter((m) => m.role === 'manager' && (owner || m.profile_id === me.id)).map((m) => m.profile_id as string);
  const ownChat = new Set(bosses.length ? (read<{ client_id: string }[] | null>(await sb.from('conversations').select('client_id').eq('company_id', co.id).is('pro_id', null).in('client_id', bosses)) ?? []).map((c) => c.client_id) : []);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1); // (words of an invite with no name before them)
  const day = ((dayRows ?? []) as any[]).filter((b) => dayNo(b, np.y, np.m, np.d) > 0);
  const roleOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, m.role]));
  const nameOf = new Map<string, string>(((staff ?? []) as any[]).map((m) => [m.profile_id, shownName(m.name, tr, 'Team member')]));
  const mailOf = new Map<string, string>(((came ?? []) as any[]).filter((x) => x.email).map((x) => [x.used_by, x.email]));
  // Owner removes anyone but themself; a manager removes technicians.
  const canRemove = (id: string) => id !== me.id && roleOf.has(id) && roleOf.get(id) !== 'owner' && (co.role === 'owner' || roleOf.get(id) === 'technician');
  const quotesOf = (id: string) => { const n = theirs?.find((x) => x.pro_id === id)?.n ?? 0; return !theirs ? tr('If they have open quotes for the company, those close too, and the clients are told.') : n > 0 && tr('Their open quotes for the company will close: {n}. The clients are told.', { n }); };
  // `visits`: they do visits of the company (a manager without a pro page here has none, so nothing is said about them)
  const removeBox = (id: string, visits: boolean) => canRemove(id) && (
    <details className="rm-member">
      <summary className="linkbtn xs">{tr('Remove from team…')}</summary>
      <Press action={removeMember}>
        <input type="hidden" name="company" value={co.id} /><input type="hidden" name="member" value={id} /><input type="hidden" name="role" value={roleOf.get(id) ?? ''} />
        <p className="xs mu">{[tr((roleOf.get(id) ?? 'technician') === 'technician' ? 'Company jobs close to them right away; their chat with the office stays open.' : 'The office closes to them right away: jobs, schedule, office chats. Their own account stays.'),
          ownChat.has(id) && tr('Their own chat with the office stays open.'),
          visits && tr('Their visits that are not under way come back to Open jobs to reassign, and the clients are told. A visit already on the way or in progress stays with them until it is done, and the schedule keeps showing it. Their reviews and job count stay with them.'),
          visits && quotesOf(id)].filter(Boolean).join(' ')}</p>
        <button className="btn ghost sm">{tr('Remove from team')}</button>
      </Press>
    </details>
  );
  const officeOnly = ((staff ?? []) as any[]).filter((m) => m.role !== 'technician' && !(team ?? []).some((t) => t.id === m.profile_id));
  const online = (t: any) => Boolean(t.online_until && new Date(t.online_until).getTime() > now);
  const techCount = (team ?? []).length;
  const onTeam = (team ?? []).some((t) => t.id === me.id);
  // (an open link of this kind: "The link is ready: it stands above" goes with the link)
  const linkFor = (role: string) => ((invites ?? []) as any[]).some((i) => i.role === role && new Date(i.expires_at).getTime() > now);

  return (
    <section className="sec pad"><div className="in">
      <AutoRefresh seconds={30} />
      <div className="eyebrow">{tr('Business office')}</div>
      <h1 id="team" className="pt" style={{ marginBottom: 4 }}>{tr('Team')}</h1>
      <p className="mu sm" style={{ marginTop: 0 }}>{co.name} · <Link href="/business">{tr('Back to the office')}</Link></p>
      <div className="list">
        {(sp.removed || sp.manager || sp.own) && <ToTop key={`${sp.removed} ${sp.manager} ${sp.own}`} />}
        {sp.removed && <div className="okmsg" role="status">{tr(sp.removed === 'tech' ? 'Removed from the team. Any visit of theirs that is not under way is back in Open jobs.' : 'Removed from the team. Their office access is closed.')}</div>}
        {sp.manager && <div className="okmsg" role="status">{tr(sp.manager === 'yes' ? 'Approved: the new manager has office access now.' : 'Declined: the person gets no office access.')}</div>}
        {sp.own && onTeam === (sp.own === 'in') && <div className="okmsg" role="status">{tr(onTeam ? 'You are on the team now: the office can give you visits.' : 'You take no visits of the company now. Your office access stays.')}</div>}
        {teamOk && !techCount && <div className="note">{tr('Nobody can book the company yet: no technician is on the team. Make an invite link below and send it, or press “I also take visits” if you do the work yourself.')}</div>}
        {((waiting ?? []) as { code: string; name: string; email: string | null }[]).map((w) => (
          <div key={w.code} className="card formcard wait-mgr">
            <span className="sm"><b>{shownName(w.name, tr, 'New manager')}</b> {w.email && <span className="mu">· {w.email}</span>}<br />
              {tr('Accepted your manager invite and waits for your answer. A manager sees all jobs, the schedule and the office chats, and assigns technicians.')}</span>
            <Press action={answerManager} className="chips">
              <input type="hidden" name="code" value={w.code} />
              <button className="btn sm" name="answer" value="yes">{tr('Approve')}</button>
              <button className="btn ghost sm" name="answer" value="no">{tr('Decline')}</button>
            </Press>
          </div>))}
        {officeOnly.map((m: any) => <div key={m.profile_id} className="card bk"><span><b>{nameOf.get(m.profile_id)}</b> <span className="badge">{tr(m.role === 'owner' ? 'Owner' : 'Manager')}</span>{m.role === 'manager' && mailOf.has(m.profile_id) && <span className="mu xs" style={{ overflowWrap: 'anywhere' }}> · {mailOf.get(m.profile_id)}</span>}<br /><span className="mu xs">{tr('Office access: jobs, schedule and office chats')}</span>{removeBox(m.profile_id, false)}</span></div>)}
        {(team ?? []).map((t) => { const today = day.filter((b) => b.pro_id === t.id); return (
          <div key={t.id} className="card bk team-card"><span>
            <b><Link href={`/pro/${t.slug}`}>{t.display_name}</Link></b> {roleOf.get(t.id) && roleOf.get(t.id) !== 'technician' && <span className="badge">{tr(roleOf.get(t.id) === 'owner' ? 'Owner' : 'Manager')}</span>}
            {t.status !== 'verified' && <span className="badge p">{tr(t.status === 'suspended' ? 'Closed by NovaFides: takes no visits' : 'Not checked yet')}</span>}
            <br /><span className="xs" style={{ color: online(t) ? 'var(--ok)' : undefined }}>{online(t) ? `● ${tr('online')}${t.online_area ? ` · ${t.online_area}` : ''}` : `○ ${tr('offline')}`}</span>
            <span className="mu xs"> · {today.length === 0 ? tr('no visits today') : today.length === 1 ? tr('1 visit today') : tr('{n} visits today', { n: today.length })}</span>
            {today.some((b) => b.status === 'on_the_way') && <span className="xs"> · 🚗 {tr('on the way')}</span>}
            {today.some((b) => b.status === 'in_progress') && <span className="xs"> · 🔧 {tr('working')}</span>}
            {pauseOf(t).paused && t.status !== 'suspended' && <span className="xs"> · ⏸ {pauseWords(pauseOf(t), tr)}</span>}
            {t.status === 'pending' ? <><br /><span className="xs">{tr('The office can give them visits after NovaFides has checked their ID.')}</span></>
              : t.status !== 'verified' ? null
              : techBars(t) ? <><br /><span className="xs">⚠ {tr('Clients cannot book them now: their smallest job is {sum}, but they may take only jobs under $1,000. They change it in their account, in “My terms for clients”.', { sum: usd(Number(t.min_job)) })}</span></>
              : pauseOf(t).paused && <><br /><span className="xs">{tr('Clients cannot book them now. The office can still give them a visit.')}</span></>}
            {(roleOf.get(t.id) ?? 'technician') === 'technician' && <><br /><span className="mu xs">{tr('Technician: their own visits and Today; the office decides about cancels')}</span></>}
            {t.id !== me.id && <TechWays id={t.id} name={t.display_name} phone={t.public_phone || null} chat={(roleOf.get(t.id) ?? 'technician') === 'technician'} tr={tr} />}
            {removeBox(t.id, true)}
            {t.id === me.id && <details className="rm-member">
              <summary className="linkbtn xs">{tr('I no longer take visits…')}</summary>
              <Press action={joinOwnTeam}>
                <input type="hidden" name="company" value={co.id} /><input type="hidden" name="into" value="no" />
                <p className="xs mu">{tr('Your pro page leaves the company: the office cannot give you visits any more, and the company page no longer names you. Your place in the office, your reviews and your job count stay.')}{offers > 0 && <> {tr('Your open quotes will close: {n}. The clients are told, and you can send them new ones after that.', { n: offers })}</>}</p>
                <button className="btn ghost sm">{tr('I no longer take visits')}</button>
              </Press>
            </details>}</span>
          </div>); })}
        {/* the owner or a manager who does the work too: their own pro page joins the team (a technician's link is not for them) */}
        {!onTeam && <details className="card formcard me-too" id="me-too" open={sp.me === '1' || undefined}>
          <summary style={{ cursor: 'pointer' }}><b>+ {tr('I also take visits')}</b> <span className="mu xs">{tr('for an owner or a manager who does the work too')}</span></summary>
          {!me.pro ? <p className="sm">{tr('First make your own pro page. After NovaFides has checked it, come back here.')} <Link href="/join/pro">{tr('Create your pro profile')}&nbsp;→</Link></p>
            : me.pro.status !== 'verified' ? <p className="sm">{tr(me.pro.status === 'suspended' ? 'NovaFides closed your pro page. The reason and what to do stand in your account.' : 'NovaFides has not checked your pro page yet. After the check you can press the button here.')} <Link href="/account">{tr('My account')}&nbsp;→</Link></p>
            : !teamOk ? <p className="sm">{tr(TEAM_WAITS)}</p>
            : <div style={{ marginTop: 10 }}><Press action={joinOwnTeam} className="list">
              <input type="hidden" name="company" value={co.id} /><input type="hidden" name="into" value="yes" />
              <p className="sm" style={{ margin: 0 }}>{tr('Your pro page joins the company: the office can give you visits, the company page names you, and new visits that clients book with you belong to the company. Your place in the office, your reviews and your job count stay.')}{offers > 0 && <> {tr('Your open quotes will close: {n}. The clients are told, and you can send them new ones after that.', { n: offers })}</>}</p>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('I also take visits')}</button>
            </Press></div>}
        </details>}
        {/* the office's phone for its technicians (Today shows "Call the office"); only the team sees it */}
        <div className="list" id="office-phone"><CardSaid text={sp.saved === 'phone' ? tr((priv as any)?.office_phone ? 'Saved: your technicians see “Call the office” now.' : 'Removed: your technicians no longer see an office phone.') : null} at={now} />
        {(() => {
          const phoneForm = (cls: string) => <ActionForm action={saveOfficePhone} className={cls} keep at="/business/team?phone=1#office-phone">
            <input type="hidden" name="company" value={co.id} />
            <label className="f">{tr('Office phone for your technicians')}<input className="inp" name="phone" type="tel" inputMode="tel" maxLength={30} autoComplete="tel" defaultValue={(priv as any)?.office_phone ?? ''} placeholder="(650) 555-0123" /></label>
            <span className="mu xs">{tr('Your technicians see “Call the office” on their Today screen. Only your team sees this number, not clients.')}</span>
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
          </ActionForm>;
          // once set, the number shows in one line and its form opens on a tap
          return (priv as any)?.office_phone
            ? <details className="card formcard office-phone" open={sp.phone === '1' || undefined}><summary style={{ cursor: 'pointer' }}><b>{tr('Office phone for your technicians')}</b> <span className="mu xs">{(priv as any).office_phone} · {tr('change')}</span></summary>{phoneForm('list')}</details>
            : phoneForm('card formcard office-phone');
        })()}</div>
        <details className="card formcard roles-memo">
          <summary style={{ cursor: 'pointer' }}><b>{tr('Who can do what')}</b> <span className="mu xs">{tr('owner, manager, technician')}</span></summary>
          <ul className="sm" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            <li><b>{tr('Owner')}</b>: {tr('everything below, plus inviting and removing managers and the company page.')}</li>
            <li><b>{tr('Manager')}</b>: {tr('all jobs, the schedule and the office chats; assigns technicians, confirms and cancels visits, invites and removes technicians.')}</li>
            <li><b>{tr('Technician')}</b>: {tr('their own visits and Today; steps of the visit, photos and invoices of their jobs. They do not cancel the company’s visits: they tap “I can’t make it” and the office decides.')}</li>
          </ul>
          <p className="mu xs" style={{ margin: '8px 0 0' }}>{tr('To hand the company to a new owner, write to support@novafides.pro from the owner’s email: NovaFides checks the new owner and moves the company.')}</p>
        </details>
        {techCount > 0 && <p className="note sm" style={{ margin: 0 }}>{tr('Technicians who work for you are usually employees: in California a contractor with employees needs workers’ compensation insurance on file with the CSLB.')} <a href="https://www.cslb.ca.gov/contractors/maintain_license/Workers_Compensation.aspx" target="_blank" rel="noopener noreferrer">{tr('CSLB: workers’ compensation')} ↗</a></p>}
        {/* A technician link works only once the license is checked (the database refuses it before): until then it is not offered. */}
        {(invites ?? []).filter((i: any) => teamOk || i.role !== 'technician').map((i: any) => ({ ...i, pf: prefillOf(i.prefill), gone: new Date(i.expires_at).getTime() <= now })).map((i: any) => (
          <div key={i.code} className={`card formcard${i.gone ? ' inv-gone' : ''}`}>
            <span className="sm"><b>{i.pf.name || tr(i.role === 'manager' ? 'Manager invite' : 'Technician invite')}</b>{i.email && <span className="mu"> {tr('only for {email}', { email: i.email })}</span>}
              {i.pf.trade && <span className="mu"> · {tr(TRADES[i.pf.trade as Trade].name)}{i.pf.area ? ` · ${i.pf.area}` : ''}</span>}
              {i.created_by && nameOf.get(i.created_by) && <span className="mu xs"> · {tr('made by {name}', { name: nameOf.get(i.created_by)! })}</span>}
              <br />{i.gone ? <span className="badge p">{tr('Expired on {date}: make a new link', { date: dateLabel(i.expires_at, lang) })}</span>
              : <span className="inv-steps xs">
                <span className="on">✓ {tr('Link created')}</span>
                <span className={i.opened_at ? 'on' : ''}>{i.opened_at ? '✓' : '○'} {tr('Signed in with the link')}</span>
                <span>○ {tr(i.role === 'manager' ? 'Accepted the invite' : 'Joined the team')}</span>
                <span>○ {tr(i.role === 'manager' ? 'Approved by the owner' : 'ID checked by NovaFides')}</span>
                <span className="mu">{tr('Link works until {date}', { date: dateLabel(i.expires_at, lang) })}</span>
              </span>}
              {!i.gone && <code style={{ display: 'block', marginTop: 6, wordBreak: 'break-all' }} className="xs">{origin}/invite/{i.code}</code>}</span>
            <span className="chips">
              {!i.gone && <InviteShare url={`${origin}/invite/${i.code}`} title={`${co.name} · NovaFides`} text={i.role === 'manager' ? cap(tr('join the office of {company} on NovaFides: open the link and sign in with {email}.', { company: co.name, email: i.email ?? '' }))
                : ((words: string) => (i.pf.name ? `${i.pf.name.split(' ')[0]}, ${words}` : cap(words)))(tr('join {company} on NovaFides: open the link, sign in with your email and check your profile.', { company: co.name }))} />}
              <Press action={cancelInvite}><input type="hidden" name="code" value={i.code} /><button className="btn ghost sm">{tr(i.gone ? 'Remove' : 'Cancel the link')}</button></Press>
            </span>
          </div>))}
        {!teamOk && <div className="note team-waits" id="add-tech" style={{ scrollMarginTop: 90 }}>{tr(TEAM_WAITS)}</div>}
        {teamOk && <details className="card formcard" id="add-tech" style={{ scrollMarginTop: 90 }}>
          <summary style={{ cursor: 'pointer' }}><b>+ {tr('Add a technician')}</b> <span className="mu xs">{tr('fill in the basics, the technician finishes the profile')}</span></summary>
          <ActionForm action={addTechnician} draft={`tech_${co.id}`} className="list" style={{ marginTop: 10 }} okText={linkFor('technician')}>
            <input type="hidden" name="company" value={co.id} />
            <div className="row2">
              <label className="f">{tr('Name clients see')}<input className="inp" name="name" required minLength={3} maxLength={60} placeholder="Mike Reyes" /></label>
              <label className="f">{tr('Trade')}<select className="inp" name="trade" defaultValue={TRADE_KEYS.find((k) => k === firm?.trade) ?? 'plumbing'}>{TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}</select></label>
            </div>
            <div className="row2">
              <label className="f">{tr('City or area')}<input className="inp" name="area" maxLength={60} placeholder="Redwood City" /></label>
              <label className="f">{tr('Years of experience')}<input className="inp" name="years" type="number" min={0} max={60} /></label>
            </div>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Create the invite link')}</button>
            <span className="mu xs">{tr('Then send the link by SMS or email. The technician signs in with their own email, adds a real photo and their services, and joins your team. Reviews and job counts always belong to the technician.')}</span>
          </ActionForm>
        </details>}
        {teamOk && <ActionForm action={inviteTechnician} className="chips" okText={linkFor('technician')}>
          <input type="hidden" name="company" value={co.id} />
          <button className="btn ghost sm">{tr("New technician invite")}</button>
        </ActionForm>}
        {co.role === 'manager' && <details className="card formcard leave-office">
          <summary className="linkbtn xs">{tr('Leave {company}…', { company: co.name })}</summary>
          <Press action={leaveOffice}>
            <input type="hidden" name="company" value={co.id} />
            <p className="xs mu">{tr('Your office access closes right away and the owner is told. Your own account stays.')}{ownChat.has(me.id) && ` ${tr('Your own chat with the office stays open.')}`}{onTeam && ` ${tr('You are a technician of this team too: your company visits that are not under way go back to the office, and the clients are told. A visit you are on the way to or have begun stays yours until it is done.')}`}{onTeam && offers > 0 && <> {tr('Your open quotes will close: {n}. The clients are told, and you can send them new ones after that.', { n: offers })}</>}</p>
            <button className="btn ghost sm">{tr('Leave the company')}</button>
          </Press>
        </details>}
        {owner && <details className="card formcard" id="add-manager" style={{ scrollMarginTop: 90 }}>
          <summary style={{ cursor: 'pointer' }}><b>+ {tr('Invite an office manager')}</b> <span className="mu xs">{tr('only the owner can do this')}</span></summary>
          <ActionForm action={inviteManager} draft={`manager_${co.id}`} className="list" style={{ marginTop: 10 }} okText={linkFor('manager')}>
            <input type="hidden" name="company" value={co.id} />
            <label className="f">{tr('The email the manager signs in with')}<input className="inp" name="email" type="email" required maxLength={120} placeholder="office@example.com" autoComplete="off" /></label>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Create the manager invite')}</button>
            <span className="mu xs">{tr('Then send the link yourself: the site does not send it for you. The link works only for this email. The manager does not need a pro profile. After they accept, you approve them here, and only then the office opens to them.')}</span>
            {techCount > 0 && <span className="mu xs">{tr('A technician of your team can become a manager by this link too: their pro page and their visits stay with them.')}</span>}
          </ActionForm>
        </details>}
      </div>
    </div></section>
  );
}
