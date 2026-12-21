import { NextResponse } from 'next/server';
import { chatPhotoPath } from '@/lib/photos';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

// A private chat photo (bucket "chat", 0079). It is read with the viewer's own session, so the storage rule decides:
// the sender, the people of the chat and moderators get it; anyone else (or a signed-out visitor) gets "not found".
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = chatPhotoPath((await params).path ?? []);
  const none = () => new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  if (!path || !isLive()) return none();
  const sb = await supabaseServer();
  const { data, error } = await sb.storage.from('chat').download(path);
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
