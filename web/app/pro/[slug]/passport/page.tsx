/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import PrintButton from '@/components/PrintButton';
import ShareLink from '@/components/ShareLink';
import { serviceById, tradeLabel } from '@/lib/catalog';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import { getPro, movedTo } from '@/lib/data';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, nForm, nWord } from '@/lib/i18n-base';
import { svcName } from '@/lib/i18n-core';
import { jobWords } from '@/lib/job-name';
import { JOBS_COUNTER_MIN, showStars } from '@/lib/levels';
import { takesVisits } from '@/lib/pro-price';
import { read } from '@/lib/read';
import { proRobots } from '@/lib/seo';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const pro = await getPro((await params).slug); const tr = await getT();
  return pro ? { title: tr('{name}: pro passport', { name: pro.name }), robots: proRobots(pro) } : { title: tr('Pro passport') };
}

type Passport = {
  jobs: number; first_day: string | null; last_day: string | null; repeat_clients: number; clients: number; reviews: number; colleagues: number; warranty_jobs: number; outside: number;
  by_service: { service_id: string | null; job?: string | null; n: number }[];
};
const SKILLS = [['punctuality', 'Punctuality'], ['workmanship', 'Workmanship'], ['cleanliness', 'Cleanliness'], ['communication', 'Communication'], ['pricing', 'Pricing transparency']] as const;

/** The pro's passport: numbers that come only from finished jobs. It belongs to the person; it can be shown by link, printed or saved as a PDF. */
export default async function PassportPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params; const pro = await getPro(slug); if (!pro) notFound();
  if (pro.slug !== slug) redirect(movedTo(`/pro/${pro.slug}/passport`, await searchParams)); // opened by an address the pro had before
  const tr = await getT(); const lang = await getLang();
  const me = await getMe(), kind = await navKind(me);
  const hiring = me?.id !== pro.id && (kind === 'client' || kind === 'guest');
  const data = isLive() && !pro.isDemo ? read(await (await supabaseServer()).rpc('pro_passport', { p: pro.id })) : null;
  const pp = (data ?? null) as Passport | null;
  const showJobs = pro.jobs >= JOBS_COUNTER_MIN && pp != null && pp.jobs >= JOBS_COUNTER_MIN;
  const since = pro.memberSince ?? (pp?.first_day ? pp.first_day + 'T12:00:00' : null);
  // The marks of the single skills are the ones of the profile (each review with its weight), from the same three counted
  // reviews as the stars; a skill nobody rated has no row.
  const marks = showStars(pro) ? SKILLS.flatMap(([k, l]) => (pro.skills?.[k] != null ? [[l, pro.skills[k]!] as const] : [])) : [];
  const cell = (n: number | string, label: string) => <div><b className="num">{n}</b><small>{label}</small></div>;
  return (
    <section className="sec pad passport" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow noprint"><Link href={`/pro/${pro.slug}`}>← {pro.name}</Link></div>
      <header className="card pc" style={{ marginBottom: 16 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><h1 className="pt" style={{ margin: 0 }}>{pro.name}</h1><span className="mu sm">{tr(tradeLabel(pro))}{pro.area ? ` · ${pro.area}` : ''}</span><br /><LicenseTag license={pro.license} state={pro.licenseState} tr={tr} company={pro.licenseFrom === 'company'} /></span>
      </header>
      <h2 className="h3" style={{ marginTop: 0 }}>🪪 {tr('Pro passport')}</h2>
      <p className="mu sm">{tr('The numbers come from jobs finished through NovaFides, the reviews of those clients and the friends lists of other pros. The pro cannot buy or change them. The passport belongs to the pro, not to a company: it stays with the person.')}</p>

      {!pp || pp.jobs === 0
        ? <div className="card empty">{tr(pro.isDemo ? 'This is an example profile: it has no real jobs.' : 'No finished jobs yet. The passport starts with the first finished job.')}</div>
        : <>
          <div className="card pp-grid">
            {showJobs && cell(pp.jobs, nWord(pp.jobs, lang, FORMS.doneJobs))}
            {cell(pp.reviews, nWord(pp.reviews, lang, FORMS.reviewsN))}
            {cell(pp.repeat_clients, nWord(pp.repeat_clients, lang, FORMS.cameBack))}
            {cell(pp.colleagues, nWord(pp.colleagues, lang, FORMS.addedBy))}
            {showJobs && pp.warranty_jobs > 0 && cell(pp.warranty_jobs, nWord(pp.warranty_jobs, lang, FORMS.withWarranty))}
          </div>
          {since && <p className="mu sm">{tr('On NovaFides since {date}', { date: dateLabel(since, lang) })}{pp.last_day ? ` · ${tr('last job')}: ${dateLabel(pp.last_day + 'T12:00:00', lang)}` : ''}</p>}

          <h2 className="h3">{tr('What was done')}</h2>
          <div className="card" style={{ padding: 14 }}>
            {pp.by_service.map((s) => { const sv = s.service_id ? serviceById(s.service_id) : undefined; return (
              <div key={s.service_id ?? `own:${s.job ?? ''}`} className="pp-row"><span>{sv ? svcName(sv, lang) : jobWords(s.job ?? '', lang) || tr('Job by agreement')}</span>{showJobs && s.n > 0 && <b>{s.n}</b>}</div>); })}
          </div>

          <h2 className="h3">{tr('Skills from client reviews')}</h2>
          {marks.length > 0
            ? <div className="card" style={{ padding: 14 }}>{marks.map(([l, n]) => <div key={l} className="pp-row"><span>{tr(l)}</span><b>★ {n.toFixed(1)}</b></div>)}</div>
            : <div className="card empty">{tr(!pp.reviews ? 'No reviews yet.' : showStars(pro) ? 'Clients have not rated single skills yet.' : 'Marks for single skills show from 3 reviews that count.')}</div>}
        </>}

      {pp && pp.outside > 0 && <p className="sm">📎 {nForm(pp.outside, lang, FORMS.outsideRev)} <Link className="noprint" href={`/pro/${pro.slug}#outside`}>{`${tr('Read')}\u00a0→`}</Link></p>}

      <p className="mu xs">{showJobs && tr('Summary made on {date}: {jobs}, {reviews}.', { date: dateLabel(new Date().toISOString(), lang), jobs: nForm(pp.jobs, lang, FORMS.doneJobs), reviews: nForm(pp.reviews, lang, FORMS.reviewsN) })} {tr('Checked facts')}: {[pro.license && tr('CSLB license'), pro.verified.id && tr('Identity'), pro.verified.insured && tr('Insurance')].filter((x): x is string => Boolean(x)).map((x) => x.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase())).join(', ') || tr('none yet')} · novafides.pro/{pro.slug}</p>
      <div className="chips noprint" style={{ marginTop: 14 }}>
        <PrintButton label={`⬇ ${tr('Print or save as PDF')}`} /><ShareLink url={`/pro/${pro.slug}/passport`} title={tr('{name}: pro passport', { name: pro.name })} />
        <Link className="btn ghost sm" href={`/pro/${pro.slug}/jobs`}>📒 {tr('Job history')}</Link>
        {hiring && (pro.isDemo || takesVisits(pro)) && <Link className="btn sm" href={`/book?pro=${pro.slug}`}>{tr('Request a time')}</Link>}
      </div>
    </div></section>
  );
}
