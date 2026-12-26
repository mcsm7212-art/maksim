'use client';
import { supabaseBrowser } from './supabase/client';
import { isLive } from './supabase/config';
import { FULL_PX, MEDIUM_PX, THUMB_PX, fitSize, needsMedium } from './photo-info';
import { pageUid } from './drafts';
import { OTHER_NOW, SIGNED_OUT } from './signed-out';

// A saved photo file never changes (each upload gets its own name), so browsers may keep it for a year.
const KEEP = '31536000';
type Sb = ReturnType<typeof supabaseBrowser>;
/** The photo as it shows on screen (turned the way the camera's note says); older browsers: as they read it. */
const bitmap = (src: Blob) => createImageBitmap(src, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(src));

/** What became of one file: its address, or why it did not go up. read: this browser cannot open it as a picture (a damaged
 *  file, a HEIC photo on a computer); send: the connection or the storage; out: nobody is signed in by now; other: somebody else
 *  is, in another tab, and a photo of this page never goes into their folder. */
export type Up = { url: string; why?: undefined } | { url?: undefined; why: 'read' | 'send' | 'out' | 'other' };
/** The same in words, for a form with one photo (keys of the dictionary: never the browser's own English error). */
const SAY = { read: 'Could not read this photo. Try another one.', send: 'The photo did not upload. Check the connection and try again.', out: SIGNED_OUT, other: OTHER_NOW };
/** Is the page of this tab the page of another account than the one signed in now? */
const notMine = (uid: string) => Boolean(pageUid()) && pageUid() !== uid;
class Unread extends Error {}
const open = (f: Blob) => bitmap(f).catch(() => { throw new Unread(); });
/** Whether this browser can open the file as a picture: asked at once where the upload itself waits for the sign-in. */
export const canRead = (f: File): Promise<boolean> => (f.type.startsWith('image/') ? open(f).then((b) => { b.close(); return true; }, () => false) : Promise.resolve(false));

/** In a dead spot the browser waits for many minutes, and the form with it: after this long an upload counts as failed. */
class Silent extends Error {}
const within = <T,>(p: Promise<T>, ms = 180_000) => new Promise<T>((ok, bad) => { const id = setTimeout(() => bad(new Silent()), ms); p.then(ok, bad).finally(() => clearTimeout(id)); });
/** Who is signed in, asked before anything goes up; null: no answer in half a minute. */
const whoIs = (sb: Sb) => within(sb.auth.getUser(), 30_000).catch(() => null);

/** Uploads file by file, in their order: one that cannot be read or sent does not hold the others back. */
async function each(files: File[], one: (sb: Sb, uid: string, f: File) => Promise<string>): Promise<Up[]> {
  if (!isLive() || !files.length) return [];
  const sb = supabaseBrowser();
  const r = await whoIs(sb); if (!r) return files.map(() => ({ why: 'send' as const }));
  const { data: { user }, error: e0 } = r;
  if (!user) { const why = e0?.name === 'AuthRetryableFetchError' ? 'send' as const : 'out' as const; return files.map(() => ({ why })); } // no line is not "signed out"
  if (notMine(user.id)) return files.map(() => ({ why: 'other' as const }));
  const out: Up[] = []; let silent = false; // one got no answer at all: the others of this round do not wait as long, each in its turn
  for (const f of files) {
    if (silent) { out.push({ why: 'send' }); continue; }
    try { if (!f.type.startsWith('image/')) throw new Unread(); out.push({ url: await within(one(sb, user.id, f)) }); } catch (e) { silent = e instanceof Silent; out.push({ why: e instanceof Unread ? 'read' : 'send' }); }
  }
  return out;
}
/** Saves one JPEG into the photos bucket; true when it is there (also when an earlier try already saved it). */
async function put(sb: Sb, path: string, blob: Blob) {
  const r = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: KEEP }).catch((e: unknown) => ({ error: e as Error }));
  return !r.error || /exist|duplicate/i.test(String(r.error.message ?? ''));
}

/** Shrinks a photo to at most `max` px on the long side and re-encodes it as JPEG (phone photos are 3–8 MB). */
export async function shrink(file: File | ImageBitmap, max = 1600, quality = 0.85): Promise<Blob> {
  const img = file instanceof ImageBitmap ? file : await open(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Unread())), 'image/jpeg', quality));
}

