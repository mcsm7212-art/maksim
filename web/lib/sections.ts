import type { SectionName } from '@/components/SectionIcon';
import type { NavKind } from './mode';
import type { Me } from './auth';

export type Tab = [href: string, icon: SectionName, label: string, badge?: number, also?: string[]];
export type AccountItem = { href: string; icon: SectionName; text: string; badge?: number };

// Desktop and phone share the same primary destinations. Only the phone uses the badge arguments here.
export function workTabs(kind: 'pro' | 'company', act = 0, msgs = 0): Tab[] {
  const messages: Tab = ['/messages', 'chat', 'Messages', msgs];
  return kind === 'pro'
    ? [['/account', 'sun', 'Today'], ['/orders', 'orders', 'Requests', act], ['/account/calendar', 'cal', 'Calendar'], messages, ['/lounge', 'lounge', 'Pro Lounge', undefined, ['/friends']]]
    : [['/business', 'orders', 'Jobs', act], ['/business/board', 'cal', 'Schedule'], ['/business/team', 'team', 'Team'], messages, ['/business/profile', 'co', 'Company']];
}

/** An office member may also have an individual pro page. Only hiring mode shows homeowner shortcuts. */
export function accountItems(me: Me, kind: Exclude<NavKind, 'guest'>, unread: number, waits: number): AccountItem[] {
  const client = kind === 'client', pro = !client && !!me.pro;
  const items: Tab[] = [
    ['/account', kind === 'pro' ? 'sun' : 'me', kind === 'pro' ? 'Today' : 'My account'],
    ['/account/settings', 'settings', 'Settings'],
    ['/account/notifications', 'bell', 'Notifications', unread],
    ['/messages', 'chat', 'Messages'],
  ];
  if (client) {
    items.push(['/orders', 'orders', 'Orders'], ['/account/bills', 'invoice', 'My bills'], ['/my-home', 'home', 'My home'],
      ['/my-pros', 'heart', 'My pros'], ['/neighbors', 'team', 'Neighbors']);
    if (!me.pro) items.push([`/client/${me.id}`, 'photo', 'My projects']);
    if (!me.pro && !me.companies.length) items.push(['/join', 'tools', 'For pros & companies']);
  }
  if (kind === 'company') {
    items.push(['/business', 'co', 'Business'], ['/business/invoices', 'invoice', 'Company invoices']);
  }
  if (pro) items.push(['/lounge', 'lounge', 'Pro Lounge'], ['/account/clients', 'team', 'My clients'], ['/account/invoices', 'invoice', 'My invoices'],
    ['/account/projects', 'photo', 'Client projects'], ['/account/reviews', 'star', 'My reviews'], ['/account/profile', 'me', 'Profile']);
  if (me.role === 'admin') items.push(['/admin', 'shield', 'Admin', waits]);
  return items.map(([href, icon, text, badge]) => ({ href, icon, text, badge }));
}
