import 'server-only';
import { cache } from 'react';
import { getMe } from './auth';
import { briefPros, type BriefPro } from './data';
import { MOST } from './more';
import { ourPhotos } from './photos';
import { read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { pacificToday } from './time';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type QuestionRow = { id: string; userId: string; name: string; trade: string | null; city: string | null; title: string; body: string; photos: string[]; bestId: number | null; createdAt: string; answers: number };
export type AnswerView = { id: number; proId: string; name: string; body: string; createdAt: string; votes: number; voted: boolean;
  /** who answered: their city, license and reviews; null for a pro whose page is closed (the answer stays, without marks) */ pro: BriefPro | null };
export type LoungePost = { id: string; proId: string; name: string; slug: string | null; kind: 'talk' | 'help' | 'handoff' | 'idea'; ideaStatus: 'planned' | 'done' | 'later' | null; votes: number; voted: boolean; trade: string | null; city: string | null; body: string; photos: string[]; createdAt: string;
  /** "Need a hand": the day the help is needed; `foundAt`: its writer said that somebody was found (also for a passed job) */
  needOn: string | null; foundAt: string | null;
  /** how many replies there are; the replies themselves come only with the post's own page */ replyCount: number; replies: { id: number; proId: string; name: string; slug: string | null; body: string; createdAt: string }[] };

const mapQ = (r: any): QuestionRow => ({ id: r.id, userId: r.user_id, name: r.author_name, trade: r.trade, city: r.city, title: r.title, body: r.body, photos: ourPhotos(r.photos),
  bestId: r.best_answer_id, createdAt: r.created_at, answers: Array.isArray(r.answers) ? (r.answers[0]?.count ?? r.answers.length) : 0 });

/** `waiting`: without an answer yet and in my trade (the note once a day counts the same ones, 0101). */
export async function listQuestions(opts: { trade?: string | null; mine?: boolean; unanswered?: boolean; waiting?: boolean } = {}, limit = 11): Promise<QuestionRow[]> {
  if (!isLive()) return [];
  const sb = await supabaseServer(); const COLS = '*, answers!answers_question_id_fkey(count)';
  // "Waiting for an answer" is asked of the database (answer_count, 0094): among the newest questions only, an old one that
  // nobody answered would never show up here.
  let q = (opts.waiting ? (sb.rpc('my_waiting').select(COLS) as any) : sb.from('questions').select(COLS)).order('created_at', { ascending: false }).order('id').limit(limit);
  if (opts.unanswered) q = q.eq('answer_count', 0);
  if (opts.trade) q = q.eq('trade', opts.trade);
  if (opts.mine) { const me = await getMe(); if (!me) return []; q = q.eq('user_id', me.id); }
  return (read<any[] | null>(await q) ?? []).map(mapQ);
}
/** How many questions of my trade wait for an answer (a checked pro only). */
export async function waitingCount(): Promise<number> {
  if (!isLive()) return 0;
  const r = await (await supabaseServer()).rpc('my_waiting', {}, { count: 'exact', head: true }); read(r);
  return r.count ?? 0;
}

/** A question with its answers (asked once per page: its title needs it too). */
export const getQuestion = cache(async (id: string): Promise<{ q: QuestionRow; answers: AnswerView[] } | null> => {
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const sb = await supabaseServer(); const me = await getMe();
  const data = read<any>(await sb.from('questions').select('*').eq('id', id).maybeSingle());
  if (!data) return null;
  const ans = read<any[] | null>(await sb.from('answers').select('*, helpful_count, answer_votes(user_id)').eq('question_id', id));
  const pros = await briefPros((ans ?? []).map((a: any) => a.pro_id));
  const q = mapQ({ ...data, answers: ans ?? [] });
  const answers: AnswerView[] = (ans ?? []).map((a: any) => ({ id: a.id, proId: a.pro_id, name: a.author_name, body: a.body, createdAt: a.created_at,
    votes: Number(a.helpful_count ?? 0), voted: Boolean(me && (a.answer_votes ?? []).some((v: any) => v.user_id === me.id)), pro: pros.get(a.pro_id) ?? null }))
    .sort((x: AnswerView, y: AnswerView) => Number(y.id === q.bestId) - Number(x.id === q.bestId) || y.votes - x.votes || x.createdAt.localeCompare(y.createdAt));
  return { q, answers };
});

/** Somebody is still needed: nobody was found yet, and the day (if one was named) is not over. */
export const loungeOpen = (p: Pick<LoungePost, 'needOn' | 'foundAt'>) => !p.foundAt && (!p.needOn || p.needOn >= pacificToday());

const LOUNGE = '*, vote_count, lounge_replies(count), lounge_votes(pro_id)', LOUNGE_ONE = LOUNGE.replace('(count)', '(id, pro_id, author_name, author_slug, body, created_at)');
const loungeRow = (meId?: string | null) => (r: any): LoungePost => ({ id: r.id, proId: r.pro_id, name: r.author_name, slug: r.author_slug, kind: r.kind, ideaStatus: r.idea_status ?? null, votes: Number(r.vote_count ?? 0), voted: (r.lounge_votes ?? []).some((v: any) => v.pro_id === meId), trade: r.trade, city: r.city, body: r.body, photos: ourPhotos(r.photos), createdAt: r.created_at, needOn: r.need_on ?? null, foundAt: r.found_at ?? null,
    ...((l: any[]) => (l.length && 'count' in l[0] ? { replyCount: l[0].count, replies: [] } : { replyCount: l.length, replies: l.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((x) => ({ id: x.id, proId: x.pro_id, name: x.author_name, slug: x.author_slug, body: x.body, createdAt: x.created_at })) }))(r.lounge_replies ?? []) }) as LoungePost;
/** One post of the Lounge with its replies: its own page. */
export async function loungeOne(id: string, meId?: string | null): Promise<LoungePost | null> {
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const data = read<any>(await (await supabaseServer()).from('lounge_posts').select(LOUNGE_ONE).eq('id', id).maybeSingle());
  return data ? loungeRow(meId)(data) : null;
}
export async function loungeFeed(kind?: string | null, meId?: string | null, limit = 11, mine = false): Promise<LoungePost[]> {
  if (!isLive() || (mine && !meId)) return [];
  const sb = await supabaseServer();
  // Filter by the signed-in author before limiting any of the lists, including ranked ideas and open requests.
  const base = (size = limit) => {
    const q = sb.from('lounge_posts').select(LOUNGE);
    return (mine ? q.eq('pro_id', meId!) : q).order('created_at', { ascending: false }).order('id').limit(size);
  };
  // Requests for a hand and jobs to pass: the ones still open first (not settled, the day not passed). Asked for by
  // themselves: many newer ones that are settled must not push an open one out of the list.
  if (kind === 'help' || kind === 'handoff') {
    const today = pacificToday();
    const [open, old] = await Promise.all([base().eq('kind', kind).is('found_at', null).or(`need_on.is.null,need_on.gte.${today}`),
      base().eq('kind', kind).or(`found_at.not.is.null,need_on.lt.${today}`)]);
    return [open, old].flatMap((r) => read<any[] | null>(r) ?? []).slice(0, limit).map(loungeRow(meId));
  }
  // ideas: the most wanted first, among the newest two hundred (the votes are counted when a post is read); one more tells
  // the page that there are older ones
  if (kind === 'idea') return (read<any[] | null>(await base(MOST + 1).eq('kind', kind)) ?? []).map(loungeRow(meId))
    .sort((a, b) => b.votes - a.votes || b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  return (read<any[] | null>(await (kind === 'talk' ? base().eq('kind', kind) : base())) ?? []).map(loungeRow(meId));
}
