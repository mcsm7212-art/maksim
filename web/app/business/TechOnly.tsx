import Link from 'next/link';
import { getT } from '@/lib/i18n';

/**
 * A technician opened a company-office page (or the company sign-up): say whose page it is and where their own
 * jobs are. Before, these pages sent a technician to /join/company and back to /business without end.
 */
export default async function TechOnly({ company, join = false }: { company: string; join?: boolean }) {
  const tr = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 640 }}>
      <h1 className="pt">{join ? tr('You are already on a company team') : tr('This page is for the company office')}</h1>
      <p className="mu">{join
        ? tr('You work as a technician at {company}. One account works in one company, so this account cannot register another company.', { company })
        : tr('You work as a technician at {company}. The owner and managers run the company page, the schedule and the team.', { company })}</p>
      <p><Link className="btn" href="/account">{tr('Open my jobs for today')}</Link></p>
    </div></section>
  );
}
