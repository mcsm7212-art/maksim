import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import LicenseTag from '@/components/LicenseTag';
import PrintButton from '@/components/PrintButton';
import ShareLink from '@/components/ShareLink';
import { getPro } from '@/lib/data';
import { tradeLine } from '@/lib/display-name';
import { getLang, getT } from '@/lib/i18n';
import { qrSvg } from '@/lib/qr';
import { siteUrl } from '@/lib/site';
import { monthLabel } from '@/lib/time';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const pro = await getPro((await params).slug); const tr = await getT();
  return { title: pro ? `${pro.name} · ${tr('Card with QR code')}` : tr('Card with QR code'), robots: { index: false, follow: true } };
}

/**
 * A pro's card to show on a phone or to print (Part 8, AC-5): the name, the trade, the license line California asks for
 * wherever a contractor advertises, and a QR code that opens the pro's page. The QR picture (PNG) stays one tap away.
 */
export default async function ProCardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const pro = await getPro(slug); if (!pro) notFound();
  if (pro.slug !== slug) redirect(`/pro/${pro.slug}/card`); // opened by an address the pro had before
  const tr = await getT(); const lang = await getLang();
  const url = `${await siteUrl()}/${pro.slug}`;
  const svg = await qrSvg(url);
  const tl = tradeLine(pro);
  const line = pro.company || !pro.businessName ? tr(tl.key, tl.vars) : tl.key;
  const role = tl.role ? tr(tl.role) : '';
  return (
    <section className="sec pad qrcard-page" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 620 }}>
      <div className="eyebrow noprint"><Link href={`/pro/${pro.slug}`}>← {pro.name}</Link></div>
      <h1 className="qrcard-h noprint">{tr('Card with QR code')}</h1>
      <div className="card qrcard">
        {/* Made here from the page's own address (lib/qr.ts), never from what someone typed. */}
        <div className="qr" role="img" aria-label={tr('QR code that opens {url}', { url: url.replace(/^https?:\/\//, '') })} dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="qrcard-t">
          {pro.isDemo && <span className="badge">{tr('Demo profile')}</span>}
          <b className="qrcard-name">{pro.name}</b>
          <span>{line}{role ? ` · ${role}` : ''}</span>
          {!pro.isDemo && <LicenseTag license={pro.license} state={pro.licenseState} tr={tr} company={pro.licenseFrom === 'company'} plain className="lic-tag qrcard-lic" />}
          {!pro.isDemo && pro.license && pro.checkedAt.license && <span className="mu xs">{tr('license checked {date}', { date: monthLabel(pro.checkedAt.license, lang) })}</span>}
          {pro.area && <span className="mu sm">{pro.area}</span>}
          <span className="qrcard-url">{url.replace(/^https?:\/\//, '')}</span>
        </div>
      </div>
      <p className="mu sm noprint">{tr('Show this card on a phone or print it: the QR code opens the page of {name} on NovaFides.', { name: pro.name })}</p>
      <div className="chips noprint">
        <PrintButton label={`⬇ ${tr('Print or save as PDF')}`} />
        <ShareLink url={`/pro/${pro.slug}`} title={pro.name} />
        <a className="btn ghost sm" href={`/api/qr/${pro.slug}?format=png`}>{tr('Download the QR code (PNG)')}</a>
        <a className="btn ghost sm" href={`/api/vcard/${pro.slug}`}>{tr('Save to contacts')}</a>
      </div>
    </div></section>
  );
}
