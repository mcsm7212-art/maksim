import { SUPABASE_URL } from './supabase/config';
/** Only accept photo URLs from this user's own folder in our storage. */
export const ownPhotoUrl = (url: string, uid: string) =>
  url.startsWith(`${SUPABASE_URL}/storage/v1/object/public/photos/${uid}/`) && !url.includes('..');
/** A private chat photo this user uploaded (lib/upload.ts uploadChatPhotos): "/chat-photo/<user id>/chat-<stamp>.jpg". */
export const ownChatPhoto = (ref: string, uid: string) => ref.startsWith(`/chat-photo/${uid}/`) && /^\/chat-photo\/[0-9a-f-]{36}\/chat-\d{12,14}-[a-z0-9]{5}\.jpg$/.test(ref);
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
/** The photos of a record other people see: only files of our own storage. An address of another site, written past the
 *  forms, is not shown: that site would learn who looks, and could change the picture after the post was read. Nor is an
 *  address that climbs out of the folder of photos ("..", also written as %2e): it would open another page of this site. */
export const ourPhotos = (urls: (string | null)[] | null | undefined): string[] =>
  (urls ?? []).filter((u): u is string => typeof u === 'string' && (u.startsWith(CLOSED) ? CLOSED_PATH.test(u.slice(CLOSED.length))
    : u.startsWith(`${SUPABASE_URL}/storage/v1/object/public/photos/`) && !/\.\.|%2e|\\/i.test(u)));
