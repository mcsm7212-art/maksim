import { deletePhotoNow } from '@/app/account/actions';

/** "Delete photo" of a pro who leaves the page during the seconds for "Undo" (components/DeleteLater): sent by a beacon, which
 *  outlives the closing page, and once more by the next page (lib/pressed.ts), which reads the answer: a photo that is not there any
 *  more is 410, one that has to stay (the client agreed to show it, a problem of the job is open) 409. The same check as the button's own action: only the pro's own photo. */
export async function POST(req: Request) {
  const r = await deletePhotoNow(new URL(req.url).searchParams.get('id') ?? '');
  return Response.json(r.error ? r : { ok: true }, { status: !r.error ? 200 : r.stays ? 409 : r.error === 'Not this photo.' ? 410 : 503 });
}
