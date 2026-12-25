'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { loginHref, withQuery } from './SignInLink';
import { FORMS, nForm } from '@/lib/i18n-base';
import { useLang, useT } from './I18n';

const I = {
  find: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  orders: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  me: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  cal: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  team: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.5c2.5 0 4.5 1.5 5.5 4.5" /></>,
  co: <><path d="M4 21V7l8-4 8 4v14" /><path d="M9 21v-5h6v5M9 10h.01M15 10h.01" /></>,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />,
  ask: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.4M12 17h.01" /></>,
};
type Kind = 'guest' | 'client' | 'pro' | 'company';
type Item = [href: string, icon: keyof typeof I, label: string, badge?: number, alsoOn?: string[]];
/** Pages reached from the account menu (the Profile hub): the Profile tab stays marked there (navigation check 12). */
const HUB = ['/my-home', '/friends', '/neighbors'];
/**
 * Sections on phones, by role (audit p11). A client searches, keeps saved pros, writes and follows orders;
 * a pro starts from Today; a company office from its jobs. Home and Find are one tab: the home page is the search.
 * A guest gets four: Search, Urgent, Questions, Sign in.
 */
function items(kind: Kind, act: number, msgs: number): Item[] {
  if (kind === 'pro') return [['/account', 'sun', 'Today'], ['/orders', 'orders', 'Requests', act], ['/account/calendar', 'cal', 'Calendar'], ['/messages', 'chat', 'Messages', msgs], ['/account/profile', 'me', 'Profile', undefined, HUB]];
  if (kind === 'company') return [['/business', 'orders', 'Jobs', act], ['/business/board', 'cal', 'Schedule'], ['/business/team', 'team', 'Team'], ['/messages', 'chat', 'Messages', msgs], ['/business/profile', 'co', 'Company']];
  const find: Item = ['/', 'find', 'Search', undefined, ['/search', '/pro', '/company', '/companies', '/services', '/near', '/compare']];
  // A guest has nothing saved, no messages and no orders yet: the tabs a first visit needs (owner's choice, 18 Dec 2026).
  if (kind === 'guest') return [find, ['/urgent', 'bolt', 'Urgent', undefined, ['/online']], ['/questions', 'ask', 'Questions'], ['/login', 'me', 'Sign in']];
  return [find, ['/my-pros', 'heart', 'Saved'], ['/messages', 'chat', 'Messages', msgs], ['/orders', 'orders', 'Orders', act], ['/account', 'me', 'Profile', undefined, HUB]];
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
  const match = (h: string, also: string[] = []) => { const base = h.split('#')[0]; return [base, ...also].filter((x) => (x === '/' ? path === '/' : path === x || path.startsWith(x + '/'))).reduce((m, x) => Math.max(m, x.length), -1); };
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
          aria-current={current(h, also)} aria-label={n ? badge(label, n) : undefined}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{I[ic]}</svg>
          <span>{t(label)}</span>{n ? <i aria-hidden>{n > 99 ? '99+' : n}</i> : null}
        </Link>))}
    </nav>
  );
}