/** Uploads photos straight to Supabase Storage (bucket "photos", folder = user id): for each file its public URL, or why not. */
export function uploadEach(files: File[], prefix: string): Promise<Up[]> {
  // Work and job photos are kept bigger (2400 px) so clients can zoom in on the details, with a screen-size copy
  // (".m.jpg", 1280 px) that phones show first and a small copy (".t.jpg", 720 px) for grids and the strip.
  const hd = prefix === 'work' || prefix === 'job';
  return each(files, async (sb, uid, f) => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let path = `${uid}/${prefix}-${stamp}.jpg`; let body: Blob;
    if (hd) {
      const img = await open(f);
      const { w, h } = fitSize(img.width, img.height, FULL_PX);
      // The copies go first: the "-hdm-" name (it promises them, and carries the photo's size) is used only if they were saved.
      const base = `${uid}/${prefix}-hdm-${stamp}-${w}x${h}`;
      const copies = await put(sb, `${base}.t.jpg`, await shrink(img, THUMB_PX, 0.8))
        && (!needsMedium(w, h) || await put(sb, `${base}.m.jpg`, await shrink(img, MEDIUM_PX, 0.82)));
      if (copies) path = `${base}.jpg`;
      body = await shrink(img, FULL_PX, 0.86);
    } else body = await shrink(f);
    const { error } = await sb.storage.from('photos').upload(path, body, { contentType: 'image/jpeg', ...(hd ? { cacheControl: KEEP } : {}) });
    if (error) throw error;
    return sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
  });
}
/** All of them or none: the public URLs, or an error in the words of the dictionary (one photo of a form: a logo). */
export async function uploadPhotos(files: File[], prefix: string): Promise<string[]> {
  const got = await uploadEach(files, prefix); const bad = got.find((x) => x.why);
  if (bad?.why) throw new Error(SAY[bad.why]);
  return got.map((x) => x.url!);
}

/** Photos of a private storage open only through the site's own address "/chat-photo/<user id>/chat-<stamp>.jpg" or
 *  "/closed-photo/<user id>/post-<stamp>.jpg", which reads the file with the viewer's session. Gives those addresses. */
const uploadPrivate = (bucket: 'chat' | 'closed', prefix: string, files: File[]): Promise<Up[]> => each(files, async (sb, uid, f) => {
  const path = `${uid}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7).padEnd(5, '0')}.jpg`;
  const { error } = await sb.storage.from(bucket).upload(path, await shrink(f), { contentType: 'image/jpeg', cacheControl: KEEP });
  if (error) throw error;
  return `/${bucket}-photo/${path}`;
});
/** Chat photos (0079): only the people of the chat can open them. */
export const uploadChatPhotos = (files: File[]) => uploadPrivate('chat', 'chat', files);
/** Photos of posts for friends and of the Pro Lounge (0095): only who may read that post can open them. */
export const uploadClosedPhotos = (files: File[], prefix: string) => uploadPrivate('closed', prefix, files);

/** A work photo saved before the copies existed gets them once, in the pro's own browser: the small and the
 *  screen-size copy, and the photo itself copied byte for byte under the new "-hdm-" name (same upload stamp).
 *  The old file stays where it is. Returns the new address, or null when it can't be done now (tried next time). */
export async function addCopies(url: string): Promise<string | null> {
  const sb = supabaseBrowser();
  const { data: { user } } = await sb.auth.getUser(); if (!user || notMine(user.id)) return null;
  const own = sb.storage.from('photos').getPublicUrl(`${user.id}/x`).data.publicUrl.slice(0, -1);
  if (!url.startsWith(own)) return null; // only photos in the pro's own folder
  const m = url.slice(own.length).match(/^([a-z]+)(?:-hd)?-(\d{12,14}-[a-z0-9]+)\.jpg$/); if (!m) return null;
  const res = await fetch(url); if (!res.ok) return null;
  const blob = await res.blob(); const img = await bitmap(blob);
  const base = `${user.id}/${m[1]}-hdm-${m[2]}-${img.width}x${img.height}`;
  const ok = await put(sb, `${base}.t.jpg`, await shrink(img, THUMB_PX, 0.8))
    && (!needsMedium(img.width, img.height) || await put(sb, `${base}.m.jpg`, await shrink(img, MEDIUM_PX, 0.82)))
    && await put(sb, `${base}.jpg`, blob);
  return ok ? sb.storage.from('photos').getPublicUrl(`${base}.jpg`).data.publicUrl : null;
}

/** Uploads one ready-made image (e.g. a transparent WebP cutout) without re-encoding. Returns its public URL. */
export async function uploadBlob(blob: Blob, prefix: string, ext = 'webp'): Promise<string> {
  const sb = supabaseBrowser();
  const r = await whoIs(sb); if (!r) throw new Error(SAY.send);
  const user = r.data.user;
  if (!user) throw new Error(SIGNED_OUT); if (notMine(user.id)) throw new Error(OTHER_NOW);
  const path = `${user.id}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const { error } = await within(sb.storage.from('photos').upload(path, blob, { contentType: blob.type || `image/${ext}` })).catch(() => ({ error: true }));
  if (error) throw new Error(SAY.send);
  return sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
}
