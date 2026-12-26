import { SUPABASE_URL } from './supabase/config';
/** Only accept photo URLs from this user's own folder in our storage, by the plain name the upload gave the file (as own_photo in the
 *  database, 0109): "%2D" for a "-" would open the same file, and nobody would know it as the photo of a client's job (lib/photo-place.ts). */
export const ownPhotoUrl = (url: string, uid: string) => {
  const own = `${SUPABASE_URL}/storage/v1/object/public/photos/${uid}/`;
  return url.startsWith(own) && /^[A-Za-z0-9._-]+$/.test(url.slice(own.length)) && !url.includes('..');
};
/** A private chat photo this user uploaded (lib/upload.ts uploadChatPhotos): "/chat-photo/<user id>/chat-<stamp>.jpg". */
export const ownChatPhoto = (ref: string, uid: string) => ref.startsWith(`/chat-photo/${uid}/`) && CHAT_FILE.test(ref);
/** The storage path of a chat photo address, or null when it is not one. */
export const chatPhotoPath = (parts: string[]) => {
  const p = parts.join('/');
  return /^[0-9a-f-]{36}\/chat-\d{12,14}-[a-z0-9]{5}\.jpg$/.test(p) ? p : null;
};

/** A closed photo (posts for friends, the Pro Lounge; storage "closed", 0095): "/closed-photo/<user id>/post-<stamp>.jpg". */
export const CLOSED = '/closed-photo/';
const CLOSED_PATH = /^[0-9a-f-]{36}\/(?:post|lounge)-\d{12,14}-[a-z0-9]{5}\.jpg$/;
export const ownClosedPhoto = (ref: string, uid: string) => ref.startsWith(`${CLOSED}${uid}/`) && CLOSED_PATH.test(ref.slice(CLOSED.length));
/** The storage path of a closed photo address, or null when it is not one. */
export const closedPhotoPath = (parts: string[]) => { const p = parts.join('/'); return CLOSED_PATH.test(p) ? p : null; };
const CHAT_FILE = /^\/chat-photo\/[0-9a-f-]{36}\/chat-\d{12,14}-[a-z0-9]{5}\.jpg$/;
/** The address of one picture of a record (a face, a logo, a work photo, a photo in a chat), or null when it is not a file of this site.
 *  An address of another site, written past the forms, is not shown: that site would learn who looks, and could change the picture after it
 *  was read or checked. Nor is one that climbs out of the folder of photos (".." , also written as %2e): it would open another page of this
 *  site. The database refuses such addresses in new records (0109); this keeps older ones off the pages. A plain picture of the site itself
 *  (the faces of the example profiles) and a photo picked a moment ago in this very browser (blob:) are ours. */
export const ourFile = (u: string | null | undefined): string | null =>
  typeof u !== 'string' || /\.\.|%2e|\\/i.test(u) ? null
    : u.startsWith(CLOSED) ? (CLOSED_PATH.test(u.slice(CLOSED.length)) ? u : null)
    : u.startsWith('/chat-photo/') ? (CHAT_FILE.test(u) ? u : null)
    : (SUPABASE_URL && u.startsWith(`${SUPABASE_URL}/storage/v1/object/public/photos/`)) || u.startsWith('blob:') || /^\/[a-z0-9][a-z0-9/_-]*\.(?:jpe?g|png|webp|svg)$/i.test(u) ? u : null;
/** The photos of a record other people see: only files of our own (ourFile). */
export const ourPhotos = (urls: (string | null)[] | null | undefined): string[] => (urls ?? []).flatMap((u) => ourFile(u) ?? []);
/** The same photos, in whatever order. */
export const samePhotos = (a: string[] | null | undefined, b: string[]): boolean => (a ?? []).length === b.length && (a ?? []).every((u) => b.includes(u));
/** Photo records (a work photo, a photo of a job): only those whose file is ours. */
export const ourShots = <X extends { url: string }>(rows: X[] | null | undefined): X[] => (rows ?? []).filter((r) => ourFile(r.url) !== null);
