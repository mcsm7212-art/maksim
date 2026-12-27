/* eslint-disable @next/next/no-img-element */
import { siteState } from '@/lib/site-state';
import Link from 'next/link';
import { adminWaitingCount } from '@/app/admin/data';
import { getMe } from '@/lib/auth';
import { navKind, workKind } from '@/lib/mode';
import { isLive } from '@/lib/supabase/config';
import { unread } from '@/lib/unread';
import { getT } from '@/lib/i18n';
import { Suspense } from 'react';
import LangSwitch from './LangSwitch';
import AccountMenu from './AccountMenu';
import ThemeToggle from './ThemeToggle';
import UiFeel from './UiFeel';
import { getThemeChoice } from '@/lib/theme';
import NavLink from './NavLink';
import SignInLink from './SignInLink';
import MoreMenu from './MoreMenu';
import Link2 from 'next/link';
import NavProgress from './NavProgress';
import Ic3d from './Ic3d';
import { visionEnabled } from '@/lib/vision';
import NavFit from './NavFit';
import RouteMemory from './RouteMemory';

export default async function Header() {
  const me = await getMe(); const t = await getT(); const theme = await getThemeChoice();
  const work = me ? workKind(me) : null; const hiring = work ? (await navKind(me)) === 'client' : false;
  const mode = work ? (hiring ? { now: t('Hiring'), to: 'work' as const, text: t(work === 'company' ? 'Switch to company office' : 'Switch to pro work') } : { now: t(work === 'company' ? 'Company office' : 'Working as a pro'), to: 'hire' as const, text: t('Switch to hiring a pro') }) : undefined;
  // Unread things: messages get their own signal (the chat icon here, the Messages tab on a phone); "My account" pulses
  // only for the other news, so one new message is one signal (navigation check 33).
  // `waits`: how many things wait for the owner of the site on /admin; when that number does not come, the word stands without one.
  const [u, waits] = await Promise.all([me ? unread(me.id) : { any: 0, msgs: 0 }, me?.role === 'admin' ? adminWaitingCount().catch(() => 0) : 0]); const newMsgs = u.msgs; const newOther = u.any - u.msgs;
  const site = await siteState();
  return (
    <>
      {!isLive() && <div className="demo">{t('Demo mode: sample pros, sign-up turns on when the database is connected.')}</div>}
      <Suspense><NavProgress /></Suspense>
      <Suspense><RouteMemory /></Suspense>
      <header className="bar pad">
        <div className="in">
          <Link href="/" className="logo" aria-label={t('NovaFides Marketplace home')}>
            <img src="/emblem-128.png" width={38} height={38} alt="" />
            <span><b>Nova<span>Fides</span></b><small>MARKETPLACE</small></span>
          </Link>
          <nav className="nav" aria-label={t('Main menu')}>
            <NavLink href="/search" also={['/pro', '/company', '/companies', '/services', '/near', '/compare']}>{t('Find a pro')}</NavLink>
            {site.show.online && <NavLink href="/online">● {t('Online now')}</NavLink>}
            {site.show.questions && <NavLink href="/questions">{t('Questions')}</NavLink>}
            {!me && <NavLink href="/join">{t('For pros & companies')}</NavLink>}
          </nav>
          <NavFit />
          <div className="hdr-me">
            {me && <Link href="/my-pros" className="ico ico-saved" title={t('My pros')} aria-label={t('My pros')}>♥</Link>}
            {me && <Link href="/messages" className={`ico ico-chat${newMsgs ? ' pulse-green' : ''}`} title={t('Messages')} aria-label={newMsgs ? t('Messages, {n} unread', { n: newMsgs }) : t('Messages')}>
              {newMsgs > 0 && <b className="ico-n">{newMsgs > 9 ? '9+' : newMsgs}</b>}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            </Link>}
            {me ? <AccountMenu mode={mode} alert={newOther > 0} label={t('My account')} signOut={t('Sign out')} links={[
              { href: '/account', text: t('My account') },
              { href: '/my-pros', text: '♥ ' + t('My pros') },
              { href: '/my-home', text: '🏠 ' + t('My home') },
              { href: '/orders', text: t(work === 'pro' && !hiring ? 'Requests' : 'Orders') },
              // the bills to pay as a client: for a pro or an office while they hire
              ...(!work || hiring ? [{ href: '/account/bills', text: t('My bills') }] : []),
              { href: '/messages', text: t('Messages') },
              ...(me.pro ? [{ href: '/friends', text: '🤝 ' + t('My pro friends') }] : []),
              ...(me.pro ? [{ href: '/lounge', text: t('Pro Lounge') }, { href: '/account/projects', text: '📸 ' + t('Client projects') }, { href: '/account/work', text: t('Work & chat settings') }] : [{ href: `/client/${me.id}`, text: '📸 ' + t('My projects') }]),
              ...(me.pro ? [{ href: '/account/clients', text: '👥 ' + t('My clients') }] : []),
              { href: '/account/contact', text: t('Who can contact me') },
              { href: '/neighbors', text: t('Neighbors') },
              ...(me.companies.some((c) => c.role !== 'technician') ? [{ href: '/business', text: t('Business') }] : []),
              ...(me.role === 'admin' ? [{ href: '/admin', text: t('Admin') + (waits ? ` · ${waits}` : '') }] : []),
              ...(!me.pro && !me.companies.length ? [{ href: '/join', text: t('For pros & companies') }] : []),
            ]} /> : <SignInLink className="btn sm">{t('Sign in')}</SignInLink>}
            <UiFeel />
            <ThemeToggle initial={theme} />
            <Suspense><LangSwitch /></Suspense>
            <MoreMenu>
              <Link2 href="/search" className="mm in-nav nh-search" data-also="/pro /company /services /near /compare"><Ic3d name="handyman" size={38} /><span><b>{t('Find a pro')}</b><small>{t('Search by job, symptom or trade')}</small></span></Link2>
              {/* An empty list says "nobody is here": the item appears with the first checked company (its page still opens). */}
              {site.show.companies && <Link2 href="/companies" className="mm"><Ic3d name="company" size={38} /><span><b>{t('Companies')}</b><small>{t('Companies and their teams')}</small></span></Link2>}
              {site.show.online && <Link2 href="/online" className="mm in-nav nh-online"><Ic3d name="location" size={38} /><span><b>{t('Online now')} <i className="dot-live" /></b><small>{t('Pros on the site right now, by city')}</small></span></Link2>}
              {site.show.feed && <Link2 href="/feed" className="mm"><Ic3d name="handyman" size={38} /><span><b>{t('Work & tips')}</b><small>{t('Real jobs and advice from pros')}</small></span></Link2>}
              {site.show.questions && <Link2 href="/questions" className="mm in-nav nh-questions"><Ic3d name="chat" size={38} /><span><b>{t('Questions')}</b><small>{t('Ask, local pros answer')}</small></span></Link2>}
              {visionEnabled()
                ? <Link2 href="/photo" className="mm"><Ic3d name="photo-search" size={38} /><span><b>{t('Search by photo')}</b><small>{t('Snap the problem, find the job')}</small></span></Link2>
                : <Link2 href="/ask?photo=1" className="mm"><Ic3d name="photo-search" size={38} /><span><b>{t('Add a photo to your request')}</b><small>{t('Pros look and tell you what it is and what it costs')}</small></span></Link2>}
              {!me?.pro && <Link2 href="/join" className="mm in-nav nh-join"><Ic3d name="verified" size={38} /><span><b>{t('For pros & companies')}</b><small>{t('Free during the launch')}</small></span></Link2>}
              <span className="mm-sect phone-only">{t('Interface settings')}</span>
              {/* The language is a button in the header on every screen size now (owner's choice, 18 Dec 2026). */}
              <div className="more-row phone-only"><UiFeel engine={false} /></div>
              <div className="more-theme phone-only"><ThemeToggle initial={theme} inline /></div>
            </MoreMenu>
          </div>
        </div>
      </header>
    </>
  );
}
