import { NextResponse, type NextRequest } from 'next/server';
import { namesFor, wordsBefore, type Found } from '@/lib/find-typing';
import { findByName } from '@/lib/names-index';

export const runtime = 'nodejs';

/**
 * Pros and companies by name for the search box while a client types (?q=max so): four at most, the closest first, and
 * only what their pages show to everybody. The same names as "Found by name" on the results page (lib/names-index.ts).
 * The answer is the same whoever asks (no demo profiles), so it may be kept for a minute for everybody; an error is not kept.
 * &pros=1: checked pros only, up to nine (components/PickPro.tsx shows eight and says when there are more).
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim(); let names: Found[] = [], cache = 'public, max-age=60, s-maxage=60', status = 200;
  const pros = req.nextUrl.searchParams.get('pros') === '1';
  if (q.length >= 2 && q.length <= 80) try {
    const before = wordsBefore(q); let hits = before ? await findByName(before, 1e4, true, pros) : [];
    if (!hits.length) hits = await findByName(q, 1e4, true, pros); // whole words, and "plumber Ed", where only the last one is a name
    names = namesFor(q, hits, pros ? 9 : 4).map((n) => ({ kind: n.kind, slug: n.slug, name: n.name, trade: n.trade, custom: n.custom, firm: n.firm, area: n.area, fresh: n.fresh, paused: n.paused, fit: n.fit }));
  } catch { cache = 'no-store'; if (pros) status = 503; /* the search box shows its jobs without names; the picker says that the search did not work */ }
  return NextResponse.json({ names }, { status, headers: { 'Cache-Control': cache } });
}
