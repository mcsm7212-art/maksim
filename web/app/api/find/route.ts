import { NextResponse, type NextRequest } from 'next/server';
import { namesFor, wordsBefore, type Found } from '@/lib/find-typing';
import { findByName } from '@/lib/names-index';

export const runtime = 'nodejs';

/**
 * Pros and companies by name for the search box while a client types (?q=max so): four at most, the closest first, and
 * only what their pages show to everybody. The same names as "Found by name" on the results page (lib/names-index.ts).
 * The answer is the same whoever asks (no demo profiles), so it may be kept for a minute for everybody; an error is not kept.
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim(); let names: Found[] = [], cache = 'public, max-age=60, s-maxage=60';
  if (q.length >= 2 && q.length <= 80) try {
    const before = wordsBefore(q); let hits = before ? await findByName(before, 1e4, true) : [];
    if (!hits.length) hits = await findByName(q, 1e4, true); // whole words, and "plumber Ed", where only the last one is a name
    names = namesFor(q, hits).map((n) => ({ kind: n.kind, slug: n.slug, name: n.name, trade: n.trade, custom: n.custom, firm: n.firm, area: n.area, fresh: n.fresh, paused: n.paused, fit: n.fit }));
  } catch { cache = 'no-store'; /* the box shows its jobs without names */ }
  return NextResponse.json({ names }, { headers: { 'Cache-Control': cache } });
}
