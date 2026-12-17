import { getT } from '@/lib/i18n';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import CompanyForm from './CompanyForm';
import Link from 'next/link';

import { joinMeta } from '../meta';

export const generateMetadata = () => joinMeta('Register company', '/join/company');
export default async function JoinCompany() {
  const tr = await getT();
  if (isLive()) {
    const me = await getMe();
    if (!me) redirect('/login?next=/join/company');
    if (me.companies.length) redirect('/business');
  }
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr("Company")}</div><h2>{tr("Register your company")}</h2>
      {/* CSLB bulletin 24-07: a team needs a license even for small jobs; one person without a license may take them. */}
      <div className="note" style={{ margin: '0 0 14px' }}>
        <b>{tr('No CSLB license?')}</b> {tr('A company with technicians needs a license, even for small jobs. Without one you can join as a one-person business: you do every job yourself, under $1,000 in total and without a permit. Your page shows your business name and the label “No contractor license”.')}
        <br /><Link className="btn ghost sm" href="/join/pro?biz=1" style={{ marginTop: 8 }}>{tr('Join as a one-person business')}</Link>
      </div>
      <CompanyForm />
    </div></section>
  );
}
