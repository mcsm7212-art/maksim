import { getTheme } from '@/lib/theme';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Icon from '@/components/Icon';
import ProCard from '@/components/ProCard';
import { TRADES } from '@/lib/catalog';
import { getCompany, listPros } from '@/lib/data';
import { startChat } from '@/app/messages/actions';
import { getT } from '@/lib/i18n';
import { showStars, STARS_MIN } from '@/lib/levels';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const c = await getCompany((await params).slug);
  return { title: c?.name ?? 'Company not found' };
}

export default async function CompanyPage({ params }: Props) {
  const { slug } = await params;
  const c = await getCompany(slug);
  if (!c) notFound();
  const team = await listPros({ companySlug: slug }); const tr = await getT();
  // The office has its own score (how the visit was organized), apart from the technicians' work. Published reviews only (RLS).
  const { data: os } = isLive() && c.id ? await (await supabaseServer()).from('reviews').select('office_score').eq('company_id', c.id).not('office_score', 'is', null).limit(500) : { data: [] as { office_score: number }[] };
  const officeN = (os ?? []).length; const officeAvg = officeN ? (os ?? []).reduce((n, r) => n + Number(r.office_score), 0) / officeN : null;
  return (
    <div className={`themed ${(await getTheme()) === 'light' ? 'light' : c.base}`} style={{ ['--acc' as string]: c.accent, minHeight: '70vh' }}>
      <div className="pad"><div className="in" style={{ paddingBottom: 40 }}>
        <div className="cban">
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            {c.logoUrl ? <img src={c.logoUrl} alt="" width={74} height={74} style={{ borderRadius: 18, objectFit: 'cover' }} />
              : <span className="cmono">{c.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <div>
              <div className="eyerow"><i />{tr('{trade} company', { trade: tr(TRADES[c.trade].name) })}</div>
              <h1 style={{ margin: '6px 0 0', fontSize: 'clamp(28px,5vw,44px)' }}>{c.name}</h1>
              <div className="mu sm">{c.city}{c.since ? ` · ${tr('since {y}', { y: c.since })}` : ''}{c.license ? ` · CSLB #${c.license}` : ''}</div>
            </div>
          </div>
          <p style={{ maxWidth: '62ch' }}>{c.about}</p>
          <div className="tchips">
            {c.license && <span className="tchip"><Icon name="shield" size={15} />{tr('License verified')}</span>}
            {c.warrantyMonths > 0 && <span className="tchip"><Icon name="shield" size={15} />{tr('{n}-month labor warranty', { n: c.warrantyMonths })}</span>}
            {/* The average shows from 3 reviews (one or two mislead either way); before that, only how many there are. */}
            {c.reviewCount > 0 && <span className="tchip">{tr('Technicians')}{showStars(c) ? ` ★ ${c.rating!.toFixed(2)}` : ''} · {tr(c.reviewCount === 1 ? '{n} review' : '{n} reviews', { n: c.reviewCount })}</span>}
            {officeAvg != null && officeN > 0 && <span className="tchip" title={tr('How the office organized visits: calls, arrival windows, replacements')}>{tr('Office')}{officeN >= STARS_MIN ? ` ★ ${officeAvg.toFixed(1)}` : ''} · {tr(officeN === 1 ? '{n} rating' : '{n} ratings', { n: officeN })}</span>}
          </div>
          {/* Two ways to book a company (audit p10): leave the choice to the office, or pick the person yourself. */}
          <div className="choose2">
            <div className="card">
              <b>{tr('Let the office choose')}</b>
              <span className="mu sm">{tr('The office sends a free technician. You see who is coming in your order before the visit.')}</span>
              <div className="cta2">
                <Link className="btn" href={`/book?company=${c.slug}`}>{tr('Request a visit')} <Icon name="arrow" /></Link>
                <Link className="btn ghost" href={`/book?company=${c.slug}&estimate=1`}>{tr('Get an estimate')}</Link>
              </div>
            </div>
            <div className="card">
              <b>{tr('Choose a technician yourself')}</b>
              <span className="mu sm">{team.length ? tr('{n} technicians with photos, ratings and prices. Your request goes to the one you pick.', { n: team.length }) : tr('Technicians appear here after verification.')}</span>
              {team.length > 0 && <a className="btn ghost" href="#team">{tr('See the team')} ↓</a>}
            </div>
          </div>
          <form action={startChat} data-nav style={{ maxWidth: 520, marginTop: 10 }}><input type="hidden" name="company" value={c.slug} /><button className="btn ghost" style={{ width: '100%' }}><Icon name="chat" /> {tr('Chat with the office')}</button></form>
        </div>
        <div className="sec" id="team" style={{ paddingBottom: 0 }}>
          <div className="eyebrow acc-t">{tr('Team')}</div><h2>{tr('Choose a technician')}</h2>
          <div className="list">{team.map((p) => <ProCard key={p.id} pro={p} />)}</div>
          {!team.length && <p className="mu">{tr('Technicians appear here after verification.')}</p>}
        </div>
      </div></div>
    </div>
  );
}
