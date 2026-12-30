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

// Account, overflow and mobile destinations use the same labels and artwork.
export function accountItems(me: Me, kind: Exclude<NavKind, 'guest'>, unread: number, waits: number): AccountItem[] {
  const items: Tab[] = kind === 'client' ? [
    ['/account', 'me', 'My account'], ['/my-home', 'home', 'My home'], ['/my-pros', 'heart', 'My pros'],
    ['/orders', 'orders', 'Orders'], ['/account/bills', 'invoice', 'My bills'], ['/neighbors', 'team', 'Neighbors'],
  ] : workTabs(kind).filter(([href]) => href !== '/messages');
  if (kind === 'client' && !me.pro) items.push([`/client/${me.id}`, 'photo', 'My projects']);
  if (kind === 'company') items.push(['/business/invoices', 'invoice', 'Company invoices']);
  if (kind === 'pro') items.push(['/account/clients', 'team', 'My clients'], ['/account/invoices', 'invoice', 'My invoices'],
    ['/account/projects', 'photo', 'Client projects'], ['/account/reviews', 'star', 'My reviews'], ['/account/profile', 'me', 'Profile']);
  items.push(['/messages', 'chat', 'Messages'], ['/account/notifications', 'bell', 'Notifications', unread], ['/account/settings', 'settings', 'Settings']);
  if (me.role === 'admin') items.push(['/admin', 'shield', 'Admin', waits]);
  return items.map(([href, icon, text, badge]) => ({ href, icon, text, badge }));
}
