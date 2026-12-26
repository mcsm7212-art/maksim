import { clientArea } from './data';
import { fingerprint } from './fingerprint';
import { LICENSE_COLS, licenseOf, ownTrade, type LicenseInfo } from './license-of';
import { ourPhotos } from './photos';
import { read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

export type Project = { id: string; clientId: string; author: string; body: string; photos: string[]; status: string; createdAt: string;
  /** no slug and no name: the page of this pro is closed (only the author still sees the project, asked for with `own`) */
  pro: { id: string; slug: string; name: string; trade: string; customTrade: string | null; accent: string; area: string; license: string | null; licenseState: LicenseInfo['state']; licenseCo: boolean } };

/** Which project this is, by its words and photos, for a second press whose first one got no answer (sendToAnother): two may have no words at all. */
export const projectPrint = (x: { body: string; photos: string[] | null }) => fingerprint([x.body, ...ourPhotos(x.photos)].join('\n'));

/** How many of the newest records such a list shows first (they are few and stand with their photos); "Show more" adds ten. */
export const FIRST = 30;
/** The ids of a person's projects, the newest first: how many there are, and which ones a page has not shown yet. */
export async function projectIds(o: { proId: string; status: string } | { clientId: string }): Promise<string[]> {
  const q = (await supabaseServer()).from('client_projects').select('id').order('created_at', { ascending: false }).limit(1000);
  return ((read(await ('proId' in o ? q.eq('pro_id', o.proId).eq('status', o.status) : q.eq('client_id', o.clientId))) ?? []) as { id: string }[]).map((r) => r.id);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Client projects: confirmed ones are public; the client and the tagged pro also see their pending ones, the client also
 *  what the pro did not confirm (`declined`). `own`: the author looks, so nothing of theirs is left out. `id`: this one only,
 *  whatever was said about it. */
export async function listProjects(o: { proId?: string; clientId?: string; proIds?: string[]; status?: string; limit?: number; own?: boolean; id?: string } = {}): Promise<Project[]> {
  if (!isLive()) return [];
  let q = (await supabaseServer()).from('client_projects').select('id, client_id, author_name, body, photos, status, created_at, pro:pros(id, slug, display_name, trade, custom_trade, accent, area, ' + LICENSE_COLS + ')')
    .order('created_at', { ascending: false }).limit(o.limit ?? 20);
  if (o.proId) q = q.eq('pro_id', o.proId);
  if (o.clientId) q = q.eq('client_id', o.clientId);
  if (o.proIds) q = q.in('pro_id', o.proIds.length ? o.proIds : ['00000000-0000-0000-0000-000000000000']);
  q = o.id ? q.eq('id', o.id) : q.eq('status', o.status ?? 'confirmed');
  const data = read<any[] | null>(await q);
  return (data ?? []).filter((r) => r.pro || o.own).map((r) => ({ id: r.id, clientId: r.client_id, author: r.author_name, body: r.body, photos: ourPhotos(r.photos), status: r.status, createdAt: r.created_at,
    pro: { id: r.pro?.id ?? '', slug: r.pro?.slug ?? '', name: r.pro?.display_name ?? '', trade: r.pro?.trade ?? '', accent: r.pro?.accent ?? '#B57A50', area: r.pro ? clientArea(r.pro) : '',
      ...((l) => ({ license: l.license, licenseState: l.state, licenseCo: l.company, customTrade: ownTrade(r.pro?.custom_trade, l.license) }))(licenseOf(r.pro)) } }));
}

/** The project that a note, a letter or Today leads to (?p=…): its page shows it wherever it stands in the list. undefined: the
 *  address names none; null: it is gone, or not for whoever looks. */
export async function askedProject(p: unknown, of: { proId: string } | { clientId: string; own: boolean }): Promise<Project | null | undefined> {
  return typeof p === 'string' && /^[0-9a-f-]{36}$/.test(p) ? (await listProjects({ ...of, id: p, limit: 1 }))[0] ?? null : undefined;
}
/** A list with that project: at its end when it is older than the ones that stand there. */
export const withAsked = (list: Project[], asked: Project | null | undefined, status: string): Project[] =>
  (asked?.status === status && !list.some((x) => x.id === asked.id) ? [...list, asked] : list);
