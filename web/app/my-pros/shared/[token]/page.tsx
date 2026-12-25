import Link from 'next/link';
import { notFound } from 'next/navigation';
import Figure from '@/components/Figure';
import { TRADES, type Trade } from '@/lib/catalog';
import { getT, titled } from '@/lib/i18n';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const generateMetadata = titled('Pros a neighbor trusts', { robots: { index: false, follow: false } });
export const dynamic = 'force-dynamic';
type P = { slug: string; name: string; trade: Trade; area: string | null; photo: string | null; accent: string | null; hired: boolean };

/** A client's saved pros, opened by a secret link they shared. Shows the list only: no addresses, prices or orders. */
export default async function SharedPros({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const tr = await getT();
  if (!isLive()) notFound();
  const { data } = await (await supabaseServer()).rpc('shared_pros', { t: token });
  const d = data as { owner: string; pros: P[] } | null;
  if (!d) return <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}><h1 className="pt">{tr('This link is switched off')}</h1><p className="mu">{tr('The person who shared it has turned the link off. Ask them for a new one.')}</p><Link className="btn" href="/search">{tr('Find a pro')}</Link></div></section>;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Shared with you')}</div>
      <h1 className="pt">♥ {tr('Pros {name} trusts', { name: d.owner || tr('a neighbor') })}</h1>
      <p className="mu sm">{tr('A personal list, not an ad: nobody pays to be on it. “Hired” means a finished job on NovaFides.')}</p>
      <div className="list">
        {d.pros.map((p) => (
          <Link key={p.slug} href={`/pro/${p.slug}`} className="card bk shared-pro" style={{ ['--acc' as string]: p.accent ?? '#B57A50' }}>
            <span style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
              <span style={{ width: 56, height: 64, borderRadius: 12, overflow: 'hidden', flex: 'none', display: 'block' }}><Figure name={p.name} accent={p.accent ?? '#B57A50'} photo={p.photo} /></span>
              <span style={{ minWidth: 0 }}><b>{p.name}</b><br /><span className="mu sm">{tr(TRADES[p.trade]?.name ?? '')}{p.area ? ` · ${p.area}` : ''}</span></span>
            </span>
            {p.hired && <span className="chip">✓ {tr('Hired')}</span>}
          </Link>
        ))}
        {!d.pros.length && <div className="card empty">{tr('This list is empty for now.')}</div>}
      </div>
      <p className="mu xs" style={{ marginTop: 16 }}>{tr('Want your own list? Save pros you trust and share them with neighbors.')} <Link href="/my-pros">{tr('My pros')}</Link></p>
    </div></section>
  );
}
