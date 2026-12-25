import { NextResponse, type NextRequest } from 'next/server';
import { placeSay } from '@/lib/place-say';

/** What is odd about the city and the ZIP typed in a form (lib/place-say), in the reader's language. */
export async function GET(req: NextRequest) {
  const p = new URL(req.url).searchParams;
  return NextResponse.json({ say: await placeSay(p.get('city') ?? '', p.get('zip') ?? '') }, { headers: { 'Cache-Control': 'private, no-store' } });
}
