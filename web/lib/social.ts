import 'server-only';
import { cache } from 'react';
import { getMe } from './auth';
import { navKind } from './mode';
import { clientArea, takesJobs } from './data';
import { getT } from './i18n';
import { LICENSE_COLS, licenseOf, ownTrade, type LicenseInfo } from './license-of';
import { ourFile, ourPhotos } from './photos';
import { extra, read } from './read';
import { shownName } from './shown-name';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { pacificToday } from './time';

export type CommentView = { id: number; userId: string; name: string; slug: string | null; body: string; createdAt: string };
export type PostTag = 'work' | 'tip' | 'question' | 'partner';
export const POST_TAGS: Record<PostTag, string> = { work: 'Finished work', tip: 'Tip', question: 'Question', partner: 'Looking for a partner' };
export type PostView = { id: string; body: string; photos: string[]; createdAt: string; likes: number; liked: boolean; /** the comments themselves come only with the post's own page */ commentCount: number; comments: CommentView[]; tag: PostTag; pinned: boolean; audience: 'public' | 'friends';
  pro: { id: string; slug: string; name: string; photoUrl: string | null; accent: string; trade: string; customTrade?: string | null; area: string; license: string | null; licenseState: LicenseInfo['state']; licenseCo?: boolean } };
/** `license`: the license the colleague works under (their own checked one, or a checked company's), as on their page;
 *  `licenseState` says why there is none (being checked, expired, or no license). */
export type Colleague = { id: string; /** paused with "Do not show me to new clients" */ away: boolean; slug: string; name: string; trade: string; customTrade: string | null; photoUrl: string | null; accent: string; note: string | null;
  license: string | null; licenseState: LicenseInfo['state']; company: boolean };

/** The signed-in user's saved / hidden pros: pro_id → status. */
export const mySaves = cache(async (): Promise<Map<string, 'saved' | 'hidden'>> => {
  if (!isLive()) return new Map();
  const me = await getMe(); if (!me) return new Map();
  const data = read(await (await supabaseServer()).from('pro_saves').select('pro_id, status').eq('user_id', me.id));
  return new Map((data ?? []).map((r) => [r.pro_id as string, r.status as 'saved' | 'hidden']));
});

export async function saveCount(proId: string): Promise<number> {
  if (!isLive()) return 0;
  return Number(read(await (await supabaseServer()).rpc('save_counts', { ids: [proId] }))?.[0]?.saves ?? 0);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// How many likes comes as a number (database: like_count, 0094); of the likes themselves everyone reads only their own.
const POST_SELECT = 'id, body, photos, created_at, tag, pinned, audience, like_count, pro:pros(id, slug, display_name, photo_url, accent, trade, custom_trade, area, ' + LICENSE_COLS + '), post_likes(user_id), post_comments(count)';
const POST_ONE = POST_SELECT.replace('(count)', '(id, user_id, author_name, author_slug, body, created_at)');
function mapPosts(rows: any[], meId: string | null): PostView[] {
  return rows.filter((r) => r.pro).map((r) => ({
    id: r.id, body: r.body, photos: ourPhotos(r.photos), createdAt: r.created_at, tag: (r.tag ?? 'work') as PostTag, pinned: Boolean(r.pinned), audience: r.audience === 'friends' ? 'friends' : 'public',
    likes: Number(r.like_count ?? 0), liked: Boolean(meId && (r.post_likes ?? []).some((l: any) => l.user_id === meId)),
    ...((l: any[]) => (l.length && 'count' in l[0] ? { commentCount: l[0].count as number, comments: [] }
      : { commentCount: l.length, comments: l.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => ({ id: c.id, userId: c.user_id, name: c.author_name, slug: c.author_slug, body: c.body, createdAt: c.created_at })) }))(r.post_comments ?? []),
    pro: { id: r.pro.id, slug: r.pro.slug, name: r.pro.display_name, photoUrl: ourFile(r.pro.photo_url), accent: r.pro.accent ?? '#B57A50', trade: r.pro.trade, area: clientArea(r.pro),
      // As on the profile: a technician of a checked company works under the company's license, and the post says so.
      ...((l) => ({ customTrade: ownTrade(r.pro.custom_trade, l.license), license: l.license, licenseState: l.state, licenseCo: l.company }))(licenseOf(r.pro)) },
  }));
}

