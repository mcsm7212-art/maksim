'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { loginHref, withQuery } from './SignInLink';
import { FORMS, nForm } from '@/lib/i18n-base';
import { useLang, useT } from './I18n';

import SectionIcon from './SectionIcon';
import { type NavKind as Kind } from '@/lib/mode';
import { workTabs, type Tab } from '@/lib/sections';

function items(kind: Kind, act: number, msgs: number): Tab[] {
  if (kind === 'pro' || kind === 'company') return workTabs(kind, act, msgs);
  const find: Tab = ['/', 'search', 'Search', undefined, ['/search', '/pro', '/company', '/companies', '/services', '/near', '/compare']];
  if (kind === 'guest') return [find, ['/urgent', 'bolt', 'Urgent', undefined, ['/online']], ['/questions', 'ask', 'Questions'], ['/login', 'me', 'Sign in']];
  return [find, ['/my-pros', 'heart', 'My pros'], ['/messages', 'chat', 'Messages', msgs], ['/orders', 'orders', 'Orders', act], ['/account', 'me', 'My account', undefined, ['/my-home', '/neighbors']]];
}
export default function BottomNav({ kind, act, msgs = 0 }: { kind: Kind; act: number; msgs?: number }) {
  const t = useT(); const lang = useLang(); const path = usePathname(); const router = useRouter();
  const list = items(kind, act, msgs);
  // A tab may open a part of a page (/page#part): it is the current tab while that part is open (none does now: the
  // office's Team tab has its own page, /business/team).
  const [hash, setHash] = useState('');
  useEffect(() => {
    const read = () => setHash(location.hash);
    read(); window.addEventListener('popstate', read); window.addEventListener('hashchange', read);
    return () => { window.removeEventListener('popstate', read); window.removeEventListener('hashchange', read); };
  }, [path]);
  // A plain tap on a tab says which part of the page is open: a part's tab sets its #part, every other tab clears it.
  // A tap with a modifier key opens a new tab or window and changes nothing here.
  const tap = (h: string) => (e: React.MouseEvent) => {
    if (h === '/login') return withQuery(e, path, router.push);
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    setHash(h.includes('#') ? `#${h.split('#')[1]}` : '');
  };
  // The bar's real height (it grows with the phone's bottom safe area and the text size), for what must stay above it:
  // the chat's message box.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bar.current; const root = document.documentElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const put = () => { const h = el.offsetHeight; if (h) root.style.setProperty('--bnav-h', `${h}px`); else root.style.removeProperty('--bnav-h'); };
    put(); const barWatch = new ResizeObserver(put); barWatch.observe(el);
    return () => { barWatch.disconnect(); root.style.removeProperty('--bnav-h'); };
  }, []);
  // The most specific tab wins: /account/calendar lights Calendar, not Today.
  const match = (h: string, also: string[] = []) => { const base = h.split('#')[0]; return [base, ...also].filter((x) => (x === '/' || (x === '/account' && kind === 'pro') ? path === x : path === x || path.startsWith(x + '/'))).reduce((m, x) => Math.max(m, x.length), -1); };
  const best = Math.max(...list.map(([h, , , , a]) => match(h, a)));
  const at = (h: string) => { const [base, part] = h.split('#'); return path === base && (part ? hash === `#${part}` : !list.some(([o]) => o.startsWith(`${base}#`) && hash === `#${o.split('#')[1]}`)); };
  // "page" on the tab of this very page, "true" on the tab of its section (a pro page under Search, an order under Orders).
  const current = (h: string, also?: string[]) => (at(h) ? 'page' as const : h.includes('#') || best < 0 || match(h, also) !== best || list.some(([o]) => at(o)) ? undefined : 'true' as const);
  // A pro's Messages number counts chats waiting for them (the client spoke last, or something new in it), not notices.
  const badge = (label: string, n: number) => (label === 'Messages' ? (kind === 'pro' ? nForm(n, lang, FORMS.chatsWait) : t('Messages, {n} unread', { n })) : t('{what}: {n} waiting for you', { what: t(label), n }));
  return (
    <nav className="bnav" aria-label={t('Sections')} ref={bar} style={{ ['--tabs' as string]: list.length }}>
      {list.map(([h, ic, label, n, also]) => (
        // /urgent only decides where to go at the tap (who is on call now): no prefetch on every page, which would ask the database each time
        <Link key={h} href={h === '/login' ? loginHref(path) : h} prefetch={h === '/urgent' ? false : undefined} onClick={tap(h)}
          aria-current={current(h, also)} aria-label={n ? badge(label, n) : lang === 'es' && h === '/lounge' ? t(label) : undefined}>
          <SectionIcon name={ic} size={22} />
          <span>{lang === 'es' && h === '/lounge' ? 'Sala' : t(label)}</span>{n ? <i aria-hidden>{n > 99 ? '99+' : n}</i> : null}
        </Link>))}
    </nav>
  );
}
