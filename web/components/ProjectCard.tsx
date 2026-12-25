/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { TRADES, type Trade } from '@/lib/catalog';
import type { Project } from '@/lib/projects';
import LicenseTag from './LicenseTag';
import ReportLink from './ReportLink';
import Ago from './Ago';

/** A client's finished project with the pro who did it (shown publicly only after the pro confirmed). */
export default function ProjectCard({ p, tr, lang, meId, admin, children }: { p: Project; tr: (s: string, v?: Record<string, string | number>) => string; lang: string; /** who looks at it: "Report" stands on other people's projects */ meId?: string | null; admin?: boolean; children?: React.ReactNode }) {
  return (
    <article className="card post proj" style={{ ['--acc' as string]: p.pro.accent }}>
      <div className="mu xs proj-head">
        <span className="badge cu" title={tr('Shared by the client from their home. The pro confirms it was their job.')}>📸 {tr('Client project')}</span>
        <Link href={`/client/${p.clientId}`}><b>{p.author}</b></Link> · <Ago at={p.createdAt} lang={lang} />{p.clientId !== meId && <> · <ReportLink what="project" id={p.id} tr={tr} admin={admin} /></>}
      </div>
      {p.photos.length > 0 && <div className={`jobstrip${p.photos.length > 4 ? ' six' : ''}`}>{p.photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={u} alt="" loading="lazy" /></a>)}</div>}
      {p.body && <div>{p.body}</div>}
      <div className="sm">{tr('Work by')} <Link href={`/${p.pro.slug}`}><b>{p.pro.name}</b></Link> · {tr(TRADES[p.pro.trade as Trade]?.name ?? '')}{p.pro.area && ` · ${p.pro.area}`}
        {p.status === 'confirmed' && <span className="tchip" style={{ marginLeft: 8 }}>✓ {tr('Confirmed by the pro')}</span>}
        {/* The license line stands wherever a pro's work is shown, as on their posts. */}
        <br /><LicenseTag license={p.pro.license} state={p.pro.licenseState} company={p.pro.licenseCo} tr={tr} className="lic-tag xs" /></div>
      {children}
    </article>
  );
}
