/* eslint-disable @next/next/no-img-element */
import { JOBS_COUNTER_MIN } from '@/lib/levels';
import Link from 'next/link';
import Ic3d from '@/components/Ic3d';
import PhotoSearch from '@/components/PhotoSearch';
import PartSearch from '@/components/PartSearch';
import LineCard, { linesFor } from '@/components/LineCard';
import { mayTake } from '@/components/ProCard';
import { serviceById } from '@/lib/catalog';
import { listPros } from '@/lib/data';
import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import { getLoc } from '@/lib/loc';
import { inOrder } from '@/lib/rank';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificToday } from '@/lib/time';
import type { Pro } from '@/lib/types';
import { visionEnabled } from '@/lib/vision';
import { redirect } from 'next/navigation';

export const generateMetadata = titled('Search by photo');
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // part search may run a few web searches

export default async function Photo({ searchParams }: { searchParams: Promise<{ svc?: string; s?: string; u?: string; tip?: string; mode?: string }> }) {
  // Without automatic recognition, the photo goes straight into a request to the pros the client picks.
  if (!visionEnabled()) redirect('/ask?photo=1');
  const sp = await searchParams; const tr = await getT(); const lang = await getLang();
  const ids = (sp.svc ?? '').split(',').filter((id) => serviceById(id)).slice(0, 3);
  // Who offers these jobs and may take them (a job of $1,000 or more, or with a permit, needs a license).
  const does = (p: Pro, id: string) => p.services.some((s) => s.id === id) && mayTake(p, id);
  const pros = ids.length ? (await listPros()).filter((p) => p.accepting && ids.some((id) => does(p, id))) : [];
  const photos = new Map<string, { id: string; url: string; kind: string }[]>();
  if (ids.length && isLive() && pros.length) {
    const { data } = await (await supabaseServer()).from('pro_photos').select('id, pro_id, url, kind, created_at').in('service_id', ids).in('pro_id', pros.map((p) => p.id)).order('created_at', { ascending: false }).limit(200);
    for (const r of data ?? []) { const l = photos.get(r.pro_id) ?? []; if (l.length < 4) l.push({ id: r.id, url: r.url, kind: r.kind }); photos.set(r.pro_id, l); }
  }
  const jobs = (p: Pro) => p.services.filter((s) => ids.includes(s.id)).reduce((n, s) => n + s.jobs, 0);
  // As in the results: a company is one line, a good reputation comes first, then the nearest. Each line stands once, for
  // the likeliest of these jobs it does; its photos of these jobs are under it.
  const linesOf = await linesFor(pros, ids.length ? (await getLoc()).pt : null); const order = inOrder('best', pacificToday()); const seen = new Set<string>();
  // Of a company, the photos of one technician: the button under them asks that one, by the first photo.
  const photosOf = (team: { p: Pro }[]) => { const by = team.find((c) => photos.get(c.p.id)?.length)?.p; return by ? photos.get(by.id)!.slice(0, 4).map((ph) => ({ ...ph, by: by.slug })) : []; };
  const list = ids.flatMap((id) => linesOf({ svc: id, keep: (p) => does(p, id) }).map((l) => ({ l, id })))
    .filter(({ l }) => !seen.has(l.key) && Boolean(seen.add(l.key))).sort((a, b) => order(a.l, b.l)).slice(0, 20)
    .map((x) => ({ ...x, shots: photosOf(x.l.team), done: x.l.team.some((c) => c.p.jobs >= JOBS_COUNTER_MIN) ? x.l.team.reduce((n, c) => n + jobs(c.p), 0) : 0 }));
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 860 }}>
      <div className="eyebrow">{tr('Like Google Lens, for home repairs')}</div>
      <h1 className="pt h-ic"><Ic3d name="photo-search" size={54} />{tr('Search by photo')}</h1>
      {!visionEnabled() && <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <b>{tr('Automatic photo recognition is coming soon.')}</b>
        <span className="mu sm">{tr('For now, send your photos straight to a pro: they will tell you what it is and what it costs.')}</span>
        <div className="chips"><Link className="btn sm" href="/ask">📷 {tr('Describe the problem with photos')}</Link><Link className="btn ghost sm" href="/search">{tr('Find a pro')}</Link><Link className="btn ghost sm" href="/questions?ask=1">{tr('Ask in Questions')}</Link></div>
      </div>}
      {visionEnabled() && <div className="chips" style={{ marginBottom: 14 }}>
        <Link className="chip" aria-current={(sp.mode !== 'part') ? 'true' : undefined} href="/photo">📷 {tr('What is wrong?')}</Link>
        <Link className="chip" aria-current={(sp.mode === 'part') ? 'true' : undefined} href="/photo?mode=part">🔩 {tr('Find a part')}</Link>
      </div>}
      {visionEnabled() && (sp.mode === 'part' ? <PartSearch /> : <PhotoSearch />)}

      {sp.mode !== 'part' && ids.length > 0 && <>
        <div className="card" style={{ padding: 18, marginTop: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {sp.s && <b style={{ fontSize: 18 }}>{sp.s}</b>}
          {sp.u === '1' && <div className="note" style={{ margin: 0 }}>⚡ {tr('Looks urgent.')} {sp.tip} <Link href="/online?urgent=1">{tr('Find urgent help')}</Link></div>}
          {sp.u !== '1' && sp.tip && <span className="mu sm">{sp.tip}</span>}
          <span className="mu xs">{tr('Likely jobs')}:</span>
          <div className="chips">{ids.map((id) => <Link key={id} className="chip" href={`/search?svc=${id}`}>{svcName(serviceById(id), lang)}</Link>)}</div>
          <span className="mu xs">{tr('AI suggestion from your photo. A pro confirms the exact job on site.')}</span>
        </div>
        <h2 className="h3" style={{ marginTop: 24 }}>{tr('Pros who do this')} <span className="mu sm">({list.length})</span></h2>
        <div className="list">
          {list.map(({ l, id, shots, done }) => (
            <div key={l.key}>
              {/* the price on a card is for one job: with several likely ones it is named */}
              {ids.length > 1 && <span className="mu sm" style={{ display: 'block', margin: '0 0 4px 4px' }}>{svcName(serviceById(id), lang)}</span>}
              <LineCard line={l} serviceId={id} />
              {shots.length > 0 && <div className="jobstrip">{shots.map((ph) => (
                <a key={ph.url} href={ph.url} target="_blank" rel="noreferrer" title={tr(ph.kind === 'before' ? 'Before' : ph.kind === 'after' ? 'After' : 'Work photo')}><img src={ph.url} alt="" loading="lazy" /></a>))}</div>}
              <div className="chips" style={{ margin: '6px 0 0 4px', alignItems: 'center' }}>
                {/* An estimate by a photo is asked from the one who took it; a company without such photos opens with the job. */}
                {!l.demo && <Link className="btn sm same" href={l.co && !shots[0] ? `/company/${l.co.slug}?svc=${id}` : `/book?${new URLSearchParams({ pro: shots[0]?.by ?? l.team[0].p.slug, estimate: '1', svc: id, ...(shots[0] ? { ref: `photo:${shots[0].id}` } : {}) })}`}>🙋 {tr('I have the same')}</Link>}
                {done > 0 && <span className="mu xs">{tr('{n} such jobs on NovaFides', { n: done })}</span>}</div>
            </div>))}
          {!list.length && <div className="card empty">{tr('No pros for this job yet.')} <Link href="/ask">{tr('Describe your job')}</Link> · <Link href="/questions?ask=1">{tr('Ask in Questions')}</Link></div>}
        </div>
      </>}
    </div></section>
  );
}
