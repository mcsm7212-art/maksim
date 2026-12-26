import 'server-only';
import { after } from 'next/server';
import { CLOSED, ownClosedPhoto, ownPhotoUrl } from './photos';
import { SUPABASE_URL } from './supabase/config';
import { supabaseLater, type supabaseServer } from './supabase/server';

type Sb = Pick<Awaited<ReturnType<typeof supabaseServer>>, 'rpc' | 'storage'>;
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
 *  refused: the new copies go, the form still holds the first ones). Null: a copy did not go through, nothing changed.
 *  A photo of a client's job stays with the job (has_job_photo, 0109): under the new name of a copy nobody would know it any more. */
export async function placePhotos(sb: Sb, uid: string, picked: string[], kind: 'post' | 'lounge', closed: boolean) {
  const to: Bucket = closed ? 'closed' : 'photos', from: Bucket = closed ? 'photos' : 'closed';
  const olds: string[] = [], news: string[] = [];
  const undo = () => drop(sb, to, news);
  if (picked.length && (await sb.rpc('has_job_photo', { urls: picked })).data !== false) return null; // (also when the database does not answer)
  const photos: string[] = [];
  for (const u of picked) {
    if (closed ? ownClosedPhoto(u, uid) : ownPhotoUrl(u, uid)) { photos.push(u); continue; }
    if (!(closed ? ownPhotoUrl(u, uid) : ownClosedPhoto(u, uid))) continue; // not a photo of this person
    const old = u.slice((closed ? PUBLIC : CLOSED).length); // (the very name that was asked about above)
    // into the closed storage under a new name: from the closed address nobody can guess where the open copy was
    const path = closed ? `${uid}/${kind}-${Date.now()}-${name5()}.jpg` : old;
    const { error } = await sb.storage.from(from).copy(old, path, { destinationBucket: to });
    if (error && !/exist|duplicate/i.test(error.message)) { await undo(); return null; }
    olds.push(old); news.push(path);
    photos.push(closed ? `${CLOSED}${path}` : `${PUBLIC}${path}`);
  }
  return { photos, undo, saved: () => drop(sb, from, olds) };
}

/** The files of closed accounts that nobody holds any more: photos that waited in the storage for the administrator's decision about a report,
 *  and those the storage did not take away when the account was closed. The database names them (left_over_files, 0110), every time anew: what
 *  does not go now goes with the next visit of the administrator. Behind the page, which waits for nothing. */
export async function dropLeftOver() {
  const sb = await supabaseLater(); if (!sb) return;
  after(async () => {
    const { data, error } = await sb.rpc('left_over_files');
    if (error) { console.error('files of closed accounts not asked about', error.message); return; }
    for (const bucket of ['closed', 'photos'] as const) {
      const files = ((data ?? []) as { bucket: string; file: string }[]).filter((x) => x.bucket === bucket).map((x) => x.file);
      for (let i = 0; i < files.length; i += 100) await drop(sb, bucket, files.slice(i, i + 100));
    }
  });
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