export async function postsOf(proId: string, limit = 6): Promise<PostView[]> {
  if (!isLive()) return [];
  const me = await getMe();
  // The same account can be a colleague and a client. Filter before the limit so
  // friends-only posts don't displace public ones when viewing the profile as a client.
  let q = (await supabaseServer()).from('posts').select(POST_SELECT).eq('pro_id', proId);
  if (await navKind(me) !== 'pro') q = q.eq('audience', 'public');
  const data = read<any[] | null>(await q.order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(limit));
  return mapPosts(data ?? [], me?.id ?? null);
}

/** Feed: posts from pros the user saved (following), or the newest posts from everyone (discover). */
export async function feed(kind: 'following' | 'discover', limit = 11, tag?: string | null): Promise<PostView[]> {
  if (!isLive()) return [];
  const me = await getMe();
  const sb = await supabaseServer();
  let q = sb.from('posts').select(POST_SELECT).order('created_at', { ascending: false }).limit(limit);
  if (await navKind(me) !== 'pro') q = q.eq('audience', 'public');
  if (tag && tag in POST_TAGS) q = q.eq('tag', tag);
  if (kind === 'following') {
    const ids = [...(await mySaves()).entries()].filter(([, s]) => s === 'saved').map(([id]) => id);
    if (!ids.length) return [];
    q = q.in('pro_id', ids);
  }
  return mapPosts(read<any[] | null>(await q) ?? [], me?.id ?? null);
}

/** One post with its comments (asked once per page: its title needs it too). */
export const postById = cache(async (id: string): Promise<PostView | null> => {
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const me = await getMe();
  const data = read<any>(await (await supabaseServer()).from('posts').select(POST_ONE).eq('id', id).maybeSingle());
  return data ? mapPosts([data], me?.id ?? null)[0] ?? null : null;
});

/** How many people asked for the same after seeing these posts, which are mine: one question for the whole list. */
export async function askedAfter(ids: string[]): Promise<Map<string, number>> {
  if (!isLive() || !ids.length) return new Map();
  const data = read(await (await supabaseServer()).from('posts').select('id, work_requests(count)').in('id', ids));
  return new Map(((data ?? []) as any[]).map((r) => [r.id as string, Number(r.work_requests?.[0]?.count ?? 0)]));
}

export async function colleaguesOf(proId: string): Promise<Colleague[]> {
  if (!isLive()) return [];
  const data = read<any[] | null>(await (await supabaseServer()).from('pro_recommendations')
    .select('note, colleague:pros!pro_recommendations_colleague_id_fkey(id, slug, display_name, trade, custom_trade, photo_url, accent, status, accepting, paused_until, hide_paused, ' + LICENSE_COLS + ')')
    .eq('pro_id', proId).order('created_at'));
  return (data ?? []).filter((r: any) => r.colleague && r.colleague.status === 'verified').map((r: any) => {
    const l = licenseOf(r.colleague); // the same rule as the colleague's own page (mapPro)
    return {
      id: r.colleague.id, away: Boolean(r.colleague.hide_paused) && !takesJobs(r.colleague), slug: r.colleague.slug, name: r.colleague.display_name, trade: r.colleague.trade, customTrade: ownTrade(r.colleague.custom_trade, l.license),
      photoUrl: ourFile(r.colleague.photo_url), accent: r.colleague.accent ?? '#B57A50', note: r.note,
      license: l.license, licenseState: l.state, company: l.company,
    };
  });
}

/** friend: both added each other. outgoing: I asked. incoming: they asked. declined: they asked and I said no (only I see it). */
export type FriendKind = 'friend' | 'incoming' | 'outgoing' | 'declined';
/** `phone`: the number the pro shows to everyone, while they take calls (a number for clients only is not here: the site
 *  promises that only clients see it). */
