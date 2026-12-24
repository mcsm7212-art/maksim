'use client';
import { supabaseBrowser } from './supabase/client';
import { isLive } from './supabase/config';
import { FULL_PX, MEDIUM_PX, THUMB_PX, fitSize, needsMedium } from './photo-info';

// A saved photo file never changes (each upload gets its own name), so browsers may keep it for a year.
const KEEP = '31536000';
type Sb = ReturnType<typeof supabaseBrowser>;
/** The photo as it shows on screen (turned the way the camera's note says); older browsers: as they read it. */
const bitmap = (src: Blob) => createImageBitmap(src, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(src));
/** Saves one JPEG into the photos bucket; true when it is there (also when an earlier try already saved it). */
async function put(sb: Sb, path: string, blob: Blob) {
  const r = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: KEEP }).catch((e: unknown) => ({ error: e as Error }));
  return !r.error || /exist|duplicate/i.test(String(r.error.message ?? ''));
}

/** Shrinks a photo to at most `max` px on the long side and re-encodes it as JPEG (phone photos are 3–8 MB). */
export async function shrink(file: File | ImageBitmap, max = 1600, quality = 0.85): Promise<Blob> {
  const img = file instanceof ImageBitmap ? file : await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('Could not read photo'))), 'image/jpeg', quality));
}

/** Uploads photos straight to Supabase Storage (bucket "photos", folder = user id). Returns public URLs. */
export async function uploadPhotos(files: File[], prefix: string): Promise<string[]> {
  if (!isLive() || !files.length) return [];
  const sb = supabaseBrowser();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Please sign in again.');
  const urls: string[] = [];
  // Work and job photos are kept bigger (2400 px) so clients can zoom in on the details, with a screen-size copy
  // (".m.jpg", 1280 px) that phones show first and a small copy (".t.jpg", 720 px) for grids and the strip.
  const hd = prefix === 'work' || prefix === 'job';
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let path = `${user.id}/${prefix}-${stamp}.jpg`; let body: Blob;
    if (hd) {
      const img = await bitmap(f);
      const { w, h } = fitSize(img.width, img.height, FULL_PX);
      // The copies go first: the "-hdm-" name (it promises them, and carries the photo's size) is used only if they were saved.
      const base = `${user.id}/${prefix}-hdm-${stamp}-${w}x${h}`;
      const copies = await put(sb, `${base}.t.jpg`, await shrink(img, THUMB_PX, 0.8))
        && (!needsMedium(w, h) || await put(sb, `${base}.m.jpg`, await shrink(img, MEDIUM_PX, 0.82)));
      if (copies) path = `${base}.jpg`;
      body = await shrink(img, FULL_PX, 0.86);
    } else body = await shrink(f);
    const { error } = await sb.storage.from('photos').upload(path, body, { contentType: 'image/jpeg', ...(hd ? { cacheControl: KEEP } : {}) });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    urls.push(sb.storage.from('photos').getPublicUrl(path).data.publicUrl);
  }
  return urls;
}

/** Photos of a private storage open only through the site's own address "/chat-photo/<user id>/chat-<stamp>.jpg" or
 *  "/closed-photo/<user id>/post-<stamp>.jpg", which reads the file with the viewer's session. Returns those addresses. */
async function uploadPrivate(bucket: 'chat' | 'closed', prefix: string, files: File[]): Promise<string[]> {
  if (!isLive() || !files.length) return [];
  const sb = supabaseBrowser();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Please sign in again.');
  const refs: string[] = [];
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const path = `${user.id}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7).padEnd(5, '0')}.jpg`;
    const { error } = await sb.storage.from(bucket).upload(path, await shrink(f), { contentType: 'image/jpeg', cacheControl: KEEP });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    refs.push(`/${bucket}-photo/${path}`);
  }
  return refs;
}
/** Chat photos (0079): only the people of the chat can open them. */
export const uploadChatPhotos = (files: File[]) => uploadPrivate('chat', 'chat', files);
/** Photos of posts for friends and of the Pro Lounge (0095): only who may read that post can open them. */
export const uploadClosedPhotos = (files: File[], prefix: string) => uploadPrivate('closed', prefix, files);

/** A work photo saved before the copies existed gets them once, in the pro's own browser: the small and the
 *  screen-size copy, and the photo itself copied byte for byte under the new "-hdm-" name (same upload stamp).
 *  The old file stays where it is. Returns the new address, or null when it can't be done now (tried next time). */
export async function addCopies(url: string): Promise<string | null> {
  const sb = supabaseBrowser();
  const { data: { user } } = await sb.auth.getUser(); if (!user) return null;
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
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Please sign in again.');
  const path = `${user.id}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: blob.type || `image/${ext}` });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
}
