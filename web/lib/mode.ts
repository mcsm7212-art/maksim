// One account can hire and work (audit p9: "show the current role and a switch").
// The mode only changes what the bottom bar and menu lead with; every page stays reachable.
import { cookies } from 'next/headers';
import type { Me } from './auth';

export type NavKind = 'guest' | 'client' | 'pro' | 'company';

/** The work side this account has, if any. */
export const workKind = (me: Me): 'pro' | 'company' | null =>
  me.companies.some((c) => c.role !== 'technician') ? 'company' : me.pro ? 'pro' : null;

export async function navKind(me: Me | null): Promise<NavKind> {
  if (!me) return 'guest';
  const work = workKind(me);
  if (!work) return 'client';
  return (await cookies()).get('nf_mode')?.value === 'hire' ? 'client' : work;
}
