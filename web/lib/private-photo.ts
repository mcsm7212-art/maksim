import 'server-only';
import { NextResponse } from 'next/server';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

/** One photo of a private storage ("chat", 0079; "closed", 0096), read with the viewer's own session, so the storage rule
 *  decides who gets it; anyone else (or a signed-out visitor) gets "not found". */
export async function privatePhoto(bucket: 'chat' | 'closed', path: string | null): Promise<NextResponse> {
  const none = () => new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  if (!path || !isLive()) return none();
  const { data, error } = await (await supabaseServer()).storage.from(bucket).download(path);
  if (error || !data) return none();
  return new NextResponse(data, {
    headers: {
      'Content-Type': 'image/jpeg',
      // a private photo is not kept by the browser: on a shared computer the next account would see it from the cache
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  });
}
