import Link from 'next/link';
import { notFound } from 'next/navigation';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { getT, titled } from '@/lib/i18n';
import { ownTrade } from '@/lib/license-of';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const generateMetadata = titled('Pros a neighbor trusts', { robots: { index: false, follow: false } });
export const dynamic = 'force-dynamic';
/** `license`: the number the pro works under (their own or their company's), `license_status`: the state of their own. */
type P = { slug: string; name: string; trade: Trade; custom_trade: string | null; license: string | null; license_status: string | null; checked: boolean; area: string | null; photo: string | null; accent: string | null; hired: boolean };

/** A client's saved pros, opened by a secret link they shared. Shows the list only: no addresses, prices or orders. */
export default async function SharedPros({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const tr = await getT();
  if (!isLive()) notFound();
  const sb = await supabaseServer();
  const { data } = await sb.rpc('shared_pros', { t: token });
  const d = data as { owner: string; pros: P[] } | null;
  if (!d) return <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}><h1 className="pt">{tr('This link is switched off')}</h1><p className="mu">{tr('The person who shared it has turned the link off. Ask them for a new one.')}</p><Link className="btn" href="/search">{tr('Find a pro')}</Link></div></section>;
  // an example profile is never shown as somebody the client trusts without its mark
  const demos = new Set((d.pros.length ? (await sb.from('pros').select('slug').eq('is_demo', true).in('slug', d.pros.map((p) => p.slug))).data ?? [] : []).map((x) => x.slug as string));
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
              <span style={{ minWidth: 0 }}><b>{p.name}</b><br /><span className="mu sm">{tr(tradeLabel({ trade: p.trade, customTrade: ownTrade(p.custom_trade, p.license) }))}{p.area ? ` · ${p.area}` : ''}</span>
                <span className="pc-badges">{demos.has(p.slug) ? <span className="badge p">{tr('Demo profile')}</span>
                  : <><LicenseTag plain license={p.license} state={p.license ? 'verified' : p.license_status === 'pending' || p.license_status === 'expired' ? p.license_status : 'none'} company={Boolean(p.license) && p.license_status !== 'verified'} tr={tr} className="lic-tag xs" />
                    {!p.checked && <span className="badge p">{tr('New · not checked yet')}</span>}</>}</span></span>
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
