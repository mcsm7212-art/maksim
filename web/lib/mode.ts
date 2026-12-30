import { cookies } from 'next/headers';
import { getMe, type Me } from '@/lib/auth';

export type NavKind = 'guest' | 'client' | 'pro' | 'company';
export type Workspace = Exclude<NavKind, 'guest'>;

/** An office requires owner/manager membership. A technician works in their own pro profile. */
export const hasOffice = (me: Me) => me.companies.some((c) => c.role !== 'technician');
export const workKind = (me: Me): 'pro' | 'company' | null =>
  hasOffice(me) ? 'company' : me.pro ? 'pro' : null;
export const available = (me: Me, kind: Workspace) =>
  kind === 'client' || (kind === 'pro' ? !!me.pro : hasOffice(me));

/** A preference never grants a role. Old "work" cookies keep the original default. */
export function preferred(me: Me, value?: string): Workspace {
  if (value === 'hire') return 'client';
  if ((value === 'pro' || value === 'company') && available(me, value)) return value;
  return workKind(me) ?? 'client';
}

export async function navKind(me: Me | null): Promise<NavKind> {
  if (!me) return 'guest';
  if (!workKind(me)) return 'client';
  return preferred(me, (await cookies()).get('nf_mode')?.value);
}

export const roleName = { client: 'Client', pro: 'Pro', company: 'Company' } as const;
export const roleHome = { client: '/', pro: '/account', company: '/business' } as const;
export const switchLabel = { client: 'Switch to hiring a pro', pro: 'Switch to pro work', company: 'Switch to company office' } as const;

/** Keep the original guest/demo checks on the page. Check the mode before loading any role-specific data. */
export async function otherRole(kind: Workspace): Promise<boolean> {
  const me = await getMe();
  return !!me && (await navKind(me)) !== kind;
}