export type Friend = { id: string; slug: string; name: string; trade: string; customTrade: string | null; photoUrl: string | null; accent: string; area: string | null; online: boolean; phone: string | null; kind: FriendKind;
  /** NovaFides checked the profile: only such a pro can be added to friends and invited to a job */ checked: boolean; /** an example profile: nobody to write to */ demo: boolean } & LicenseInfo;
/** Who is who for me, and since when (database: my_friends, 0098). Read once per page. */
const friendRows = cache(async (): Promise<{ id: string; kind: FriendKind; since: string }[]> => {
  if (!isLive() || !(await getMe())) return []; // a guest has no friends, and the database lets nobody else ask
  const data = read(await (await supabaseServer()).rpc('my_friends'));
  return ((data ?? []) as any[]).map((r) => ({ id: r.pro_id, kind: r.kind, since: r.since }));
});
export async function friendKinds(): Promise<Map<string, FriendKind>> { return new Map((await friendRows()).map((r) => [r.id, r.kind])); }
/** Requests that wait for my answer, the oldest first (Today). */
export async function friendAsks(): Promise<{ id: string; name: string; since: string }[]> {
  const asks = (await friendRows()).filter((r) => r.kind === 'incoming').sort((a, b) => a.since.localeCompare(b.since)); if (!asks.length) return [];
  const data = read(await (await supabaseServer()).from('pros').select('id, display_name').in('id', asks.map((r) => r.id)));
  return asks.flatMap((r) => { const p = (data ?? []).find((x) => x.id === r.id); return p ? [{ id: r.id, name: p.display_name as string, since: r.since }] : []; });
}
/** Friends we have in common with these pros (database: pro_hints, 0098): how many, and the first two by name. A pro who is
 *  not in the answer is not offered anywhere (a block between us, or a stopped profile). */
export type Hint = { common: number; names: string[] };
export async function proHints(ids: string[]): Promise<Map<string, Hint>> {
  if (!isLive() || !ids.length) return new Map();
  const data = read<any[] | null>(await (await supabaseServer()).rpc('pro_hints', { ids: ids.slice(0, 100) })); // (without an answer a search would say "nobody")
  return new Map(((data ?? []) as any[]).map((r) => [r.pro_id as string, { common: r.common, names: r.names ?? [] }]));
}
/** Colleagues to whose link I said yes while my profile waits for its check: friends on the day it is done (database: my_waiting_links).
 *  null: no answer. */
export async function myWaitingLinks(): Promise<{ id: string; slug: string; name: string }[] | null> {
  if (!isLive()) return null;
  return extra<any[] | null>(await (await supabaseServer()).rpc('my_waiting_links'))?.map((r) => ({ id: r.id, slug: r.slug, name: r.name })) ?? null;
}
/** My own link for a colleague who is not on the site yet, and how many came by it; null until my profile is checked. */
export async function myProLink(): Promise<{ code: string; came: number } | null> {
  if (!isLive()) return null;
  const r = extra<any[] | null>(await (await supabaseServer()).rpc('my_pro_link'))?.[0];
  return r ? { code: r.code, came: r.came } : null;
}
/** Whose link it is, as anyone sees that pro; null when the link does not work. */
export async function proOfLink(code: string): Promise<Friend | null> {
  if (!isLive() || !/^[a-z0-9]{10}$/i.test(code)) return null;
  // (a database that does not answer says so: the link of a friend never looks broken because of one bad minute)
  const sb = await supabaseServer(); const id = read<string | null>(await sb.rpc('pro_link_from', { c: code })); if (!id) return null;
  const p = read<any>(await sb.from('pros').select(FRIEND_COLS).eq('id', id).maybeSingle());
  return p ? asFriend(p, (await friendKinds()).get(id) ?? 'outgoing') : null;
}
export const FRIEND_COLS = 'id, slug, status, is_demo, display_name, trade, custom_trade, photo_url, accent, area, online_until, public_phone, accepting, paused_until, call_pause, ' + LICENSE_COLS;
/** Calls are off while the pro is paused, unless they chose to take them then (the same rule as on their page). */
const takesCalls = (p: any) => p.call_pause === false || p.accepting !== false || Boolean(p.paused_until && p.paused_until <= pacificToday());
export const asFriend = (p: any, kind: FriendKind): Friend => ({ id: p.id, slug: p.slug, name: p.display_name, trade: p.trade, customTrade: ownTrade(p.custom_trade, licenseOf(p).license), photoUrl: ourFile(p.photo_url), accent: p.accent ?? '#B57A50', area: p.area ?? null,
  online: Boolean(p.online_until && new Date(p.online_until) > new Date()), phone: p.public_phone && takesCalls(p) ? p.public_phone : null, kind, checked: p.status === 'verified', demo: Boolean(p.is_demo), ...licenseOf(p) });
