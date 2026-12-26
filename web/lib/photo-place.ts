import 'server-only';
import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { CLOSED, ownClosedPhoto, ownPhotoUrl } from './photos';
import { SUPABASE_URL } from './supabase/config';
import { supabaseLater, type supabaseServer } from './supabase/server';

type Sb = Pick<Awaited<ReturnType<typeof supabaseServer>>, 'rpc' | 'storage'>;
type Bucket = 'photos' | 'closed';
const PUBLIC = `${SUPABASE_URL}/storage/v1/object/public/photos/`;
const name5 = () => Math.random().toString(36).slice(2, 7).padEnd(5, '0');

/** False: the storage did not take them away. */
async function drop(sb: Sb, bucket: Bucket, paths: string[]): Promise<boolean> {
  if (!paths.length) return true;
  for (let k = 0; k < 3; k++) if (!(await sb.storage.from(bucket).remove(paths)).error) return true;
  console.error('photos left in storage', bucket, paths.length); return false;
}

/** Is the file there? Only a plain "not found" says no (a 404, or a 400 that names 404 or NoSuchKey inside: it depends on the version of the
 *  storage, and storage-js's own exists() knows only some of them). Null: no answer, nobody knows. */
const lies = async (sb: Sb, bucket: Bucket, path: string): Promise<boolean | null> => {
  const e = (await sb.storage.from(bucket).info(path)).error as { status?: number; statusCode?: string; code?: string } | null;
  return !e ? true : e.status === 404 || e.statusCode === '404' || e.code === 'NoSuchKey' ? false : null;
};
/** The names a closed photo may have in the open storage: its own, or this one when a record holds its own already (the same photo went to
 *  friends a moment ago, and the storage takes no second file under the name of a record, photo_name_free). */
const openNames = (path: string) => [path, path.replace(/\.jpg$/, '2.jpg')];

/** The name of a copy that goes into the closed storage: from the closed address nobody can guess where the open copy was. With the key that the form
 *  gives to one send of it (createPost) the same photo gets the same name every time: pressed again, the form finds its copy, and placedFrom knows it. */
const closedName = (uid: string, kind: 'post' | 'lounge', old: string, key: string | null) => {
  if (!key) return `${uid}/${kind}-${Date.now()}-${name5()}.jpg`;
  const h = createHash('sha256').update(`${key}:${old}`).digest('hex'); return `${uid}/${kind}-${String(parseInt(h.slice(0, 12), 16) % 1e13).padStart(13, '0')}-${h.slice(12, 17)}.jpg`;
};
/** The file name inside an own address. */
const fileOf = (u: string) => u.slice((u.startsWith(CLOSED) ? CLOSED : PUBLIC).length);

/** The photos picked in a form, put where the record needs them: a post for friends and the Lounge keep theirs in the closed
 *  storage, a post for everybody in the public one. The form uploads before the pro has said who the post is for, so a photo
 *  may wait in the other storage: it is copied. Then `saved()` (the record is in: the first copies go) or `undo()` (it was
 *  refused: the new copies go, the form still holds the first ones). Null: a copy did not go through, nothing changed.
 *  A photo of a client's job stays with the job (has_job_photo, 0109): under the new name of a copy nobody would know it any more.
 *  Pressed once more after a lost answer, the post of the first press may have taken a photo along into the open storage, under its own name:
 *  then that one is used there (and left alone when this record is refused), or copied back for a record that is not for everybody. And when
 *  that post never came to be, its open copy goes before the photo is shown to friends only: whoever saw the closed address could guess the open
 *  one. What the storage does not answer is not taken for done: nothing is placed then, and nothing taken away. */
export async function placePhotos(sb: Sb, uid: string, picked: string[], kind: 'post' | 'lounge', closed: boolean, key: string | null = null) {
  const to: Bucket = closed ? 'closed' : 'photos', from: Bucket = closed ? 'photos' : 'closed';
  const olds: string[] = [], news: string[] = [], before: string[] = [];
  const url = (b: Bucket, path: string) => `${b === 'closed' ? CLOSED : PUBLIC}${path}`;
  // (through dropPhotos: a second press may have put its post in with these very files while this one was still on its way)
  const undo = () => dropPhotos(sb, [...news.map((n) => url(to, n)), ...before]);
  if (picked.length && (await sb.rpc('has_job_photo', { urls: picked })).data !== false) return null; // (also when the database does not answer)
  const open = closed && kind === 'post' ? picked.filter((u) => ownClosedPhoto(u, uid)).flatMap((u) => openNames(u.slice(CLOSED.length)).map((n) => `${PUBLIC}${n}`)) : [];
  if (open.length && !(await dropPhotos(sb, open))) return null;
  const photos: string[] = [];
  for (const u of picked) {
    const here = closed ? ownClosedPhoto(u, uid) : ownPhotoUrl(u, uid), old = fileOf(u); // (the very name that was asked about above)
    const there = here && closed ? await lies(sb, 'closed', old) : here;
    if (there) { photos.push(u); continue; }
    if (!here && !(closed ? ownPhotoUrl(u, uid) : ownClosedPhoto(u, uid))) continue; // not a photo of this person
    const hidden = closedName(uid, kind, old, key), ways = there === null ? [] : closed ? (here ? openNames(old) : [old]).map((o) => [o, hidden]) : openNames(old).map((n) => [old, n]);
    let put = '';
    for (const [src, path] of ways) {
      const { error } = await sb.storage.from(from).copy(src, path, { destinationBucket: to });
      const stands = !error || (closed && !key ? false : await lies(sb, to, path)); // (a copy that stands already is only said to be there by the storage itself)
      if (stands) { put = path; if (error) before.push(url(to, path)); else news.push(path); break; }
      if (stands === null) break;
    }
    if (!put) { await undo(); return null; }
    if (!here) olds.push(old);
    photos.push(`${closed ? CLOSED : PUBLIC}${put}`);
  }
  return { photos, undo, saved: () => dropPhotos(sb, olds.map((o) => url(from, o))) };
}

/** Are the photos of a record the ones picked in the form? One that waited in the other storage keeps its file name on its way into the open one
 *  (or gets the second one, openNames); into the closed one it went under a new name: the one that comes from the form's key (closedName). Without a
 *  key the form cannot know it, and only the number of the photos is left to go by. */
export const placedFrom = (stand: string[] | null, picked: string[], uid: string, closed: boolean, key: string | null = null) => (stand ?? []).length === picked.length && picked.every((u, i) => {
  const s = stand![i]; if (s === u) return true;
  if (closed) return key ? s === `${CLOSED}${closedName(uid, 'post', fileOf(u), key)}` : !ownClosedPhoto(u, uid) && s.startsWith(CLOSED);
  return !ownPhotoUrl(u, uid) && openNames(u.slice(CLOSED.length)).some((n) => s === `${PUBLIC}${n}`);
});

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
 *  more (a photo in an open report waits for the moderator). A file that stays is no reason to say the delete failed (false: one stayed, or
 *  nobody could say). */
export async function dropPhotos(sb: Sb, urls: string[]): Promise<boolean> {
  if (!urls.length) return true;
  const { data, error } = await sb.rpc('loose_photos', { urls: urls.slice(0, 20) }); if (error) return false;
  const free = ((data ?? []) as string[]).map(String);
  const gone = await drop(sb, 'closed', free.filter((u) => u.startsWith(CLOSED)).map((u) => u.slice(CLOSED.length)));
  return (await drop(sb, 'photos', free.filter((u) => u.startsWith(PUBLIC)).map((u) => u.slice(PUBLIC.length)))) && gone;
}
