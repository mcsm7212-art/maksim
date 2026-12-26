import 'server-only';
import { CLOSED, ownClosedPhoto, ownPhotoUrl } from './photos';
import { SUPABASE_URL } from './supabase/config';
import type { supabaseServer } from './supabase/server';

type Sb = Awaited<ReturnType<typeof supabaseServer>>;
type Bucket = 'photos' | 'closed';
const PUBLIC = `${SUPABASE_URL}/storage/v1/object/public/photos/`;
const name5 = () => Math.random().toString(36).slice(2, 7).padEnd(5, '0');

async function drop(sb: Sb, bucket: Bucket, paths: string[]) {
  if (!paths.length) return;
  for (let k = 0; k < 3; k++) if (!(await sb.storage.from(bucket).remove(paths)).error) return;
  console.error('photos left in storage', bucket, paths.length);
}

/** The photos picked in a form, put where the record needs them: a post for friends and the Lounge keep theirs in the closed
 *  storage, a post for everybody in the public one. The form uploads before the pro has said who the post is for, so a photo
 *  may wait in the other storage: it is copied. Then `saved()` (the record is in: the first copies go) or `undo()` (it was
 *  refused: the new copies go, the form still holds the first ones). Null: a copy did not go through, nothing changed. */
export async function placePhotos(sb: Sb, uid: string, picked: string[], kind: 'post' | 'lounge', closed: boolean) {
  const to: Bucket = closed ? 'closed' : 'photos', from: Bucket = closed ? 'photos' : 'closed';
  const olds: string[] = [], news: string[] = [];
  const undo = () => drop(sb, to, news);
  const photos: string[] = [];
  for (const u of picked) {
    if (closed ? ownClosedPhoto(u, uid) : ownPhotoUrl(u, uid)) { photos.push(u); continue; }
    if (!(closed ? ownPhotoUrl(u, uid) : ownClosedPhoto(u, uid))) continue; // not a photo of this person
    const old = closed ? decodeURIComponent(u.slice(PUBLIC.length)) : u.slice(CLOSED.length);
    // into the closed storage under a new name: from the closed address nobody can guess where the open copy was
    const path = closed ? `${uid}/${kind}-${Date.now()}-${name5()}.jpg` : old;
    const { error } = await sb.storage.from(from).copy(old, path, { destinationBucket: to });
    if (error && !/exist|duplicate/i.test(error.message)) { await undo(); return null; }
    olds.push(old); news.push(path);
    photos.push(closed ? `${CLOSED}${path}` : `${PUBLIC}${path}`);
  }
  return { photos, undo, saved: () => drop(sb, from, olds) };
}

/** The photos kept with a report whose writer closed the account while it was open: they waited in the storage for the administrator's
 *  decision, and after it nobody holds them. The database says of each file whether that is so (photo_left_over, 0109): a photo of
 *  somebody who is still here, or one that another open report shows, stays. */
export async function dropLeftOver(sb: Sb, urls: string[]) {
  for (const [bucket, at] of [['closed', CLOSED], ['photos', PUBLIC]] as [Bucket, string][]) {
    const free: string[] = [];
    for (const file of new Set(urls.filter((u) => u.startsWith(at)).map((u) => decodeURIComponent(u.slice(at.length))))) {
      const { data, error } = await sb.rpc('photo_left_over', { file });
      if (error) console.error('photo of a closed account not asked about', bucket, error.message); else if (data === true) free.push(file);
    }
    await drop(sb, bucket, free);
  }
}

/** "Its photos go too": after a person deleted their record, its files go as well. The database says which nobody holds any
 *  more (a photo in an open report waits for the moderator). A file that stays is no reason to say the delete failed. */
export async function dropPhotos(sb: Sb, urls: string[]) {
  if (!urls.length) return;
  const { data } = await sb.rpc('loose_photos', { urls: urls.slice(0, 20) });
  const free = ((data ?? []) as string[]).map(String);
  await drop(sb, 'closed', free.filter((u) => u.startsWith(CLOSED)).map((u) => u.slice(CLOSED.length)));
  await drop(sb, 'photos', free.filter((u) => u.startsWith(PUBLIC)).map((u) => u.slice(PUBLIC.length)));
}
