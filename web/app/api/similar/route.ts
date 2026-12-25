import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { topicsOf } from '@/lib/search';
import { similarTo, type Asked } from '@/lib/similar';
import { isLive, SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';

type Row = { id: string; title: string; best_answer_id: number | null; answer_count: number };
const COLS = 'id, title, best_answer_id, answer_count';
/** The newest answered questions, as every visitor may read them, with what each is about: read again after every new
 *  answer, and every five minutes. */
const load = unstable_cache(async (): Promise<Asked[]> => {
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.from('questions').select(COLS).gt('answer_count', 0).order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  return ((data ?? []) as unknown as Row[]).map((q) => ({ id: q.id, title: q.title, answers: q.answer_count, solved: q.best_answer_id != null, ...topicsOf(q.title) }));
}, ['answered-questions-1'], { revalidate: 300, tags: ['answered-questions'] });

/** What was asked and answered already, for the words typed so far (?q=): three at most. The list is a few minutes old, so
 *  the ones found are read once more with the visitor's own rights: a question removed since then does not come back here. */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 140);
  let list: { id: string; title: string; answers: number; solved: boolean }[] = [];
  if (isLive() && q) try {
    const found = similarTo(q, await load());
    if (found.length) {
      const { data } = await (await supabaseServer()).from('questions').select(COLS).in('id', found.map((x) => x.id));
      const now = new Map(((data ?? []) as unknown as Row[]).map((x) => [x.id, x]));
      list = found.flatMap((x) => { const r = now.get(x.id); return r && r.answer_count > 0 ? [{ id: r.id, title: r.title, answers: r.answer_count, solved: r.best_answer_id != null }] : []; });
    }
  } catch { /* the form works without them */ }
  return NextResponse.json({ list }, { headers: { 'Cache-Control': 'private, no-store' } });
}
