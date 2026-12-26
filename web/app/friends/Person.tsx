import Link from 'next/link';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import { tradeLabel, type Trade } from '@/lib/catalog';
import type { T } from '@/lib/i18n-base';
import type { Friend } from '@/lib/social';

/** One pro in a list of the friends page: photo (a green dot: online now), name, trade and town, the license line, buttons. */
export default function Person({ f, tr, children, note, id }: { f: Friend; tr: T; children?: React.ReactNode; note?: React.ReactNode; id?: string }) {
  return (
    <div className="fr-row" id={id} style={{ ['--acc' as string]: f.accent }}>
      <Link href={`/${f.slug}`} className="post-ava fr-ava" tabIndex={-1} aria-hidden><Figure name={f.name} accent={f.accent} photo={f.photoUrl} />{f.online && <i className="fr-on" />}</Link>
      <span className="fr-name"><span><Link className="tap" href={`/${f.slug}`}><b>{f.name}</b></Link>{f.online && <span className="xs fr-now"> · {tr('Online')}</span>}</span>
        <span className="mu xs">{tr(tradeLabel({ trade: f.trade as Trade, customTrade: f.customTrade }))}{f.area ? ` · ${f.area}` : ''}</span>
        {!f.checked && !f.demo && <span className="mu xs">{tr('New · not checked yet')}</span>}
        {f.demo ? <span className="badge p" style={{ alignSelf: 'flex-start' }}>{tr('Demo profile')}</span> : <LicenseTag license={f.license} state={f.state} company={f.company} tr={tr} className="lic-tag xs" plain />}
        {note}</span>
      <span className="chips">{children}</span>
    </div>
  );
}
