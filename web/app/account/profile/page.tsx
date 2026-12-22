import { getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import LicenseBox from '@/components/LicenseBox';
import { redirect } from 'next/navigation';
import ProForm, { type ProInitial } from '@/app/join/pro/ProForm';
import { getMe } from '@/lib/auth';
import { claimsLicense } from '@/lib/claims';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { leaveTeam } from '@/app/business/actions';

export const generateMetadata = titled('Edit profile');
export default async function EditProfile({ searchParams }: { searchParams: Promise<{ left?: string; error?: string }> }) {
  const tr = await getT();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Edit profile")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/profile');
  if (!me.pro) redirect('/join/pro');
  const sp = await searchParams;
  const sb = await supabaseServer();
  const [{ data: p }, { data: own }, { data: svcs }, { data: hours }, { data: worksUnder }] = await Promise.all([
    sb.from('pros').select('*').eq('id', me.id).single(),
    sb.from('pro_custom_services').select('name, price, category').eq('pro_id', me.id).order('id'),
    sb.from('pro_services').select('service_id, price, active, needs_approval').eq('pro_id', me.id),
    sb.from('availability_rules').select('weekday, start_time, end_time').eq('pro_id', me.id),
    sb.rpc('pro_license_no', { p: me.id }), // own checked license, or the company's once the company is verified
  ]);
  // Lists saved another way may hold a list inside a list or other values: the form shows only the text items.
  const words = (a: unknown): string[] => (Array.isArray(a) ? a.flat(9) : []).filter((x): x is string => typeof x === 'string');
  const initial: ProInitial = {
    name: p.display_name, businessName: p.business_name ?? null, nameClaims: claimsLicense(p.display_name), businessNameClaims: claimsLicense(p.business_name), inCompany: Boolean(p.company_id), companyName: me.companies.find((c) => c.id === p.company_id && c.status === 'verified')?.name, trade: p.trade, customTrade: p.custom_trade ?? null, years: p.years_exp ?? 0, area: p.area ?? '', licensed: Boolean(worksUnder), licensePending: !worksUnder && (Boolean(p.license_no) || Boolean(p.company_id)), figure: p.figure_url ?? null, figureAccent: p.accent ?? null, baseLat: p.base_lat != null ? Number(p.base_lat) : null, baseLng: p.base_lng != null ? Number(p.base_lng) : null, radius: p.service_radius_mi ?? null, polygon: Array.isArray(p.service_polygon) ? p.service_polygon : null, languages: words(p.languages).join(', '), languageList: words(p.languages),
    bio: p.bio ?? '', experience: p.experience ?? '', skills: words(p.skills).join(', '), skillList: words(p.skills), insured: p.insured, uniform: p.uniform_color,
    photo: p.photo_url, tiers: p.tiers, custom: (own ?? []).map((c) => ({ name: c.name, price: c.price != null ? Number(c.price) : null, category: c.category ?? null })),
    services: Object.fromEntries((svcs ?? []).filter((x) => x.active || x.needs_approval).map((x) => [x.service_id, x.price != null ? Number(x.price) : null])),
    days: (hours ?? []).map((h) => h.weekday), hours: Object.fromEntries((hours ?? []).map((h) => [h.weekday, { start: h.start_time.slice(0, 5), end: h.end_time.slice(0, 5) }])), start: hours?.[0]?.start_time?.slice(0, 5) ?? '08:00', end: hours?.[0]?.end_time?.slice(0, 5) ?? '18:00',
  };
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr("My account")}</Link> {tr("· Profile")}</div><h1 className="pt">{tr("Edit your profile")}</h1>
      <p className="mu sm">{tr("Work photos are on the")} <Link href="/account">{tr("account page")}</Link>. <Link href={`/pro/${p.slug}`}>{tr("View my public page")}</Link></p>
      {sp.left && <div className="okmsg" role="status">{tr('You left the team. You now work on your own: add your own license and hours if needed.')}</div>}
      {sp.error && <div className="err" role="alert">{sp.error}</div>}
      {(() => {
        const team = me.companies.find((c) => c.id === p.company_id && c.role !== 'owner');
        return team && (
          <div className="note" style={{ marginBottom: 18 }}>
            {tr('You work with {company}.', { company: team.name })}{' '}
            <details className="rm-member">
              <summary className="linkbtn xs">{tr('Leave the team…')}</summary>
              <form action={leaveTeam}>
                <input type="hidden" name="company" value={team.id} />
                <p className="xs mu">{tr('Company jobs and office chats close for you right away. Your open company visits go back to the office, and the clients are told. Your profile, reviews and job count stay yours.')}</p>
                <button className="btn ghost sm">{tr('Leave the team')}</button>
              </form>
            </details>
          </div>
        );
      })()}
      {!p.company_id && p.trade !== 'handyman' && <div id="license" style={{ scrollMarginTop: 90 }}><LicenseBox number={p.license_no ?? null} status={p.license_status ?? 'none'} auto={p.license_auto ?? null} proName={p.display_name} cslb="https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx" /></div>}
      <ProForm initial={initial} />
    </div></section>
  );
}
