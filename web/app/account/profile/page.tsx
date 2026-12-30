import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import AskCheck from '@/components/AskCheck';
import LicenseBox from '@/components/LicenseBox';
import { redirect } from 'next/navigation';
import ProForm, { type ProInitial } from '@/app/join/pro/ProForm';
import { getMe } from '@/lib/auth';
import { claimsLicense } from '@/lib/claims';
import { INSURANCE } from '@/lib/insurance';
import { licenseOf } from '@/lib/license-of';
import { ourFile } from '@/lib/photos';
import { handyRule } from '@/lib/pro-price';
import { insuranceSeen, knownFromRows } from '@/lib/profile-known';
import { openOffers } from '@/lib/quote-views';
import { read } from '@/lib/read';
import { dateLabel } from '@/lib/time';
import type { InsuranceKind } from '@/lib/types';
import { weekFromRows } from '@/lib/week-hours';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import Press from '@/components/Press';
import { leaveTeam } from '@/app/business/actions';
import Wrote from './Wrote';

export const generateMetadata = titled('Edit profile');
export default async function EditProfile({ searchParams }: { searchParams: Promise<{ left?: string; error?: string; biz?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/profile" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Edit profile")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/profile');
  if (!me.pro) redirect('/join/pro');
  const sp = await searchParams;
  const sb = await supabaseServer();
  const got = await Promise.all([
    sb.from('pros').select('*, company:companies(license_no, status)').eq('id', me.id).single(),
    sb.from('pro_custom_services').select('name, price, category').eq('pro_id', me.id).order('id'),
    sb.from('pro_services').select('service_id, price, active, needs_approval, jobs_count').eq('pro_id', me.id),
    sb.from('availability_rules').select('weekday, start_time, end_time').eq('pro_id', me.id),
    sb.rpc('pro_license_no', { p: me.id }), // own checked license, or the company's once the company is verified
    sb.from('pro_stats').select('reviews, jobs').eq('pro_id', me.id).maybeSingle(),
    sb.from('bookings').select('id').eq('pro_id', me.id).is('company_id', null).not('status', 'in', '(done,cancelled)').limit(1), // jobs of their own, not the company's
  ]);
  // a database that does not answer never looks like a profile without services, hours, reviews or a license
  got.forEach((r) => { read<unknown>(r); });
  const [{ data: p }, { data: own }, { data: svcs }, { data: hours }, { data: worksUnder }, { data: stats }, { data: ownJobs }] = got;
  const team = me.companies.find((c) => c.id === p.company_id && c.role !== 'owner'), offers = team?.status === 'verified' ? await openOffers(sb, me.id) : 0; // (those of the company close when its pro leaves; firm_changed, 0109)
  // a manager loses the chats of the office, not the one of their own with it (from the time as a technician or a client)
  const ownChat = team?.role === 'manager' && Boolean(read<unknown[] | null>(await sb.from('conversations').select('id').eq('client_id', me.id).eq('company_id', team.id).is('pro_id', null).limit(1))?.length);
  const lic = licenseOf(p); const company = (me.companies.find((c) => c.id === p.company_id)?.name ?? tr('Company')).replace(/\.$/, ''); // a sentence ends with it: “Bay Plumbing Inc.”
  const handy = p.trade === 'handyman', noNumber = Boolean(p.company_id) || handy; // a technician works under the company's license, a handyman without one
  // Lists saved another way may hold a list inside a list or other values: the form shows only the text items.
  const words = (a: unknown): string[] => (Array.isArray(a) ? a.flat(9) : []).filter((x): x is string => typeof x === 'string');
  const initial: ProInitial = {
    known: knownFromRows(p, svcs, hours), marks: { ...lic, unchecked: p.status === 'pending' }, reviews: Number(stats?.reviews ?? 0), minJob: p.min_job != null ? Number(p.min_job) : null, tripFee: p.trip_fee != null ? Number(p.trip_fee) : null,
    jobsDone: Number(stats?.jobs ?? 0), done: Object.fromEntries((svcs ?? []).map((x) => [x.service_id, Number(x.jobs_count ?? 0)])),
    name: p.display_name, businessName: p.business_name ?? null, nameClaims: claimsLicense(p.display_name), businessNameClaims: claimsLicense(p.business_name), inCompany: Boolean(p.company_id), companyName: me.companies.find((c) => c.id === p.company_id && c.status === 'verified')?.name, trade: p.trade, customTrade: p.custom_trade ?? null, years: p.years_exp ?? 0, area: p.area ?? '', licensed: Boolean(worksUnder), licenseWait: worksUnder || handy ? undefined : p.company_id ? 'company' : lic.state === 'pending' ? 'check' : lic.state === 'expired' && !noNumber ? 'ended' : undefined, figure: ourFile(p.figure_url), figureAccent: p.accent ?? null, baseLat: p.base_lat != null ? Number(p.base_lat) : null, baseLng: p.base_lng != null ? Number(p.base_lng) : null, radius: p.service_radius_mi ?? null, polygon: Array.isArray(p.service_polygon) ? p.service_polygon : null, languages: words(p.languages).join(', '), languageList: words(p.languages),
    bio: p.bio ?? '', experience: p.experience ?? '', skills: words(p.skills).join(', '), skillList: words(p.skills), insured: Boolean(p.insurance_claimed), idChecked: Boolean(p.id_verified),
    insuranceSeen: insuranceSeen(p) ? `${tr('Insurance')}: ${tr(INSURANCE[p.insurance_kind as InsuranceKind].seen)}${p.insurance_checked_at ? ` · ${dateLabel(p.insurance_checked_at, lang)}` : ''}` : null, uniform: p.uniform_color,
    photo: ourFile(p.photo_url), tiers: p.tiers, custom: (own ?? []).map((c) => ({ name: c.name, price: c.price != null ? Number(c.price) : null, category: c.category ?? null })),
    services: Object.fromEntries((svcs ?? []).filter((x) => x.active || x.needs_approval).map((x) => [x.service_id, x.price != null ? Number(x.price) : null])),
    days: (hours ?? []).map((h) => h.weekday), hours: weekFromRows(hours), start: hours?.[0]?.start_time?.slice(0, 5) ?? '08:00', end: hours?.[0]?.end_time?.slice(0, 5) ?? '18:00',
  };
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr("My account")}</Link> {tr("· Profile")}</div><h1 className="pt">{tr("Edit your profile")}</h1>
      <p className="mu sm">{tr("Work photos are on the")} <Link href="/account">{tr("account page")}</Link>. <Link href={`/pro/${p.slug}`}>{tr("View my public page")}</Link></p>
      {sp.left && <div className="okmsg" role="status">{tr('You left the team. You now work on your own: add your own license and hours if needed.')}</div>}
      {/* came to join as a one-person business: in a company there is no field for a name of one's own (without one it says it itself) */}
      {sp.biz === '1' && p.company_id && <div className="note" id="business-name" style={{ marginBottom: 18, scrollMarginTop: 90 }}>{tr('You already have a pro page, and it is in the team of {company}. A business name of your own can be added here once you work on your own.', { company })}</div>}
      {team && (
          <div className="note" style={{ marginBottom: 18 }}>
            {tr('You work with {company}.', { company: team.name.replace(/\.$/, '') })}{' '}
            <details className="rm-member">
              <summary className="linkbtn xs">{tr('Leave the team…')}</summary>
              <Press action={leaveTeam} nav>
                <input type="hidden" name="company" value={team.id} />
                <p className="xs mu">{team.role === 'technician' ? tr('Company jobs close for you right away; your chat with the office stays open. Your company visits that are not under way go back to the office, and the clients are told. A visit you are on the way to or have begun stays yours until it is done. Your profile, reviews and job count stay yours.')
                  : [tr('You leave the office too: company jobs and the chats of the office close for you right away.'), ownChat && tr('Your own chat with the office stays open.'), tr('Your company visits that are not under way go back to the office, and the clients are told. A visit you are on the way to or have begun stays yours until it is done. Your profile, reviews and job count stay yours.')].filter(Boolean).join(' ')}{offers > 0 && <> {tr('Your open quotes will close: {n}. The clients are told, and you can send them new ones after that.', { n: offers })}</>}</p>
                <button className="btn ghost sm">{tr('Leave the team')}</button>
              </Press>
            </details>
          </div>)}
      {p.status === 'suspended' && <div style={{ marginBottom: 12 }}><AskCheck kind="pro" id={me.id} tr={tr} lang={lang} number={p.license_no} here noNumber={noNumber} /></div>}
      {/* a message of the administrator leads here (admin_write) */}
      <div id="checks" style={{ scrollMarginTop: 90 }}><Wrote me={me.id} at="/account/profile#checks" /></div>
      {/* notes and links about the license lead here: everybody finds the words that are true for them */}
      <div id="license" style={{ scrollMarginTop: 90 }}>{noNumber
        ? <div className={`card formcard lic-box ${handy ? 'none' : lic.state}`} style={{ marginBottom: 12 }}>
            <b>{tr('CSLB license')}{lic.license && !(handy && lic.company) ? ` #${lic.license}` : ''}</b>
            <span className="sm">{handy ? p.company_id ? tr(handyRule(true))
              : `${tr(handyRule(false))} ${tr('If you hold a CSLB license, write to support@novafides.pro: the trade on your page has to change first.')}`
              : lic.company ? `✅ ${tr('You work under the license of {company}. Jobs that need a license are open to you.', { company })}`
              : lic.license ? `✅ ${tr('Checked by NovaFides. Jobs that need a license are open to you.')}`
                : tr('You work under the license of {company}. It is not checked now. Until then: jobs under $1,000 total (labor and materials), with no permit, working alone.', { company })}</span>
            {p.company_id && !handy && (ownJobs ?? []).length > 0 && <><span className="sm">{tr('You also have jobs of your own, taken before you joined the company. Its license does not cover them: the ones that need a license need your own.')}</span>
              <LicenseBox number={p.license_no ?? null} status={p.license_status ?? 'none'} auto={p.license_auto ?? null} proName={p.display_name} cslb="https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx" own /></>}
          </div>
        : <LicenseBox number={p.license_no ?? null} status={p.license_status ?? 'none'} auto={p.license_auto ?? null} proName={p.display_name} cslb="https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx" />}</div>
      <ProForm uid={me.id} initial={initial} oneBusiness={sp.biz === '1'} />
    </div></section>
  );
}
