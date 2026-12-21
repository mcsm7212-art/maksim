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
