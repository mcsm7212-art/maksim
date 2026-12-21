import Link from 'next/link';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listPros } from '@/lib/data';
import AskForm from './AskForm';
import { getT, titled } from '@/lib/i18n';
import { CITIES } from '@/lib/areas';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { getLoc } from '@/lib/loc';
import { showStars } from '@/lib/levels';
import { searchRanked } from '@/lib/catalog';

export const generateMetadata = titled('Describe your job');
export default async function Ask({ searchParams }: { searchParams: Promise<{ trade?: string; q?: string; photo?: string }> }) {
  const sp = await searchParams; const tr = await getT();
  // The trade: from the link, else from what was typed ("ceiling fan" is electrical). A photo with no words and no trade
  // asks first which trade it is: guessing plumbing would offer plumbers for a broken outlet.
  const given = sp.trade && Object.hasOwn(TRADES, sp.trade) ? (sp.trade as Trade) : null;
  const guessed = !given && sp.q ? (searchRanked(sp.q, null, 1)[0]?.s.trade as Trade | undefined) ?? null : null;
  const choose = !given && !guessed && sp.photo === '1';
  const trade = (given ?? guessed ?? 'plumbing') as Trade;
  const keep = (t: Trade) => `/ask?${new URLSearchParams({ trade: t, ...(sp.photo === '1' ? { photo: '1' } : {}), ...(sp.q ? { q: sp.q.slice(0, 300) } : {}) })}`;
  const loc = await getLoc();
  const pros = (await listPros({ trade })).filter((p) => !p.isDemo && p.accepting).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const meNow = isLive() ? await getMe() : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Compare offers')}</div><h2>{tr('Describe your job')}</h2>
      <p className="mu" style={{ maxWidth: '60ch' }}>{tr('Describe the job once and choose up to 3 pros by name. Only they get it. To write to one pro, use the button on their page.')}</p>
      {choose && <b style={{ display: 'block', marginBottom: 8 }}>{tr('What kind of job is it?')}</b>}
      <div className="chips" style={{ marginBottom: 16 }}>{TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={(!choose && t === trade) ? 'true' : undefined} href={keep(t)}>{tr(TRADES[t].name)}</Link>)}</div>
      {loc.zip && !loc.city && <p className="note xs" role="status">{tr('ZIP {zip} is not in our city list yet, so the area needs confirming: pick the city by hand.', { zip: loc.zip })}</p>}
      {/* Nobody of this trade takes requests yet: say so before the client writes anything, and offer the public questions. */}
      {choose ? null : !pros.length ? <div className="card ask-none" role="status">
        <b>{tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: tr(TRADES[trade].name).toLowerCase() })}</b>
        <p className="mu sm">{tr('You can ask in Questions instead: verified pros answer there in public, for free. Or choose another trade above.')}</p>
        <div className="chips"><Link className="btn sm" href={`/questions?${new URLSearchParams({ trade, ...(sp.q ? { q: sp.q.slice(0, 140) } : {}) })}`}>{tr('Ask the pros')}</Link><Link className="btn ghost sm" href={`/search?trade=${trade}`}>{tr('Get an alert when one joins')}</Link></div>
      </div> : <AskForm key={trade} photoFirst={sp.photo === '1'} initial={sp.q} guest={isLive() && !meNow} askName={Boolean(meNow && !meNow.pro && !meNow.name.trim())} next={keep(trade)} cities={[...(loc.city && !CITIES.some((c) => c.name === loc.city) ? [loc.city] : []), ...CITIES.map((c) => c.name)]} city={loc.city ?? ''} zip={loc.zip ?? ''} none={tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: tr(TRADES[trade].name).toLowerCase() })} pros={pros.map((p) => ({ slug: p.slug, name: p.name, sub: `${p.company?.name ?? (p.inCompany ? tr('Technician at a company') : p.businessName ?? tr('Independent'))} · ${p.area} · ${p.unchecked ? tr('New · not checked yet') : (showStars(p) ? `★ ${p.rating!.toFixed(1)}` : p.reviewCount > 0 ? tr(p.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: p.reviewCount }) : tr('new'))}${p.license ? '' : ` · ${tr('jobs under $1,000')}`}` }))} />}
    </div></section>
  );
}
