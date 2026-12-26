import TechOnly from '@/app/business/TechOnly';
import { getT } from '@/lib/i18n';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { TRADE_KEYS } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import CompanyForm from './CompanyForm';
import Link from 'next/link';

import { joinMeta } from '../meta';

export const generateMetadata = () => joinMeta('Register company', '/join/company');
export default async function JoinCompany({ searchParams }: { searchParams: Promise<{ trade?: string }> }) {
  const tr = await getT(); let uid: string | undefined;
  // the form opens without a trade, unless the address names it (?trade=plumbing)
  const asked = (await searchParams).trade, named = TRADE_KEYS.find((t) => t === asked);
  if (isLive()) {
    const me = await getMe();
    if (!me) redirect(`/login?next=${encodeURIComponent(`/join/company${named ? `?trade=${named}` : ''}`)}`);
    if (me.companies.some((c) => c.role !== 'technician')) redirect('/business');
    // A technician (one account works in one company) gets a short explanation instead of a redirect loop via /business.
    if (me.companies[0]) return <TechOnly company={me.companies[0].name} join />;
    uid = me.id;
  }
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr("Company")}</div><h1 className="pt">{tr("Register your company")}</h1>
      {/* CSLB bulletin 24-07: a team needs a license even for small jobs; one person without a license may take them. */}
      <div className="note" style={{ margin: '0 0 14px' }}>
        <b>{tr('No CSLB license?')}</b> {tr('A company with technicians needs a license, even for small jobs. Without one you can join as a one-person business: you do every job yourself, under $1,000 in total and without a permit. Your page shows your business name and the label “No contractor license”.')}
        <br /><Link className="btn ghost sm wrapbtn" href="/join/pro?biz=1" style={{ marginTop: 8 }}>{tr('Join as a one-person business')}</Link>
      </div>
      <CompanyForm uid={uid} named={named} />
    </div></section>
  );
}
