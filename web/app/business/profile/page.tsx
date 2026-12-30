import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import CompanyForm from '@/app/join/company/CompanyForm';
import Wrote from '@/app/account/profile/Wrote';
import AskCheck from '@/components/AskCheck';
import { getMe } from '@/lib/auth';
import { TRADES, type Trade } from '@/lib/catalog';
import { companyFromRow } from '@/lib/company-known';
import { ourFile } from '@/lib/photos';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const generateMetadata = titled('Edit company');
export default async function EditCompany() {
  if (await otherRole('company')) return <RolePrompt kind="company" back="/business/profile" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Edit company")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/business/profile');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/business'); }
  const c = read(await (await supabaseServer()).from('companies').select('*').eq('id', co.id).single());
  // Only the owner changes the page (the database keeps to it too): a manager reads what it says.
  const owner = co.role === 'owner';
  const facts: [string, React.ReactNode][] = [['Company name', c.name], ['Main trade', TRADES[c.trade as Trade] ? tr(TRADES[c.trade as Trade].name) : c.trade], ['CSLB license #', c.license_no], ['City', c.city], ['In business since', c.since_year],
    ['Labor warranty, months', c.warranty_months || null], ['About the company', c.about ? <span lang="en">{c.about}</span> : null]];
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/business">{tr("Business")}</Link> {tr("· Company")}</div><h1 className="pt">{tr(owner ? 'Edit company page' : 'Company page')}</h1>
      {owner && <Wrote me={me.id} at="/business/profile" />}
      <AskCheck kind="company" id={c.id} tr={tr} lang={lang} mayAsk={owner} number={c.license_no} here />
      {owner ? <CompanyForm uid={me.id} initial={{ name: c.name, trade: c.trade, license: c.license_no ?? '', city: c.city ?? '', since: c.since_year, warranty: c.warranty_months ?? 0, about: c.about ?? '', accent: c.accent, base: c.base_theme, logo: ourFile(c.logo_url), status: c.status, known: companyFromRow(c) }} />
        : <div className="card formcard">
          <p className="note sm" style={{ margin: 0 }}>{tr('Only the owner changes the company page. This is what stands on it now.')}</p>
          <dl className="inv-facts">{facts.map(([k, v]) => <div key={k}><dt>{tr(k)}</dt><dd>{v || <span className="mu">{tr('Not filled in yet')}</span>}</dd></div>)}</dl>
          {c.status === 'verified' && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} href={`/company/${c.slug}`}>{tr('Open the public page')}</Link>}
        </div>}
    </div></section>
  );
}
