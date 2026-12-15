import { getT } from '@/lib/i18n';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import ProForm from './ProForm';
import Link from 'next/link';
import { INVITE_PROBLEM, isTeamInvite, type InviteStatus } from '@/lib/invites';

import { joinMeta } from '../meta';

export const generateMetadata = () => joinMeta('Create pro profile', '/join/pro');
export default async function JoinPro({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const tr = await getT();
  const { invite: asked } = await searchParams;
  let invite: string | undefined;
  let problem: { text: string; company: string; manager?: boolean } | undefined;
  let companyName: string | undefined;
  let prefill: { name?: string; trade?: string; area?: string; years?: number } | undefined;
  if (!isLive()) invite = asked;
  else {
    const me = await getMe();
    if (!me) redirect(`/login?next=${encodeURIComponent(`/join/pro${asked ? `?invite=${asked}` : ''}`)}`);
    if (me.pro) redirect('/account');
    if (me.name && !me.name.includes('@')) prefill = { name: me.name }; // the name given when signing in
    // The form joins a team only with a link that still works for this person; otherwise say why and sign up alone.
    const st = asked ? ((await (await supabaseServer()).rpc('invite_status', { invite_code: asked })).data ?? { state: 'missing' }) as InviteStatus : null;
    if (st && isTeamInvite(st)) invite = asked;
    else if (st) problem = st.state === 'valid' && st.role === 'manager'
      ? { text: INVITE_PROBLEM.manager, company: st.company ?? '', manager: true }
      : { text: INVITE_PROBLEM[st.state] ?? INVITE_PROBLEM.missing, company: st.company ?? '' };
    if (invite) {
      companyName = (st as InviteStatus).company;
      const office = ((await (await supabaseServer()).rpc('invite_prefill', { invite_code: invite })).data ?? {}) as Record<string, unknown>;
      prefill = { ...prefill, ...Object.fromEntries(Object.entries(office).filter(([, v]) => v != null && v !== '')) };
    }
  }
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr(invite ? 'Technician' : 'Independent pro')}</div><h2>{tr("Create your pro profile")}</h2>
      {problem && <div className="note" role="alert" style={{ margin: '0 0 14px' }}>
        <b>{tr(problem.manager ? 'This link is an office manager invite' : 'This team invite link cannot be used')}</b><br />
        {tr(problem.text, { company: problem.company })}{' '}
        {problem.manager ? <Link href={`/invite/${asked}`}>{tr('Open the invite')}</Link> : tr('You can still sign up below as an independent pro.')}
      </div>}
      <ProForm invite={invite} companyName={companyName} prefill={prefill} />
    </div></section>
  );
}
