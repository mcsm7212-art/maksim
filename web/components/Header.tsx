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
import NavProgress from './NavProgress';
import SectionIcon from './SectionIcon';
import { accountItems, workTabs, type Tab } from '@/lib/sections';
import './sections.css';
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
  const working = work && !hiring ? work : null;
  const primary: Tab[] = working ? workTabs(working).filter(([href]) => href !== '/messages')
    : [['/search', 'search', 'Find a pro', undefined, ['/pro', '/company', '/companies', '/services', '/near', '/compare']]];
  if (!working) {
    if (site.show.online) primary.push(['/online', 'pin', 'Online now']);
    if (site.show.questions) primary.push(['/questions', 'ask', 'Questions']);
    if (!me) primary.push(['/join', 'tools', 'For pros & companies']);
  }
  const more: Tab[] = [];
  if (working) {
    if (me?.pro && working === 'company') more.push(['/lounge', 'lounge', 'Pro Lounge', undefined, ['/friends']]);
    if (site.show.questions) more.push(['/questions', 'ask', 'Questions']);
    more.push(['/services', 'tools', 'Services & prices']);
  } else {
    if (site.show.companies) more.push(['/companies', 'co', 'Companies']);
    more.push(visionEnabled() ? ['/photo', 'photo', 'Search by photo'] : ['/ask?photo=1', 'photo', 'Add a photo to your request']);
    if (me && !work) more.push(['/join', 'tools', 'For pros & companies']);
  }
  if (site.show.feed) more.push(['/feed', 'feed', 'Work & tips']);
  const descriptions: Record<string, string> = {
    '/search': 'Search by job, symptom or trade', '/companies': 'Companies and their teams',
    '/online': 'Pros on the site right now, by city', '/feed': 'Real jobs and advice from pros',
    '/questions': 'Ask, local pros answer', '/photo': 'Snap the problem, find the job',
    '/ask?photo=1': 'Pros look and tell you what it is and what it costs', '/join': 'Free during the launch',
  };
  return (
    <>
      {!isLive() && <div className="demo">{t('Demo mode: sample pros, sign-up turns on when the database is connected.')}</div>}
      <Suspense><NavProgress /></Suspense>
      <Suspense><RouteMemory /></Suspense>
      <header className="bar pad">
        <div className="in">
          <Link href={working ? primary[0][0] : '/'} className="logo" aria-label={t(working ? primary[0][2] : 'NovaFides Marketplace home')}>
            <img src="/emblem-128.png" width={38} height={38} alt="" />
            <span><b>Nova<span>Fides</span></b><small>MARKETPLACE</small></span>
          </Link>
          <nav className="nav" aria-label={t('Main menu')}>
            {primary.map(([href, icon, label, , also]) => <NavLink key={href} href={href} also={also} exact={href === '/account' || href === '/business'}>
              <SectionIcon name={icon} size={18} />{t(label)}
            </NavLink>)}
          </nav>
          <NavFit />
          <div className="hdr-me">
            {me && !working && <Link href="/my-pros" className="ico ico-saved" title={t('My pros')} aria-label={t('My pros')}><SectionIcon name="heart" /></Link>}
            {me && <Link href="/messages" className={`ico ico-chat${newMsgs ? ' pulse-green' : ''}`} title={t('Messages')} aria-label={newMsgs ? t('Messages, {n} unread', { n: newMsgs }) : t('Messages')}>
              {newMsgs > 0 && <b className="ico-n">{newMsgs > 9 ? '9+' : newMsgs}</b>}
              <SectionIcon name="chat" />
            </Link>}
            {me ? <AccountMenu mode={mode} alert={newOther > 0} label={t('My account')} signOut={t('Sign out')}
              links={accountItems(me, working ?? 'client', newOther, waits).map((item) => ({ ...item, text: t(item.text) }))} />
              : <SignInLink className="btn sm"><SectionIcon name="me" size={17} />{t('Sign in')}</SignInLink>}
            {/* Keep the sound and system theme listeners active across routes, even without the controls here. */}
            <UiFeel silentUI={!!me} />
            <ThemeToggle initial={theme} silentUI={!!me} />
            {me && <Link href="/account/settings" className="ico settings-shortcut" title={t('Settings')} aria-label={t('Settings')}><SectionIcon name="settings" /></Link>}
            <Suspense><LangSwitch /></Suspense>
            <MoreMenu>
              {[...primary, ...more].map(([href, icon, label, , also], index) => (
                <Link key={href} href={href} className="mm" data-primary={index < primary.length || undefined}
                  data-exact={href === '/account' || href === '/business' || undefined} data-also={also?.join(' ')}>
                  <SectionIcon name={icon} size={22} /><span><b>{t(label)}</b>{descriptions[href] && <small>{t(descriptions[href])}</small>}</span>
                </Link>
              ))}
              {!me && <>
                <span className="mm-sect phone-only">{t('Interface settings')}</span>
                <div className="more-row phone-only"><UiFeel engine={false} /></div>
                <div className="more-theme phone-only"><ThemeToggle initial={theme} inline /></div>
              </>}
            </MoreMenu>
          </div>
        </div>
      </header>
    </>
  );
}