/** My pro friends (mutual), requests to me, my requests that are not answered yet, and the ones I declined. */
export async function myFriends(): Promise<Friend[]> {
  const kinds = await friendKinds(); if (!kinds.size) return [];
  const data = read(await (await supabaseServer()).from('pros').select(FRIEND_COLS).in('id', [...kinds.keys()]));
  return ((data ?? []) as any[]).map((p) => asFriend(p, kinds.get(p.id)!))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}
/** The friends feed: my posts and my friends' posts (public and friends-only; the database hides what I may not see),
 *  the newest first. */
export async function friendsFeed(ids: string[], limit = 11): Promise<PostView[]> {
  if (!isLive() || !ids.length) return [];
  const me = await getMe();
  return mapPosts(read<any[] | null>(await (await supabaseServer()).from('posts').select(POST_SELECT).in('pro_id', ids).order('created_at', { ascending: false }).order('id').limit(limit)) ?? [], me?.id ?? null);
}
/** My own numbers, counted in the database (not on the newest page of the feed): posts, and the photos only friends see. */
export async function myPostCounts(uid: string): Promise<{ posts: number; friendPhotos: string[] }> {
  if (!isLive()) return { posts: 0, friendPhotos: [] };
  const sb = await supabaseServer();
  const [n, own] = await Promise.all([
    sb.from('posts').select('id', { count: 'exact', head: true }).eq('pro_id', uid),
    sb.from('posts').select('photos').eq('pro_id', uid).eq('audience', 'friends').order('created_at', { ascending: false }).limit(1000),
  ]);
  read(n);
  return { posts: n.count ?? 0, friendPhotos: (read(own) ?? []).flatMap((r) => ourPhotos(r.photos)) };
}

/** Of these pros, the ones who take nothing from me as a colleague (their "Messages from other pros" setting): `mate`, no
 *  invites to a job; `chat`, the ones of them I cannot write to either. A client can always write: a pro I ordered work
 *  from, or who orders from me, reads me whatever the setting says (database: is_colleague_chat, 0093). The setting is
 *  about two checked pros only. When the database does not answer, nobody is called closed: the button stays, and the database
 *  says no when it must. */
export type Shut = { chat: Set<string>; mate: Set<string> };
export async function closedToMe(ids: string[]): Promise<Shut> {
  const out = new Set<string>(), none: Shut = { chat: out, mate: out };
  if (!isLive() || !ids.length) return none;
  const me = await getMe(); if (!me?.pro || me.pro.status === 'pending') return none;
  const sb = await supabaseServer();
  for (const id of extra<string[] | null>(await sb.rpc('chats_closed_to_me', { ids })) ?? []) out.add(id);
  if (!out.size) return none;
  const list = [...out], some = `(${list.join(',')})`;
  const [chats, jobs, asks] = await Promise.all([
    sb.from('conversations').select('client_id, pro_id, between_pros').is('company_id', null).is('peer_id', null)
      .or(`and(client_id.eq.${me.id},pro_id.in.${some}),and(pro_id.eq.${me.id},client_id.in.${some})`).order('last_message_at', { ascending: false }).then(extra),
    sb.from('bookings').select('pro_id').eq('client_id', me.id).in('pro_id', list).then(extra),
    sb.from('work_requests').select('pro_id').eq('client_id', me.id).in('pro_id', list).then(extra),
  ]);
  const chat = new Set(list.filter((id) => {
    const c = ((chats ?? []) as any[]).find((x) => (x.client_id === me.id ? x.pro_id : x.client_id) === id); // the chat that opens
    return c ? Boolean(c.between_pros) : Boolean(chats && jobs && asks) && ![...jobs!, ...asks!].some((x) => x.pro_id === id);
  }));
  return { chat, mate: out };
}

