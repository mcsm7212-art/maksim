import Link from 'next/link';
import { getT } from '@/lib/i18n';

/** The page of an address that leads nowhere (a 404 with its own words): what is missing, why it may be so, and where to go on. */
export default async function NotHere({ h, why, links }: { h: string; why: string; links: [string, string][] }) {
  const t = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ textAlign: 'center', padding: '80px 0' }}>
      <div className="eyebrow">404</div>
      <h1 className="pt">{t(h)}</h1>
      <p className="mu">{t(why)}</p>
      <p className="mu">{links.map(([href, name], i) => <span key={href}>{i > 0 && ' · '}<Link href={href}>{t(name)}</Link></span>)}</p>
    </div></section>
  );
}
