import 'server-only';
import { cache } from 'react';
import { briefPros, type BriefPro } from './data';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

// "Whom would you recommend?": a client asks the neighbors of their own city, the answer is a pro of this site. Who may read
// what is decided by the database (migration 0101); nobody but these neighbors sees a question or who answered it. On the
// pro's page stands only how many neighbors recommend the pro, and from which cities.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type NeighborAsk = { id: string; userId: string; name: string; city: string; trade: string | null; body: string; createdAt: string; found: boolean; /** I asked it */ mine: boolean; recs: number; /** I have recommended somebody in answer */ did: boolean };
const ask = (r: any): NeighborAsk => ({ id: r.id, userId: r.user_id, name: r.name, city: r.city, trade: r.trade, body: r.body, createdAt: r.created_at, found: r.found, mine: r.mine, recs: r.recs, did: r.did });

/** The questions of my city that I may read, the newest first. */
export async function asksHere(limit = 11): Promise<NeighborAsk[]> {
  if (!isLive()) return [];
  return (((await (await supabaseServer()).rpc('neighbor_asks_here', { p_lim: limit })).data ?? []) as any[]).map(ask);
}
export async function askOne(id: string): Promise<NeighborAsk | null> {
  if (!isLive() || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return null;
  const r = ((await (await supabaseServer()).rpc('neighbor_asks_here', { p_id: id })).data as any[] | null)?.[0];
  return r ? ask(r) : null;
}
/** How many neighbors would see a question of mine. */
export async function neighborsNear(): Promise<number> {
  return isLive() ? Number((await (await supabaseServer()).rpc('neighbors_near_me')).data ?? 0) : 0;
}

/** One recommendation: `name` is null when that neighbor opened themselves to one street only and I do not live there. */
export type NeighborRec = { id: number; userId: string | null; name: string | null; note: string; createdAt: string; mine: boolean; /** had a finished job with this pro here */ hadJob: boolean };
/** The answers to a question, by pro: whom the most neighbors recommend first. */
export async function recsOn(askId: string): Promise<{ pro: BriefPro; recs: NeighborRec[] }[]> {
  if (!isLive()) return [];
  const rows = ((await (await supabaseServer()).rpc('ask_recs', { p_ask: askId })).data ?? []) as any[];
  const pros = await briefPros(rows.map((r) => r.pro_id)); const by = new Map<string, NeighborRec[]>();
  for (const r of rows) by.set(r.pro_id, [...(by.get(r.pro_id) ?? []), { id: r.id, userId: r.user_id, name: r.name, note: r.note, createdAt: r.created_at, mine: r.mine, hadJob: r.had_job }]);
  return [...by].flatMap(([id, recs]) => { const pro = pros.get(id); return pro ? [{ pro, recs }] : []; }).sort((a, b) => b.recs.length - a.recs.length || Number(b.recs.some((r) => r.hadJob)) - Number(a.recs.some((r) => r.hadJob)));
}

/** The line on a pro's page: how many neighbors, from which cities, and how many of them had a finished job with this pro. */
export type ProNeighbors = { people: number; jobs: number; cities: { city: string; people: number }[] };
export async function neighborsOf(proId: string): Promise<ProNeighbors> {
  const rows = isLive() ? (((await (await supabaseServer()).rpc('neighbor_recs_of', { p_pro: proId })).data ?? []) as any[]) : [];
  return { people: rows.reduce((n, r) => n + r.people, 0), jobs: rows.reduce((n, r) => n + r.jobs, 0), cities: rows.map((r) => ({ city: r.city, people: r.people })) };
}

/** Each recommendation behind that number, for the owner of the site (nobody else can read them): a false one is removed from there. */
export type Vote = { id: number; name: string; city: string; note: string; asked: string | null; createdAt: string };
export async function votesOf(proId: string): Promise<Vote[]> {
  if (!isLive()) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from('neighbor_recs').select('id, user_id, ask_id, city, note, created_at').eq('pro_id', proId).is('hidden_at', null).order('created_at', { ascending: false }).limit(100);
  const rows = (data ?? []) as any[], names = new Map(await Promise.all([...new Set(rows.map((r) => r.user_id as string))].map(async (u) => [u, ((await sb.rpc('public_name', { uid: u })).data as string) || ''] as const)));
  return rows.map((r) => ({ id: r.id, name: names.get(r.user_id) ?? '', city: r.city ?? '', note: r.note ?? '', asked: r.ask_id, createdAt: r.created_at }));
}

/** Whether I am in: a client who turned neighbors on and named a city. The same rule as in the database (open_neighbor). */
export const myNeighborhood = cache(async (uid: string | null | undefined, seller: boolean): Promise<{ on: boolean; city: string | null; row: any | null }> => {
  if (!isLive() || !uid) return { on: false, city: null, row: null };
  const { data } = await (await supabaseServer()).from('neighbor_settings').select('*').eq('user_id', uid).maybeSingle();
  return { on: Boolean(!seller && data?.open && (data.city ?? '').trim()), city: data?.city ?? null, row: data ?? null };
});

/** Whom I recommend (each pro once, however many questions I answered with them: `answers`), the newest first. */
export async function myRecommended(uid: string): Promise<{ pro: BriefPro; at: string; notes: string[]; answers: number }[]> {
  if (!isLive()) return [];
  const { data } = await (await supabaseServer()).from('neighbor_recs').select('pro_id, ask_id, note, created_at').eq('user_id', uid).is('hidden_at', null).order('created_at', { ascending: false }).limit(500);
  const by = new Map<string, { at: string; notes: string[]; answers: number }>();
  for (const r of (data ?? []) as any[]) { const x = by.get(r.pro_id) ?? { at: r.created_at as string, notes: [] as string[], answers: 0 }; by.set(r.pro_id, x); if (r.note) x.notes.push(r.note); if (r.ask_id) x.answers++; }
  const pros = await briefPros([...by.keys()]);
  return [...by].flatMap(([id, x]) => { const pro = pros.get(id); return pro ? [{ pro, ...x }] : []; });
}
/** Do I recommend this pro: null when not, else how many neighbors' questions I answered with them. */
export async function iRecommend(uid: string, proId: string): Promise<number | null> {
  const rows = isLive() ? (await (await supabaseServer()).from('neighbor_recs').select('ask_id').eq('user_id', uid).eq('pro_id', proId).is('hidden_at', null)).data ?? [] : [];
  return rows.length ? rows.filter((r) => r.ask_id).length : null;
}