/** Pros I know: a finished job with me here, or saved. For "who did this work" and "whom do you recommend". */
export type KnownPro = { id: string; slug: string; name: string; trade: string; customTrade: string | null; hadJob: boolean };
export async function knownPros(uid: string): Promise<KnownPro[]> {
  if (!isLive()) return [];
  const sb = await supabaseServer(); const COLS = 'id, slug, display_name, trade, custom_trade, is_demo, status, ' + LICENSE_COLS;
  const [b, s] = await Promise.all([
    sb.from('bookings').select(`pro:pros!bookings_pro_id_fkey(${COLS})`).eq('client_id', uid).eq('status', 'done').then((r) => read<any[] | null>(r)),
    sb.from('pro_saves').select(`pro:pros(${COLS})`).eq('user_id', uid).eq('status', 'saved').then((r) => read<any[] | null>(r)),
  ]);
  const seen = new Map<string, KnownPro>();
  for (const [list, hadJob] of [[b, true], [s, false]] as const) for (const { pro: p } of list ?? [])
    if (p && !p.is_demo && p.status === 'verified' && !seen.has(p.id)) seen.set(p.id, { id: p.id, slug: p.slug, name: p.display_name, trade: p.trade, customTrade: ownTrade(p.custom_trade, licenseOf(p).license), hadJob });
  return [...seen.values()];
}

/** People I can send something to in a chat: pro friends and my "Pros I need" (as pro:slug; not the example profiles), and neighbors I
 *  already talk to (as conv:id). */
export type SendTarget = { key: string; name: string; group: 'friends' | 'helpers' | 'neighbors' };
export async function sendTargets(skipProId?: string): Promise<SendTarget[]> {
  if (!isLive()) return [];
  const me = await getMe(); if (!me) return [];
  const sb = await supabaseServer();
  const out: SendTarget[] = [];
  if (me.pro) {
    const friends = (await myFriends()).filter((f) => f.kind === 'friend' && !f.demo && f.id !== skipProId);
    const h = read<any[] | null>(await sb.from('pro_helpers').select('helper:pros!pro_helpers_helper_id_fkey(id, slug, display_name, is_demo)').eq('pro_id', me.id).limit(80));
    const helpers = (h ?? []).map((r) => (Array.isArray(r.helper) ? r.helper[0] : r.helper)).filter((p) => p && !p.is_demo && p.id !== skipProId);
    // Leave out pros who would refuse the message, so the list never offers a dead end.
    const { chat: closed } = await closedToMe([...friends.map((f) => f.id), ...helpers.map((p) => p.id)]);
    out.push(...friends.filter((f) => !closed.has(f.id)).map((f) => ({ key: `pro:${f.slug}`, name: f.name, group: 'friends' as const })));
    const seen = new Set(friends.map((f) => f.id));
    for (const p of helpers) if (!seen.has(p.id) && !closed.has(p.id)) out.push({ key: `pro:${p.slug}`, name: p.display_name, group: 'helpers' });
  }
  const nb = read<any[] | null>(await sb.from('conversations').select('id, client_id, peer_id').not('peer_id', 'is', null).order('last_message_at', { ascending: false }).limit(30));
  const tr = await getT();
  await Promise.all((nb ?? []).map(async (c: any) => {
    const other = c.client_id === me.id ? c.peer_id : c.client_id;
    const name = read<string | null>(await sb.rpc('neighbor_name', { uid: other })) || ''; // the name of the chat itself
    if (name) out.push({ key: `conv:${c.id}`, name: shownName(name, tr), group: 'neighbors' });
  }));
  return out;
}
