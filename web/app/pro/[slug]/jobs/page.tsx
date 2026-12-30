/* eslint-disable @next/next/no-img-element, @typescript-eslint/no-explicit-any */
import { JOBS_COUNTER_MIN, showStars } from '@/lib/levels';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Figure from '@/components/Figure';
import MoreLink from '@/components/MoreLink';
import { serviceById, tradeLabel } from '@/lib/catalog';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import { getPro, movedTo } from '@/lib/data';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, nForm, nWord } from '@/lib/i18n-base';
import { svcName } from '@/lib/i18n-core';
import { jobWords } from '@/lib/job-name';
import { howMany, moreHref } from '@/lib/more';
import { takesVisits } from '@/lib/pro-price';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { ourPhotos } from '@/lib/photos';
import { proRobots } from '@/lib/seo';
import { textLang } from '@/lib/text-lang';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const pro = await getPro((await params).slug); const tr = await getT();
  return pro ? { title: tr('{name}: job history', { name: pro.name }), robots: proRobots(pro) } : { title: tr('Job history') };
}

/** Every finished job of a pro: date, service, before/after photos the client allowed, and the review. */
export default async function Jobs({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params; const pro = await getPro(slug); if (!pro) notFound();
  const sp = await searchParams; if (pro.slug !== slug) redirect(movedTo(`/pro/${pro.slug}/jobs`, sp)); // opened by an address the pro had before
  const tr = await getT(); const lang = await getLang();
  const me = await getMe(), kind = await navKind(me);
  const hiring = me?.id !== pro.id && (kind === 'client' || kind === 'guest');
  // 60 jobs, then "Show more"; the database gives the newest 100 at most, and the foot of the list says so
  const n = Math.max(60, howMany(sp.n));
  const data = isLive() && !pro.isDemo ? read(await (await supabaseServer()).rpc('pro_jobs', { p: pro.id, lim: 100 })) : [];
  const all = ((data ?? []) as { id: string; day: string; service_id: string | null; rating: number | null; review: string | null; author: string | null; before_urls: string[]; after_urls: string[]; job?: string | null }[])
    .map((j) => ({ ...j, before_urls: ourPhotos(j.before_urls), after_urls: ourPhotos(j.after_urls) }));
  const jobs = all.slice(0, n);
  return (
    <section className="sec pad" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 860 }}>
      <div className="eyebrow"><Link href={`/pro/${pro.slug}`}>← {pro.name}</Link></div>
      <header className="card pc" style={{ marginBottom: 16 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><h1 className="pt" style={{ margin: 0 }}>{tr('Job history')}</h1><span className="mu sm">{pro.name} · {tr(tradeLabel(pro))}</span></span>
        <span className="side jh-stats">{pro.jobs >= JOBS_COUNTER_MIN && <span><b className="num">{pro.jobs}</b> {nWord(pro.jobs, lang, FORMS.doneJobs)}</span>}{showStars(pro) && <span><b className="num">★ {pro.rating!.toFixed(1)}</b> · {nForm(pro.reviewCount, lang, FORMS.reviewsN)}</span>}</span>
      </header>
      <p className="mu sm">{tr('Jobs finished through NovaFides, newest first. Photos are shown only when the client agreed. No review is removed for being negative.')}</p>
      <div className="list" id="records">
        {jobs.map((j) => { const s = j.service_id ? serviceById(j.service_id) : undefined; return (
          <article key={j.id} className="card jh">
            <div className="jh-head"><b>{s ? svcName(s, lang) : jobWords(j.job ?? '', lang) || tr('Job by agreement')}</b><span className="mu sm">{dateLabel(j.day + 'T12:00:00', lang)}</span>
              {j.rating != null ? <span className="badge ok">★ {Number(j.rating).toFixed(1)}</span> : <span className="badge n">{tr('No review yet')}</span>}</div>
            {(j.before_urls.length > 0 || j.after_urls.length > 0) && <div className="jh-photos">
              {j.before_urls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" loading="lazy" /><small>{tr('Before')}</small></a>)}
              {j.after_urls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" loading="lazy" /><small>{tr('After')}</small></a>)}
            </div>}
            {j.review && <blockquote className="jh-rev"><span lang={textLang(j.review)}>{tr('“{q}”', { q: j.review })}</span><span className="mu xs"> · {shownName(j.author, tr)}</span></blockquote>}
          </article>); })}
        {!jobs.length && <div className="card empty">{tr(pro.isDemo ? 'This is an example profile: it has no real jobs.' : 'No finished jobs yet. The first ones appear here right after they are done.')}</div>}
      </div>
      <MoreLink href={moreHref(`/pro/${pro.slug}/jobs`, {}, n)} more={all.length > n} n={jobs.length} end={pro.jobs > all.length && all.length > 0 ? tr('The newest {n} are shown.', { n: all.length }) : null} />
      <div className="chips" style={{ marginTop: 16 }}>{hiring && (pro.isDemo || takesVisits(pro)) && <Link className="btn" href={`/book?pro=${pro.slug}`}>{tr('Request a time')}</Link>}<Link className="btn ghost" href={`/pro/${pro.slug}`}>{tr('Profile')}</Link></div>
    </div></section>
  );
}
