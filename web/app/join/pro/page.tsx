import { getT } from '@/lib/i18n';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { proOfLink } from '@/lib/social';
import ProForm from './ProForm';
import { TRADE_KEYS } from '@/lib/catalog';
import Link from 'next/link';
import { INVITE_PROBLEM, isTeamInvite, type InviteStatus } from '@/lib/invites';
import { counted, extra, read } from '@/lib/read';

import { joinMeta } from '../meta';
import { claimsLicense } from '@/lib/claims';

/** Parts of a new profile that may stay unsaved (registerPro, `lost`): the name, the place where the pro adds it again, its table. */
const PARTS = [['jobs', 'Services and your prices', '/account/profile#services', 'pro_services'], ['own', 'Your own services', '/account/profile#own-services', 'pro_custom_services'],
  ['photos', 'Photos of your work', '/account#work-photos', 'pro_photos'], ['hours', 'Working hours', '/account/work#hours', 'availability_rules']] as const;

export const generateMetadata = () => joinMeta('Create pro profile', '/join/pro');
export default async function JoinPro({ searchParams }: { searchParams: Promise<{ invite?: string; biz?: string; by?: string; trade?: string; lost?: string; joined?: string; team?: string; mate?: string }> }) {
  const tr = await getT();
  const { invite: asked, biz, by, trade: named, lost, joined, team, mate } = await searchParams;
  // the form opens without a trade: only the address (?trade=handyman) or the office that invites names one
  const trade = TRADE_KEYS.find((t) => t === named);
  let uid: string | undefined; let friend: { code: string; name: string } | undefined; // came by a colleague's link (0098)
  let invite: string | undefined;
  let problem: { text: string; company: string; manager?: boolean } | undefined;
  let companyName: string | undefined;
  let prefill: { name?: string; trade?: string; area?: string; years?: number; nameClaims?: boolean; /** the office filled it in */ office?: boolean } | undefined = trade && { trade };
  if (!isLive()) invite = asked;
  else {
    const me = await getMe();
    const query = new URLSearchParams(Object.entries({ ...(asked ? { invite: asked } : by ? { by } : biz === '1' ? { biz } : {}), ...(trade && { trade }) })).toString();
    if (!me) redirect(`/login?next=${encodeURIComponent(`/join/pro${query && `?${query}`}`)}`);
    if (me.pro && lost) {
      // The profile is made, some of its parts did not reach the database: each one still missing leads to its place.
      const sb = await supabaseServer(), named = PARTS.filter(([k]) => String(lost).split(',').includes(k));
      const have = await Promise.all(named.map(async ([, , , table]) => counted(await sb.from(table).select('pro_id', { count: 'exact', head: true }).eq('pro_id', me.id))));
      const left = named.filter((_, i) => !have[i]), next = `/account?${new URLSearchParams(Object.entries({ joined, team, mate }).filter((x): x is [string, string] => Boolean(x[1])))}`;
      if (!left.length) redirect(next);
      return (
        <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
          <h1 className="pt">{tr('Your profile is saved, but not all of it')}</h1>
          <div className="card formcard" role="alert">
            <span>⚠ {tr('These parts were not saved. Open each one and add it again.')}</span>
            <ul className="chk-steps" style={{ margin: 0, display: 'grid', gap: 10 }}>{left.map(([k, name, href]) => <li key={k} className="w"><Link href={href}>{tr(name)}</Link></li>)}</ul>
            <Link className="btn" style={{ alignSelf: 'flex-start' }} href={next}>{tr('My account')}</Link>
          </div>
        </div></section>
      );
    }
    if (me.pro) redirect(by ? `/join/by/${encodeURIComponent(by)}` : biz === '1' ? '/account/profile?biz=1#business-name' : '/account'); // (a business name is a field of the page they have)
    uid = me.id;
    const from = by ? await proOfLink(by) : null; if (from) friend = { code: by!, name: from.name };
    if (me.name && !me.name.includes('@')) prefill = { ...prefill, name: me.name }; // the name given when signing in
    // The form joins a team only with a link that still works for this person; otherwise say why and sign up alone.
    // (a database that does not answer is not a broken link: the technician would sign up alone)
    const st: InviteStatus | null = asked ? read<InviteStatus | null>(await (await supabaseServer()).rpc('invite_status', { invite_code: asked })) ?? { state: 'missing' } : null;
    if (st && isTeamInvite(st)) invite = asked;
    else if (st) problem = st.state === 'valid' && st.role === 'manager'
      ? { text: INVITE_PROBLEM.manager, company: st.company ?? '', manager: true }
      : { text: INVITE_PROBLEM[st.state] ?? INVITE_PROBLEM.missing, company: st.company ?? '' };
    if (invite) {
      companyName = (st as InviteStatus).company;
      const office = (extra(await (await supabaseServer()).rpc('invite_prefill', { invite_code: invite })) ?? {}) as Record<string, unknown>;
      // What the office filled in; only plain text and a number of years are taken (anything else is left out).
      const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : undefined);
      // A trade is taken only from the list (an own trade is not set by the office).
      const got = { name: txt(office.name), trade: TRADE_KEYS.find((t) => t === office.trade), area: txt(office.area),
        years: typeof office.years === 'number' && Number.isFinite(office.years) ? Math.max(0, Math.min(60, Math.round(office.years))) : undefined };
      prefill = { ...prefill, ...Object.fromEntries(Object.entries(got).filter(([, v]) => v !== undefined)), office: Object.values(got).some(Boolean) }; // (a bare link holds nothing: the name is the person's own)
    }
  }
  // the name the form starts with, as the server checks it (the form's first screen must match on an old iPhone too)
  if (prefill?.name) prefill = { ...prefill, nameClaims: claimsLicense(prefill.name) };
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr(invite ? 'Technician' : biz === '1' ? 'One-person business' : 'Independent pro')}</div><h1 className="pt">{tr("Create your pro profile")}</h1>
      {problem && <div className="note" role="alert" style={{ margin: '0 0 14px' }}>
        <b>{tr(problem.manager ? 'This link is an office manager invite' : 'This team invite link cannot be used')}</b><br />
        {tr(problem.text, { company: problem.company })}{' '}
        {problem.manager ? <Link href={`/invite/${asked}`}>{tr('Open the invite')}</Link> : tr('You can still sign up below as an independent pro.')}
      </div>}
      <ProForm uid={uid} invite={invite} companyName={companyName} prefill={prefill} oneBusiness={biz === '1'} friend={friend} />
    </div></section>
  );
}
