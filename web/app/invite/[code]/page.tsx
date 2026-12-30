import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import { getMe } from '@/lib/auth';
import { NO_NAME, saveFirstName } from '@/lib/first-name';
import { LOST_PRESS, refused } from '@/lib/lost';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { INVITE_PROBLEM, type InviteStatus } from '@/lib/invites';
import { openOffers } from '@/lib/quote-views';
import { dateLabel } from '@/lib/time';

export const generateMetadata = titled('Team invite');

async function accept(_p: { error?: string } | undefined, form: FormData): Promise<{ error?: string } | undefined> {
  'use server';
  const code = String(form.get('code'));
  const sb = await supabaseServer();
  // What the invite is for is asked first: without that answer nothing is accepted, or the page after it would speak of another role.
  const asked = await sb.rpc('invite_status', { invite_code: code }); if (asked.error) return { error: LOST_PRESS };
  const st = asked.data as InviteStatus | null;
  // A manager may have no name here yet: the owner, the technicians and the history of a visit would show “NovaFides member”.
  const me = st?.role === 'manager' ? await getMe() : null, noName = me && await saveFirstName(sb, me, form);
  if (noName) return { error: noName === NO_NAME ? 'Please write your name: the owner and your colleagues see it.' : noName };
  // `leaving`: the team this page said they would leave ('' = none; not sent with an office invite, which takes nobody off a team).
  const leaving = form.get('leaving');
  const { error } = await sb.rpc('accept_invite', { invite_code: code, leaving: leaving === null ? null : String(leaving) }); if (error && !refused(error.code)) return { error: LOST_PRESS };
  const why = error?.message.replace(/^invite /, '');
  // They joined another team since this page was opened: nothing is changed, and the page says anew what joining this one means.
  if (why === 'another_team') { revalidatePath(`/invite/${code}`); return { error: ANOTHER_TEAM }; }
  // "On this team already" and "waiting for the owner": the first of two taps did it, so the second ends the same way.
  if (why && why !== 'member' && why !== 'waiting') redirect(`/invite/${code}?error=${encodeURIComponent(why)}`);
  if (st?.role === 'technician' || st?.state === 'member') {
    (await cookies()).set('nf_mode', st.role === 'manager' ? 'company' : 'pro', { path: '/', maxAge: 31536000, sameSite: 'lax' });
  }
  if (st?.role !== 'manager') redirect('/account?joined=team');
  redirect(st.state === 'member' ? '/business' : '/account?joined=wait');
}

const ANOTHER_TEAM = 'Your team has changed since this page was opened. Read above what joining means now, then press the button again.';
const ERRORS: Record<string, string> = {
  used: INVITE_PROBLEM.used,
  expired: INVITE_PROBLEM.expired,
  missing: INVITE_PROBLEM.missing,
  declined: INVITE_PROBLEM.declined,
  other_email: INVITE_PROBLEM.other_email,
  other_office: INVITE_PROBLEM.other_office,
  unchecked: INVITE_PROBLEM.unchecked,
  'needs a pro profile': 'Create your pro profile first, then open the link again.',
};

