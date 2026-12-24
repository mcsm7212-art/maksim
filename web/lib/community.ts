import 'server-only';
import { getMe } from './auth';
import { LICENSE_COLS, licenseOf, type LicenseInfo } from './license-of';
import { ourPhotos } from './photos';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { pacificToday } from './time';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type QuestionRow = { id: string; userId: string; name: string; trade: string | null; city: string | null; title: string; body: string; photos: string[]; bestId: number | null; createdAt: string; answers: number };
export type AnswerView = { id: number; proId: string; name: string; slug: string | null; photoUrl: string | null; accent: string; trade: string | null; body: string; createdAt: string; votes: number; voted: boolean;
  /** checked by NovaFides now (a pro the owner has stopped keeps the answer, not the mark), and their license line */ verified: boolean; lic: LicenseInfo | null };
export type LoungePost = { id: string; proId: string; name: string; slug: string | null; kind: 'talk' | 'help' | 'handoff' | 'idea'; ideaStatus: 'planned' | 'done' | 'later' | null; votes: number; voted: boolean; trade: string | null; city: string | null; body: string; photos: string[]; createdAt: string;
  /** "Need a hand": the day the help is needed; `foundAt`: its writer said that somebody was found (also for a passed job) */
  needOn: string | null; foundAt: string | null;
  replies: { id: number; proId: string; name: string; slug: string | null; body: string; createdAt: string }[] };

const mapQ = (r: any): QuestionRow => ({ id: r.id, userId: r.user_id, name: r.author_name, trade: r.trade, city: r.city, title: r.title, body: r.body, photos: ourPhotos(r.photos),
  bestId: r.best_answer_id, createdAt: r.created_at, answers: Array.isArray(r.answers) ? (r.answers[0]?.count ?? r.answers.length) : 0 });

export async function listQuestions(opts: { trade?: string | null; mine?: boolean; unanswered?: boolean } = {}, limit = 40): Promise<QuestionRow[]> {
  if (!isLive()) return [];
  const sb = await supabaseServer();
  // "Waiting for an answer" is asked of the database (answer_count, 0094): among the newest questions only, an old one that
  // nobody answered would never show up here.
  let q = sb.from('questions').select('*, answers!answers_question_id_fkey(count)').order('created_at', { ascending: false }).limit(limit);
  if (opts.unanswered) q = q.eq('answer_count', 0);
  if (opts.trade) q = q.eq('trade', opts.trade);
  if (opts.mine) { const me = await getMe(); if (!me) return []; q = q.eq('user_id', me.id); }
  return ((await q).data ?? []).map(mapQ);
}

export async function getQuestion(id: string): Promise<{ q: QuestionRow; answers: AnswerView[] } | null> {
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const sb = await supabaseServer(); const me = await getMe();
  const { data } = await sb.from('questions').select('*').eq('id', id).maybeSingle();
  if (!data) return null;
  const { data: ans } = await sb.from('answers').select('*, helpful_count, pro:pros(slug, photo_url, accent, trade, status, ' + LICENSE_COLS + '), answer_votes(user_id)').eq('question_id', id);
  const q = mapQ({ ...data, answers: ans ?? [] });
  const answers: AnswerView[] = (ans ?? []).map((a: any) => ({ id: a.id, proId: a.pro_id, name: a.author_name, slug: a.pro?.slug ?? null, photoUrl: a.pro?.photo_url ?? null,
    accent: a.pro?.accent ?? '#B57A50', trade: a.pro?.trade ?? null, body: a.body, createdAt: a.created_at,
    votes: Number(a.helpful_count ?? 0), voted: Boolean(me && (a.answer_votes ?? []).some((v: any) => v.user_id === me.id)),
    // (a stopped pro's page is closed, so the read of it brings nothing: no mark then either)
    verified: a.pro?.status === 'verified', lic: a.pro?.status === 'verified' ? licenseOf(a.pro) : null }))
    .sort((x: AnswerView, y: AnswerView) => Number(y.id === q.bestId) - Number(x.id === q.bestId) || y.votes - x.votes || x.createdAt.localeCompare(y.createdAt));
  return { q, answers };
}

/** Somebody is still needed: nobody was found yet, and the day (if one was named) is not over. */
export const loungeOpen = (p: Pick<LoungePost, 'needOn' | 'foundAt'>) => !p.foundAt && (!p.needOn || p.needOn >= pacificToday());

const LOUNGE = '*, vote_count, lounge_replies(id, pro_id, author_name, author_slug, body, created_at), lounge_votes(pro_id)';
const loungeRow = (meId?: string | null) => (r: any): LoungePost => ({ id: r.id, proId: r.pro_id, name: r.author_name, slug: r.author_slug, kind: r.kind, ideaStatus: r.idea_status ?? null, votes: Number(r.vote_count ?? 0), voted: (r.lounge_votes ?? []).some((v: any) => v.pro_id === meId), trade: r.trade, city: r.city, body: r.body, photos: ourPhotos(r.photos), createdAt: r.created_at, needOn: r.need_on ?? null, foundAt: r.found_at ?? null,
    replies: (r.lounge_replies ?? []).sort((a: any, b: any) => a.created_at.localeCompare(b.created_at)).map((x: any) => ({ id: x.id, proId: x.pro_id, name: x.author_name, slug: x.author_slug, body: x.body, createdAt: x.created_at })) }) as LoungePost;
/** One post of the Lounge, however old: a notification or a report opens it. */
export async function loungeOne(id: string, meId?: string | null): Promise<LoungePost | null> {
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data } = await (await supabaseServer()).from('lounge_posts').select(LOUNGE).eq('id', id).maybeSingle();
  return data ? loungeRow(meId)(data) : null;
}
export async function loungeFeed(kind?: string | null, meId?: string | null, limit = 40): Promise<LoungePost[]> {
  if (!isLive()) return [];
  const sb = await supabaseServer();
  const base = () => sb.from('lounge_posts').select(LOUNGE).order('created_at', { ascending: false }).limit(limit);
  // Requests for a hand and jobs to pass: the ones still open first (not settled, the day not passed). Asked for by
  // themselves: many newer ones that are settled must not push an open one out of the list.
  if (kind === 'help' || kind === 'handoff') {
    const today = pacificToday();
    const [open, old] = await Promise.all([base().eq('kind', kind).is('found_at', null).or(`need_on.is.null,need_on.gte.${today}`),
      base().eq('kind', kind).or(`found_at.not.is.null,need_on.lt.${today}`)]);
    return [...(open.data ?? []), ...(old.data ?? [])].slice(0, limit).map(loungeRow(meId));
  }
  const rows = ((await (kind && ['talk', 'idea'].includes(kind) ? base().eq('kind', kind) : base())).data ?? []).map(loungeRow(meId));
  // ideas: the most wanted first
  return kind === 'idea' ? rows.sort((a, b) => b.votes - a.votes || b.createdAt.localeCompare(a.createdAt)) : rows;
}
