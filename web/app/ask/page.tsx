import Link from 'next/link';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listPros } from '@/lib/data';
import AskForm from './AskForm';
import { getT } from '@/lib/i18n';
import { CITIES } from '@/lib/areas';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { getLoc } from '@/lib/loc';

export const metadata = { title: 'Describe your job' };
export default async function Ask({ searchParams }: { searchParams: Promise<{ trade?: string; q?: string; photo?: string }> }) {
  const sp = await searchParams; const tr = await getT();
  const trade = (sp.trade && sp.trade in TRADES ? sp.trade : 'plumbing') as Trade;
  const loc = await getLoc();
  const pros = (await listPros({ trade })).filter((p) => !p.isDemo && p.accepting).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const meNow = isLive() ? await getMe() : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Compare offers')}</div><h2>{tr('Describe your job')}</h2>
      <p className="mu" style={{ maxWidth: '60ch' }}>{tr('Describe the job once and choose up to 3 pros by name. Only they get it. To write to one pro, use the button on their page.')}</p>
      <div className="chips" style={{ marginBottom: 16 }}>{TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-pressed={t === trade} href={`/ask?trade=${t}${sp.photo === '1' ? '&photo=1' : ''}`}>{tr(TRADES[t].name)}</Link>)}</div>
      {loc.zip && !loc.city && <p className="note xs" role="status">{tr('ZIP {zip} is not in our city list yet, so the area needs confirming: pick the city by hand.', { zip: loc.zip })}</p>}
      <AskForm key={trade} photoFirst={sp.photo === '1'} initial={sp.q} guest={isLive() && !meNow} askName={Boolean(meNow && !meNow.pro && !meNow.name.trim())} next={`/ask?trade=${trade}`} cities={[...(loc.city && !CITIES.some((c) => c.name === loc.city) ? [loc.city] : []), ...CITIES.map((c) => c.name)]} city={loc.city ?? ''} zip={loc.zip ?? ''} none={tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: tr(TRADES[trade].name).toLowerCase() })} pros={pros.map((p) => ({ slug: p.slug, name: p.name, sub: `${p.company?.name ?? p.businessName ?? tr('Independent')} · ${p.area} · ${p.unchecked ? tr('New · not checked yet') : `★ ${p.rating?.toFixed(2) ?? tr('new')}`}${p.license ? '' : ` · ${tr('jobs under $1,000')}`}` }))} />
    </div></section>
  );
}
