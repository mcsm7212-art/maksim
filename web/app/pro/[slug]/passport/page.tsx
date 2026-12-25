/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import PrintButton from '@/components/PrintButton';
import ShareLink from '@/components/ShareLink';
import { serviceById, tradeLabel } from '@/lib/catalog';
import { getPro } from '@/lib/data';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, nWord } from '@/lib/i18n-base';
import { svcName } from '@/lib/i18n-core';
import { JOBS_COUNTER_MIN } from '@/lib/levels';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const pro = await getPro((await params).slug);
  return { title: pro ? `${pro.name}: pro passport` : 'Pro passport' };
}

type Passport = {
  jobs: number; first_day: string | null; last_day: string | null; repeat_clients: number; clients: number; reviews: number; colleagues: number; warranty_jobs: number; outside: number;
  by_service: { service_id: string | null; job?: string | null; n: number }[]; skills: Record<string, number | null> | null;
};
const SKILLS = [['punctuality', 'Punctuality'], ['workmanship', 'Workmanship'], ['cleanliness', 'Cleanliness'], ['communication', 'Communication'], ['pricing', 'Pricing transparency']] as const;

/** The pro's passport: numbers that come only from finished jobs. It belongs to the person; it can be shown by link, printed or saved as a PDF. */
export default async function PassportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const pro = await getPro(slug); if (!pro) notFound();
  const tr = await getT(); const lang = await getLang();
  const { data } = isLive() && !pro.isDemo ? await (await supabaseServer()).rpc('pro_passport', { p: pro.id }) : { data: null };
  const pp = (data ?? null) as Passport | null;
  const showJobs = pro.jobs >= JOBS_COUNTER_MIN && pp != null && pp.jobs >= JOBS_COUNTER_MIN;
  const since = pro.memberSince ?? (pp?.first_day ? pp.first_day + 'T12:00:00' : null);
  const cell = (n: number | string, label: string) => <div><b className="num">{n}</b><small>{label}</small></div>;
  return (
    <section className="sec pad passport" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow noprint"><Link href={`/pro/${pro.slug}`}>← {pro.name}</Link></div>
      <header className="card pc" style={{ marginBottom: 16 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><h1 className="pt" style={{ margin: 0 }}>{pro.name}</h1><span className="mu sm">{tr(tradeLabel(pro))}{pro.area ? ` · ${pro.area}` : ''}</span><br /><LicenseTag license={pro.license} state={pro.licenseState} tr={tr} company={pro.licenseFrom === 'company'} /></span>
      </header>
      <h2 className="h3" style={{ marginTop: 0 }}>🪪 {tr('Pro passport')}</h2>
      <p className="mu sm">{tr('Built only from jobs finished through NovaFides. It belongs to the pro, not to a company: it stays with the person. Nothing here can be bought or edited by hand.')}</p>

      {!pp || pp.jobs === 0
        ? <div className="card empty">{tr(pro.isDemo ? 'This is an example profile: it has no real jobs.' : 'No finished jobs yet. The passport starts with the first finished job.')}</div>
        : <>
          <div className="card pp-grid">
            {showJobs && cell(pp.jobs, tr('finished jobs'))}
            {cell(pp.reviews, tr(pp.reviews === 1 ? 'review' : 'reviews'))}
            {cell(pp.repeat_clients, tr('clients who came back'))}
            {cell(pp.colleagues, nWord(pp.colleagues, lang, FORMS.addedBy))}
            {showJobs && pp.warranty_jobs > 0 && cell(pp.warranty_jobs, tr('jobs with a warranty from the pro'))}
          </div>
          {since && <p className="mu sm">{tr('On NovaFides since {date}', { date: dateLabel(since, lang) })}{pp.last_day ? ` · ${tr('last job')}: ${dateLabel(pp.last_day + 'T12:00:00', lang)}` : ''}</p>}

          <h2 className="h3">{tr('What was done')}</h2>
          <div className="card" style={{ padding: 14 }}>
            {pp.by_service.map((s) => { const sv = s.service_id ? serviceById(s.service_id) : undefined; return (
              <div key={s.service_id ?? `own:${s.job ?? ''}`} className="pp-row"><span>{sv ? svcName(sv, lang) : s.job || tr('Job by agreement')}</span>{showJobs && s.n > 0 && <b>{s.n}</b>}</div>); })}
          </div>

          <h2 className="h3">{tr('Skills from client reviews')}</h2>
          {pp.reviews > 0 && pp.skills
            ? <div className="card" style={{ padding: 14 }}>{SKILLS.map(([k, l]) => <div key={k} className="pp-row"><span>{tr(l)}</span><b>{pp.skills?.[k] != null ? `★ ${Number(pp.skills[k]).toFixed(1)}` : '—'}</b></div>)}</div>
            : <div className="card empty">{tr('No reviews yet.')}</div>}
        </>}

      {pp && pp.outside > 0 && <p className="sm">📎 {tr('Also: {n} reviews from past clients for work outside NovaFides. They are kept on a separate shelf and are not part of the numbers above.', { n: pp.outside })} <Link className="noprint" href={`/pro/${pro.slug}#outside`}>{tr('Read')} →</Link></p>}

      <p className="mu xs">{showJobs && tr('Summary made on {date} from {n} finished NovaFides jobs and {r} reviews.', { date: dateLabel(new Date().toISOString(), lang), n: pp.jobs, r: pp.reviews })} {tr('Checked facts')}: {[pro.license && tr('CSLB license'), pro.verified.id && tr('Identity'), pro.verified.insured && tr('Insurance')].filter(Boolean).join(', ') || tr('none yet')}. · novafides.pro/{pro.slug}</p>
      <div className="chips noprint" style={{ marginTop: 14 }}>
        <PrintButton label={`⬇ ${tr('Print or save as PDF')}`} /><ShareLink url={`/pro/${pro.slug}/passport`} title={`${pro.name}: pro passport`} />
        <Link className="btn ghost sm" href={`/pro/${pro.slug}/jobs`}>📒 {tr('Job history')}</Link>
        <Link className="btn sm" href={`/book?pro=${pro.slug}`}>{tr('Request a time')}</Link>
      </div>
    </div></section>
  );
}
