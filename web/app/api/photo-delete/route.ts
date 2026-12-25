import { deletePhotoNow } from '@/app/account/actions';

/** "Delete photo" of a pro who leaves the page during the seconds for "Undo" (components/DeleteLater): sent by a beacon, which
 *  outlives the closing page. The same check as the button's own action: only the pro's own photo. */
export async function POST(req: Request) {
  const r = await deletePhotoNow(new URL(req.url).searchParams.get('id') ?? '');
  return Response.json(r, { status: r.error ? 400 : 200 });
}
