import Link from 'next/link';
import Ic3d from '@/components/Ic3d';
import { TRADES } from '@/lib/catalog';
import { listCompanies } from '@/lib/data';
import { getT, titled } from '@/lib/i18n';
import { showStars } from '@/lib/levels';

export const generateMetadata = titled('Companies');
export default async function Companies() {
  const list = await listCompanies(); const tr = await getT();
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr('Licensed companies')}</div><h2 className="h-ic"><Ic3d name="company" size={54} />{tr('Companies')}</h2>
      <p className="mu">{tr('Chat with the office, pick a specific technician, or let the office assign one.')}</p>
      <div className="grid3" style={{ marginTop: 16 }}>
        {list.map((c) => (
          <Link key={c.id} href={`/company/${c.slug}`} className="card trade" style={{ ['--acc' as string]: c.accent }}>
            <span className="cmono" style={{ width: 52, height: 52, fontSize: 20, borderRadius: 14 }}>{c.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
            <h3>{c.name}</h3>
            <span className="mu sm">{tr(TRADES[c.trade].name)} · {c.city}{c.since ? ` · ${tr('since {y}', { y: c.since })}` : ''}</span>
            {showStars(c) && <span className="badge cu" style={{ alignSelf: 'flex-start' }}>★ {c.rating!.toFixed(2)} · {tr('{n} reviews', { n: c.reviewCount })}</span>}
          </Link>
        ))}
        {!list.length && <div className="card empty">{tr('No companies yet.')} <Link href="/join/company">{tr('Run a company? Add it free')} →</Link></div>}
      </div>
    </div></section>
  );
}
