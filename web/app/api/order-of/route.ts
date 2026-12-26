import { NextResponse, type NextRequest } from 'next/server';
import { getMe } from '@/lib/auth';
import { filled, FORM_KEY, madeBy } from '@/lib/book-made';
import { sameSite } from '@/lib/same-site';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

/**
 * The booking form loaded again after a send without an answer asks here whether that send has made its visit, and whether the
 * visit holds what the draft says. Not a server action: those stand in one line, and a question that gets no answer would hold
 * the next send up behind it.
 */
export async function POST(req: NextRequest) {
  const none = (status = 200) => NextResponse.json({ made: null }, { status, headers: { 'Cache-Control': 'no-store' } }); // (not 200: no answer, lib/ask-site)
  if (!sameSite(req.headers)) return none(403);
  if (!isLive()) return none();
  let b: { key?: unknown; form?: Record<string, unknown>; photos?: unknown } = {}; try { b = await req.json(); } catch { return none(400); }
  const key = String(b?.key ?? ''), me = FORM_KEY.test(key) ? await getMe() : null; if (!me) return none();
  const made = await madeBy(await supabaseServer(), me.id, key, filled((k) => String(b.form?.[k] ?? '').slice(0, 4000).trim()),
    Array.isArray(b.photos) ? b.photos.slice(0, 12).map(String) : null);
  return made === undefined ? none(503) : NextResponse.json({ made }, { headers: { 'Cache-Control': 'no-store' } });
}
