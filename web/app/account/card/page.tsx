import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import { CardBack, CardFront } from '@/components/BizCard';
import { getMe } from '@/lib/auth';
import { cardData, cardLang } from '@/lib/card-data';
import { getPro } from '@/lib/data';
import { getT, titled } from '@/lib/i18n';
import { LANG_NAME, LANGS } from '@/lib/i18n-base';
import { read } from '@/lib/read';
import { siteUrl } from '@/lib/site';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { saveCardPhone } from './actions';
import HandleForm from './HandleForm';

export const generateMetadata = titled('My business card');

export default async function CardPage({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/card" />;
  const tr = await getT(), card = cardLang((await searchParams).card);
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My business card')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/card');
  if (!me.pro) redirect('/account');
  const pro = await getPro(me.pro.slug);
  if (!pro) redirect('/account');
  const sb = await supabaseServer();
  const priv = read(await sb.from('pro_private').select('card_phone').eq('pro_id', me.id).maybeSingle()); // (a phone that was not read is not "no phone")
  const d = await cardData(pro, priv?.card_phone ?? null, card);
  const site = await siteUrl();
  const url = `${site}/${pro.slug}`;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 860 }}>
      <div className="eyebrow"><Link href="/account">{tr('My account')}</Link> · {tr('Business card')}</div>
      <h1 className="pt">{tr('My business card')}</h1>

      <div className="card formcard" style={{ marginBottom: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>1. {tr('Short address')}</h2>
        <div><a href={url} style={{ fontSize: 20, fontWeight: 700, color: 'var(--cu-l)' }}>{d.shortLabel}</a></div>
        <HandleForm current={pro.slug} host={site.replace(/^https?:\/\//, '')} />
      </div>

      <div className="card formcard" style={{ marginBottom: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>2. {tr('Card preview')}</h2>
        {!pro.photoUrl && <div className="note">{tr('Add your real photo in “Edit profile”: cards with a face get more calls.')}</div>}
        {/* (printed for clients: its language is chosen here, whatever language this page is in) */}
        <div className="chips" role="group" aria-label={tr('Language of the card')} style={{ alignItems: 'center' }}><span className="mu sm">{tr('Language of the card')}:</span>{LANGS.map((l) => <Link key={l.code} className="chip" lang={l.code} scroll={false} aria-current={l.code === card ? 'true' : undefined} href={`/account/card${l.code === 'en' ? '' : `?card=${l.code}`}`}>{LANG_NAME[l.code]}</Link>)}</div>
        <div className="cardpair" lang={card}><CardFront d={d} /><CardBack d={d} /></div>
        <ActionForm action={saveCardPhone} className="list" style={{ gap: 8 }} okText keep>
          <label className="f">{tr('Phone on the card (optional, printed only, not shown on the site)')}<input className="inp" name="phone" type="tel" defaultValue={priv?.card_phone ?? ''} maxLength={30} autoComplete="tel" placeholder="(650) 555-0100" /></label>
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save phone')}</button>
        </ActionForm>
      </div>

      <div className="card formcard">
        <h2 className="h3" style={{ margin: 0 }}>3. {tr('Print and share')}</h2>
        <div className="chips">
          <Link className="btn" href={`/account/card/print${card === 'en' ? '' : `?card=${card}`}`} target="_blank">{tr('Print 10 cards (Letter sheet)')}</Link>
          <a className="btn ghost" href={`/api/qr/${pro.slug}?format=png`}>{tr('QR code for phone / Instagram (PNG)')}</a>
          <a className="btn ghost" href={`/api/qr/${pro.slug}`} download>{tr('QR code for print shops (SVG)')}</a>
          <a className="btn ghost" href={`/api/vcard/${pro.slug}`}>{tr('Contact file (vCard)')}</a>
        </div>
        <span className="mu xs">{tr('The sheet fits Avery 8371 / 5371 business card paper, or any print shop: print at 100% scale, both sides. The QR code works on any phone camera.')}</span>
      </div>
    </div></section>
  );
}
