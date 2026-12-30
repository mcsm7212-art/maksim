// This is a navigation preference. Profiles, company membership and invitations are still checked on the destination page.
export type Entry = 'client' | 'pro' | 'company';
export function entryFor(next: string, as?: unknown): Entry | undefined {
  const path = next.split(/[?#]/)[0];
  if (path === '/join/pro' || path.startsWith('/join/by/')) return 'pro';
  if (path === '/join/company') return 'company';
  if (path.startsWith('/invite/')) return; // only the team can say which role this link offers
  if (as === 'client' || /^\/pro\/[\w-]+\/confirm$/.test(path) || ['/book', '/my-home', '/my-pros', '/account/bills'].includes(path)) return 'client';
}

/** Carry the client choice through the code, mail link and retry. Work registration already has a dedicated destination. */
export function entryQuery(next: string, entry?: Entry) {
  return new URLSearchParams({ next, ...(entry === 'client' && { as: 'client' }) }).toString();
}

export const entryMode = (entry: Entry) => entry === 'client' ? 'hire' : entry;
