import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import Header from '@/components/Header';
import { I18nProvider } from '@/components/I18n';
import { getLang, getT } from '@/lib/i18n';
import { getTheme } from '@/lib/theme';
import BottomNav from '@/components/BottomNav';
import DraftOwner from '@/components/DraftOwner';
import EarlyWords from '@/components/EarlyWords';
import OfflinePage from '@/components/OfflinePage';
import OtherAccount from '@/components/OtherAccount';
import PressAgain from '@/components/PressAgain';
import Pressed from '@/components/Pressed';
import TodayOwner from '@/components/TodayOwner';
import Unseen from '@/components/Unseen';
import { navKind } from '@/lib/mode';
import { getMe } from '@/lib/auth';
import { actionCount, officeCount } from '@/lib/order-count';
import { unread } from '@/lib/unread';
import { proChatBadge } from '@/lib/pro-today';
import { SITE } from '@/lib/seo';
import { pacificParts } from '@/lib/time';
import { CONTACT_EMAIL } from '@/lib/legal-short';
import { Inter, Sora, Oswald, Barlow_Condensed } from 'next/font/google';
import './globals.css';

// Fonts are served from our own site (no request to Google from the visitor's phone).
// Sora, Oswald and Barlow have no Cyrillic or only part of it, so they get no stand-in
// font of their own: missing letters fall through to the next font in the CSS stack.
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--f-inter' });
const sora = Sora({ subsets: ['latin'], display: 'swap', variable: '--f-sora', adjustFontFallback: false });
const oswald = Oswald({ subsets: ['latin'], display: 'swap', variable: '--f-oswald', adjustFontFallback: false, preload: false });
const barlow = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700', '800'], style: ['normal', 'italic'], display: 'swap', variable: '--f-barlow', adjustFontFallback: false, preload: false });
const FONTS = `${inter.variable} ${sora.variable} ${oswald.variable} ${barlow.variable}`;

// The tab title and description follow the visitor's language.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  const title = `NovaFides · ${t('Compare local pros. You choose who gets your request.')}`;
  const description = t('Tap what broke in the picture of the house, or say it in your own words: companies and independent pros of the Bay Area, the best rated and the nearest first. Your request goes only to those you choose, up to three. Free for clients.');
  return {
    metadataBase: new URL(SITE),
    title: { default: title, template: '%s · NovaFides' },
    description,
    applicationName: 'NovaFides',
    icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: '32x32' }, { url: '/icon-192.png', sizes: '192x192' }], apple: '/apple-touch-icon.png' },
    appleWebApp: { capable: true, title: 'NovaFides', statusBarStyle: 'black-translucent' },
    openGraph: { type: 'website', siteName: 'NovaFides Marketplace', title, description, images: [{ url: '/og.png', width: 1200, height: 630, alt: title }] },
    twitter: { card: 'summary_large_image', images: ['/og.png'] },
  };
}
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F6F3EE' }, { media: '(prefers-color-scheme: dark)', color: '#0C0C0E' }], width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang(); const t = await getT(); const theme = await getTheme();
  const me = await getMe(); const kind = await navKind(me);
  // The office's Jobs tab counts the jobs waiting for the office; everyone else's counts the orders waiting for them.
  const office = kind === 'company' ? me?.companies.find((c) => c.role !== 'technician') : undefined;
  const act = !me ? 0 : office ? await officeCount(office.id, me.id) : await actionCount(me);
  // A pro's Messages tab counts the chats waiting for them, the same list as on Today (0082); others count unread chat notices.
  const msgs = !me ? 0 : kind === 'pro' && me.pro ? await proChatBadge() : (await unread(me.id)).msgs;
  return (
    <html lang={lang} data-theme={theme} className={FONTS} suppressHydrationWarning>
      <head>
        {/* No theme picked (or "System"): follow the device before the page paints and remember what it uses. A pro's or
            company's page follows it in the styles too (no second load on a first visit). Loaded again only in the rare
            case the server drew it light for a phone now dark, once the cookie took (no loop with cookies off). On paper every page
            has the light theme's colours. And what is typed into the boxes before the script of the page is there is written down: React writes the saved text
            into a filled box once more when it takes the page over (lib/fields putTyped). */}
        <script dangerouslySetInnerHTML={{ __html: `addEventListener('input',function(e){var x=e.target,w=window;if(x&&x.nodeName==='TEXTAREA'&&w.__nfT!==false)(w.__nfT=w.__nfT||new Map).set(x,x.value)},true);addEventListener('beforeprint',function(){var d=document.documentElement,w=d.dataset.theme;if(w==='light')return;d.dataset.theme='light';addEventListener('afterprint',function(){d.dataset.theme=w},{once:true})});(function(){try{var c=document.cookie,k=/(^|; )theme_sys=(\\w+)/;if(/(^|; )theme=(light|dark)(;|$)/.test(c))return;var s=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';var d=document.documentElement,was=d.dataset.theme;d.dataset.theme=s;if((c.match(k)||[])[2]!==s)document.cookie='theme_sys='+s+'; path=/; max-age=31536000; samesite=lax';if(was==='light'&&s==='dark'&&(document.cookie.match(k)||[])[2]===s)location.reload();}catch(e){}})();` }} />
      </head>
      <body>
        <I18nProvider lang={lang}>
        <a href="#main" className="skip">{t('Skip to content')}</a>
        <DraftOwner uid={me?.id ?? ''} />
        <TodayOwner />
        <OfflinePage />
        <Header />
        <main className="wrap" id="main" tabIndex={-1}>{children}</main>
        <Suspense><PressAgain /><OtherAccount uid={me?.id ?? ''} /></Suspense>
        <Unseen />
        <Pressed />
        <EarlyWords />
        <footer className="ft pad"><div className="in" style={{ display: 'flex', gap: 18, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <span>© {pacificParts(new Date()).y} NovaFides Marketplace · Bay Area</span>
          {/* A real contact on every page: where to write if a pro did not come or something went wrong. */}
          <span className="ft-help">{t('Help:')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></span>
          <span style={{ display: 'flex', gap: '6px 14px', flexWrap: 'wrap' }}><Link href="/join">{t('For pros & companies')}</Link><Link href="/services">{t('Services & prices')}</Link><Link href="/rules">{t('Rules & reviews policy')}</Link><a className="ft-cslb" href="https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx" target="_blank" rel="noreferrer">{t('Check a license on CSLB')} ↗</a><Link href="/terms">{t('Terms')}</Link><Link href="/privacy">{t('Privacy')}</Link></span>
        </div></footer>
        <BottomNav kind={kind} act={act} msgs={msgs} />
        </I18nProvider>
      </body>
    </html>
  );
}