export default async function Invite({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ error?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  const { code } = await params; const { error } = await searchParams;
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Team invite')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe();
  // Before signing in, the person sees whose invite it is and whether it still works (not a bare sign-in form).
  if (!me) {
    const pv = (read<unknown>(await (await supabaseServer()).rpc('invite_preview', { invite_code: code })) ?? null) as { // (a silent database is not "no such invite")
      company: string; inviter: string | null; role: string; state: 'valid' | 'used' | 'expired'; prepared?: boolean } | null;
    const company = pv?.company ?? '';
    return (
      <section className="sec pad"><div className="in" style={{ maxWidth: 560 }}>
        <div className="eyebrow">{tr('Team invite')}</div>
        {!pv ? <><h1 className="pt">{tr('This invite link does not work')}</h1><p className="mu">{tr(INVITE_PROBLEM.missing)}</p></>
          : pv.state !== 'valid' ? <><h1 className="pt">{tr(pv.state === 'expired' ? 'This invite link has expired' : 'This invite link was already used')}</h1><p className="mu">{tr(INVITE_PROBLEM[pv.state === 'used' && pv.role === 'manager' ? 'used_manager' : pv.state], { company })}</p>
            {pv.state === 'used' && <p>{tr('Was it you? Sign in and go on.')} <Link href={`/login?next=${encodeURIComponent(`/invite/${code}`)}`}>{tr('Sign in')}&nbsp;→</Link></p>}</>
          : <>
            <h1 className="pt">{tr(pv.role === 'manager' ? '{company} invites you to its office' : '{company} invites you to its team', { company })}</h1>
            {pv.inviter && <p className="mu">{tr('Sent by {name} from {company}.', { name: pv.inviter, company })}</p>}
            <p>{tr(pv.role === 'manager'
              ? 'As an office manager you see the jobs, the schedule and the office chats, and assign technicians. You do not need a pro profile.'
              : 'As a technician you get visits from the office of {company} on your phone. Your reviews and job counts stay yours, also if you leave.', { company })}</p>
            <ol className="sm" style={{ paddingLeft: 18 }}>
              <li>{tr('Sign in with your own email: we send a 6-digit code, no password.')}</li>
              <li>{tr(pv.role === 'manager' ? 'Accept the invite: the owner approves it, then the office opens to you.' : pv.prepared ? 'Check the profile your office prepared: your name, a real photo and your services.' : 'Check your pro profile: your name, a real photo and your services.')}</li>
              {pv.role !== 'manager' && <li>{tr('Join the team: the office sees it right away.')}</li>}
            </ol>
            <p><Link className="btn" href={`/login?next=${encodeURIComponent(`/invite/${code}`)}`}>{tr('Sign in to accept')}</Link></p>
          </>}
      </div></section>
    );
  }
  const sb = await supabaseServer();
  // The office sees this stage ("signed in with the link"); a failure here must not block joining.
  try { await sb.rpc('invite_opened', { invite_code: code }); } catch { /* ignore */ }
  const st = read<InviteStatus | null>(await sb.rpc('invite_status', { invite_code: code })) ?? { state: 'missing' }; // a silent database is not "no such invite"
  const company = st.company ?? '';
  // A technician without a pro profile makes one first; the sign-up form joins the team at the end.
  if (st.state === 'valid' && st.role === 'technician' && !st.has_pro) redirect(`/join/pro?invite=${code}`);

  const box = (title: string, body: React.ReactNode) => (
    <section className="sec pad"><div className="in" style={{ maxWidth: 560 }}>
      <div className="eyebrow">{tr('Team invite')}</div>
      <h1 className="pt">{title}</h1>
      {body}
      {error && <p className="err" role="alert">{tr(ERRORS[error] ?? 'Could not join. Ask the office for a new link.', { company })}</p>}
    </div></section>
  );
  const back = <p><Link className="btn ghost sm" href="/account">{tr('My account')}</Link></p>;

  if (st.state === 'member') {
    const office = st.my_role === 'owner' || st.my_role === 'manager';
    // a link of the office that is over: nothing to send any more. A new one for a manager is the owner's.
    const over = office && (st.used ? 'used' : st.expires && Date.parse(st.expires) < Date.now() ? 'expired' : null), mine = st.role !== 'manager' || st.my_role === 'owner';
    return box(over ? tr(over === 'used' ? 'This invite link was already used' : 'This invite link has expired') : office ? tr('This is your own team’s invite link') : tr('You are already on the {company} team', { company }), <>
      <p className="mu">{over ? tr(!mine ? 'This is a link of your own team. Only the owner can make a new one for a manager.' : over === 'used' ? 'This is a link of your own team. Each link works once: for the next person make a new one on the Team page.'
        : 'This is a link of your own team. It worked until {date}: make a new one on the Team page and send that one.', { date: st.expires ? dateLabel(st.expires, lang) : '' })
        : office ? tr('Send it to the person you are inviting: they open it and sign in with their own email. You do not need to open it yourself.')
        : me.pro?.status === 'verified' ? tr('Nothing else to do: the office of {company} can already assign you jobs.', { company })
        : tr('The office can give you visits after NovaFides has checked your ID.')}</p>
      {over && mine && <p><Link className="btn" href={`/business/team#${st.role === 'manager' ? 'add-manager' : 'add-tech'}`}>{tr('Make a new link')}</Link></p>}
      {/* the owner of a small company who wanted to join it as a technician */}
      {office && st.role === 'technician' && !me.companies.some((c) => c.role !== 'technician' && c.id === me.pro?.company_id)
        && <p>{tr('Do you take visits yourself too? No link is needed for that.')} <Link href="/business/team?me=1#me-too">{tr('I also take visits')}&nbsp;→</Link></p>}
      {!office ? back : !(over && mine) && <p><Link className="btn ghost sm" href="/business/team">{tr('Back to the office')}</Link></p>}
    </>);
  }
  if (st.state === 'waiting') return box(tr('Waiting for the owner of {company}', { company }), <>
    <p className="mu">{tr('You accepted the manager invite. The owner approves it, then the office opens to you. You get a notification.')}</p>{back}</>);
  if (st.state !== 'valid') return box(tr(st.state === 'expired' ? 'This invite link has expired' : st.state === 'used' ? 'This invite link was already used' : st.state === 'declined' ? 'This invite was declined' : st.state === 'other_email' ? 'This invite is for another email' : st.state === 'other_office' ? 'You are already in another company office' : st.state === 'unchecked' ? 'This company is still being checked' : 'This invite link is not valid'), <>
    <p className="mu">{tr(INVITE_PROBLEM[st.state === 'used' && st.role === 'manager' ? 'used_manager' : st.state] ?? INVITE_PROBLEM.missing, { company })}</p>{back}</>);

  if (st.role === 'manager') return box(tr('Join {company} as an office manager', { company }), <>
    <p className="mu">{tr('Office access: open jobs, the schedule, assigning technicians and the office chat. You do not need a pro profile for this.')}</p>
    {st.my_role === 'technician' && <p className="mu">{tr('You are a technician of {company} now. As a manager you also run its office; your pro page and your visits stay with you.', { company })}</p>}
    <p className="mu">{tr('The owner of {company} confirms you after you accept. Until then the office stays closed.', { company })}</p>
    <ActionForm action={accept} className="list" keep><input type="hidden" name="code" value={code} />
      {!me.name.trim() && <label className="f">{tr('Your name')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={tr('First and last name')} /></label>}
      <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr('Accept and send to the owner')}</button></ActionForm>
  </>);
  // (an offer is one of the pro alone, or of one company: a yes to an old one would make a job nobody was told of)
  const offers = await openOffers(sb, me.id);
  return box(tr('Join {company} as a technician', { company }), <>
    <p className="mu">{tr('The office of {company} sees your schedule and assigns you jobs. Your reviews and job counts stay yours.', { company })}</p>
    {me.pro && me.pro.status !== 'verified' && <p className="mu">{tr('The office can give you visits after NovaFides has checked your ID.')}</p>}
    {st.other_company && <div className="note" role="note" style={{ margin: '10px 0' }}>⚠ {tr('You are on the {old} team now. Joining {company} takes you off the {old} team: its office is told, and your open visits for {old} go back to its office to reassign.', { old: st.other_company, company })} {tr('A visit you are on the way to or have begun stays yours until it is done.')}</div>}
    {offers > 0 && <div className="note" role="note" style={{ margin: '10px 0' }}>🧾 {tr('Your open quotes will close: {n}. The clients are told, and you can send them new ones after that.', { n: offers })}</div>}
    <ActionForm action={accept}><input type="hidden" name="code" value={code} /><input type="hidden" name="leaving" value={st.other_id ?? ''} /><button className="btn wrapbtn">{st.other_company ? tr('Leave {old} and join {company}', { old: st.other_company, company }) : tr('Join the team')}</button></ActionForm>
  </>);
}
