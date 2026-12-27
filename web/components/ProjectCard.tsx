/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { tradeLabel, type Trade } from '@/lib/catalog';
import type { Project } from '@/lib/projects';
import { shownName } from '@/lib/shown-name';
import LicenseTag from './LicenseTag';
import ReportLink from './ReportLink';
import Ago from './Ago';
import { textLang } from '@/lib/text-lang';

/** A client's finished project with the pro who did it (shown publicly only after the pro confirmed). For its author also one
 *  the pro did not confirm: then it is not called their work. */
export default function ProjectCard({ p, tr, lang, meId, admin, children }: { p: Project; tr: (s: string, v?: Record<string, string | number>) => string; lang: string; /** who looks at it: "Report" stands on other people's projects */ meId?: string | null; admin?: boolean; children?: React.ReactNode }) {
  return (
    <article id={`p-${p.id}`} className="card post proj" style={{ ['--acc' as string]: p.pro.accent }}>
      <div className="mu xs proj-head">
        <span className="badge cu" title={tr('Shared by the client from their home. The pro confirms it was their job.')}>📸 {tr('Client project')}</span>
        <Link href={`/client/${p.clientId}`}><b>{shownName(p.author, tr)}</b></Link> · <Ago at={p.createdAt} lang={lang} />{p.clientId !== meId && <> · <ReportLink what="project" id={p.id} tr={tr} admin={admin} /></>}
      </div>
      {p.photos.length > 0 && <div className={`jobstrip${p.photos.length > 4 ? ' six' : ''}`}>{p.photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={u} alt="" loading="lazy" /></a>)}</div>}
      {p.body && <div lang={textLang(p.body)}>{p.body}</div>}
      {!p.pro.slug ? <div className="sm mu">{tr('The page of this pro is closed now, so only you see this project.')}</div> : <div className="sm proj-by"><span>{p.status === 'declined' ? tr('Not confirmed by {name}', { name: p.pro.name }) : <>{tr('Work by')} <Link href={`/${p.pro.slug}`}><b>{p.pro.name}</b></Link></>} · {tr(tradeLabel({ trade: p.pro.trade as Trade, customTrade: p.pro.customTrade }))}{p.pro.area && ` · ${p.pro.area}`}</span>
        {p.status === 'confirmed' && <span className="tchip">✓ {tr('Confirmed by the pro')}</span>}
        {/* The license line stands wherever a pro's work is shown, as on their posts. */}
        <LicenseTag license={p.pro.license} state={p.pro.licenseState} company={p.pro.licenseCo} tr={tr} className="lic-tag xs" /></div>}
      {children}
    </article>
  );
}
