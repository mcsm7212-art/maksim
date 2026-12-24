/* eslint-disable @next/next/no-img-element */
'use client';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isLive } from '@/lib/supabase/config';
import { uploadClosedPhotos, uploadPhotos } from '@/lib/upload';
import { sendForm } from '@/lib/keep-form';
import { useT } from './I18n';
import { UndoBar } from './Undo';

/** Picks photos, uploads them right away, and puts their URLs into hidden inputs named `name`. */
export default function PhotoPicker({ name, max = 1, prefix, label, onChange, required, draftKey, lazy, saved, disabled, closed }: {
  name: string; max?: number; prefix: string; label: string; onChange?: (previews: string[]) => void; required?: boolean; draftKey?: string; lazy?: boolean;
  /** No new photos meanwhile (the form is being sent). */
  disabled?: boolean;
  /** Not for everybody (posts for friends, the Lounge): the files go to the closed storage. */
  closed?: boolean;
  /** Addresses the page already has saved (a form that stays on the page): those leave the picker, so they are not sent twice. */
  saved?: string[];
}) {
  // up: uploading now (the tile shows at once and holds its place). failed: the upload did not go through; the photo
  // waits here (marked) and goes up again when the form is sent.
  const [items, setItems] = useState<{ url: string; preview: string; file?: File; failed?: boolean; up?: boolean }[]>([]);
  const root = useRef<HTMLDivElement>(null); const itemsRef = useRef(items); itemsRef.current = items;
  const upload = (files: File[]) => (closed ? uploadClosedPhotos(files, prefix) : uploadPhotos(files, prefix));
  const [busy, setBusy] = useState(false); const t = useT(); const tRef = useRef(t); tRef.current = t;
  const [err, setErr] = useState<string | null>(null);
  // the ref holds the newest list at once (an upload that ends before the next render must not bring back a saved photo)
  const set = (next: typeof items) => { itemsRef.current = next; setItems(next); onChange?.(next.map((i) => i.preview)); };
  // A tap on a photo removes it; "Undo" puts it back in its place for 8 seconds (a photo still uploading has no undo:
  // its upload may end while it is out of the list).
  const [undo, setUndo] = useState<{ it: (typeof items)[number]; at: number } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const remove = (it: (typeof items)[number]) => {
    const at = itemsRef.current.indexOf(it);
    set(itemsRef.current.filter((x) => x !== it));
    clearTimeout(undoTimer.current);
    if (it.up) { setUndo(null); return; }
    setUndo({ it, at }); undoTimer.current = setTimeout(() => setUndo(null), 8000);
  };
  const putBack = () => {
    const u = undo; if (!u || itemsRef.current.length >= max) return;
    setUndo(null); clearTimeout(undoTimer.current);
    const next = [...itemsRef.current]; next.splice(Math.min(u.at, next.length), 0, u.it); set(next);
  };
  // Uploaded photos stay in the draft: they come back after a reload or a language switch (until the form is saved).
  const loaded = useRef(false);
  useEffect(() => {
    if (!draftKey) return;
    try { const urls = JSON.parse(localStorage.getItem(draftKey) ?? '[]') as string[]; if (Array.isArray(urls) && urls.length) set(urls.filter((u) => typeof u === 'string' && u.startsWith('http')).slice(0, max).map((u) => ({ url: u, preview: u }))); } catch { /* no draft */ }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftKey || !loaded.current) return;
    try { const urls = items.map((i) => i.url).filter(Boolean); if (urls.length) localStorage.setItem(draftKey, JSON.stringify(urls)); else localStorage.removeItem(draftKey); } catch { /* storage off */ }
  }, [items, draftKey]);

  const savedKey = (saved ?? []).join('\n');
  useEffect(() => {
    if (!savedKey) return; const done = new Set(savedKey.split('\n'));
    if (itemsRef.current.some((i) => i.url && done.has(i.url))) set(itemsRef.current.filter((i) => !(i.url && done.has(i.url))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  // The uploads on their way now, one per pick: a form that sends waits for all of them (a tap on Send during
  // "Uploading…" sent the form without the photo, and a second pick while the first was going was forgotten).
  const jobs = useRef(new Set<Promise<void>>());
  const fails = useRef(0); // uploads that failed so far (a plain form that waited for them does not send after one)
  async function pick(list: FileList | null) {
    if (!list?.length) return;
    // A one-photo picker takes a new photo once the last one is up (its input waits meanwhile): a photo that went up
    // while a newer pick replaced it, and the newer one then failed, could leave the form without either.
    if (max === 1 && jobs.current.size) return;
    // Only photos: a file the browser cannot tell is a picture (no type) or a document is left out, with a word why.
    const pics = [...list].filter((f) => f.type.startsWith('image/'));
    // the tiles already here hold their places, uploading or not (two quick picks cannot both take the last place)
    const files = pics.slice(0, max === 1 ? 1 : Math.max(0, max - itemsRef.current.length));
    setErr(pics.length < list.length ? t('This file is not a photo. Pick a JPG or PNG photo.')
      : files.length < pics.length ? t('Up to {max} photos: the extra ones were not added.', { max }) : null);
    if (!files.length) return;
    // A photo that did not upload waits in the picker only where the form uploads it again when sent (data-flush: the
    // forms that call nfFlush first); in a plain form, and in a one-photo picker, the message asks to pick it again.
    const retry = max > 1 && Boolean(root.current?.closest('form')?.hasAttribute('data-flush'));
    const uploading = isLive() && !lazy;
    const added: typeof items = files.map((f) => ({ url: '', preview: URL.createObjectURL(f), file: isLive() ? f : undefined, up: uploading }));
    const before = itemsRef.current; // a one-photo picker gets its photo back if the new one does not upload
    set(max === 1 ? added : [...before, ...added]);
    if (!uploading) return; // a guest's photos wait here until sign-in (nfFlush uploads them)
    setBusy(true);
    const job = (async () => {
      let urls: string[] = [];
      // all or nothing: a partial answer could put one photo's address under another tile
      try { urls = await upload(files); if (urls.length !== files.length || urls.some((u) => !u)) urls = []; } catch { urls = []; }
      const now = itemsRef.current; const mine = (i: (typeof items)[number]) => added.includes(i);
      // by the tile itself, into the list as it is now: a tile removed meanwhile stays removed, a newer pick stays
      if (urls.length) { set(now.map((i) => { const k = added.indexOf(i); return k >= 0 ? { ...i, url: urls[k], file: undefined, up: false } : i; })); return; }
      if (!now.some(mine)) return; // removed meanwhile: nothing to say, and the form may still send the others
      fails.current += 1;
      setErr(t(retry ? 'A photo did not upload. It goes up again when you send, or you can remove it.' : 'The photo did not upload. Check the connection and try again.'));
      set(retry ? now.map((i) => (mine(i) ? { ...i, failed: true, up: false } : i)) : max === 1 ? before : now.filter((i) => !mine(i)));
    })();
    jobs.current.add(job);
    try { await job; } finally { jobs.current.delete(job); setBusy(jobs.current.size > 0); }
  }
  // A plain form (no onSubmit of its own, so no nfFlush call): a tap on its button while a photo uploads waits for the
  // upload, then sends the form with the photo; if the upload fails, the message says so and nothing is sent.
  useEffect(() => {
    const form = root.current?.closest('form'); if (!form || form.hasAttribute('data-flush')) return;
    const onSubmit = (e: SubmitEvent) => {
      if (!jobs.current.size) return; // nothing on its way: the form goes as it is
      e.preventDefault();
      if (form.dataset.sending) return;
      form.dataset.sending = '1';
      const by = e.submitter as HTMLButtonElement | null; const before = fails.current;
      (async () => { while (jobs.current.size) await Promise.all([...jobs.current]); })().then(() => {
        flushSync(() => setItems(itemsRef.current)); // the photos' hidden fields are in the page before it sends
        if (fails.current !== before) return;
        if (by && typeof form.requestSubmit === 'function') form.requestSubmit(by); else sendForm(form);
      }).finally(() => { delete form.dataset.sending; });
    };
    form.addEventListener('submit', onSubmit);
    return () => form.removeEventListener('submit', onSubmit);
  }, []);
  // A form that clears itself after it was sent (ActionForm) clears its photos too: the next post does not take the
  // last one's photos along. Only the data-flush forms: they send through sendKeeping and are cleared only after a
  // save went through. A plain form is cleared by React after every send, a failed one too; there the saved photos
  // leave the picker through `saved`, and photos that were not saved stay for the next try.
  useEffect(() => {
    const form = root.current?.closest('form'); if (!form || !form.hasAttribute('data-flush')) return;
    const onReset = () => { set([]); setErr(null); };
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // form.nfFlush(): what a form calls before it sends. It waits for every upload on its way, then uploads photos that
  // wait in the browser: `lazy` (a guest who is not signed in yet) keeps them there until sign-in, photos added after
  // sign-in on the same page wait there too, and so does a photo whose upload failed. If they cannot go up, it fails
  // (the form says so and does not send without them). When it ends, the photos' hidden fields are in the page.
  useEffect(() => {
    const form = root.current?.closest('form') as (HTMLFormElement & { nfFlush?: () => Promise<void> }) | null; if (!form) return;
    form.nfFlush = async () => {
      // Until nothing waits: a photo picked or removed while this runs counts (the list is read again each round).
      for (;;) {
        while (jobs.current.size) await Promise.all([...jobs.current]);
        const wait = itemsRef.current.filter((i) => i.file && !i.url);
        if (!wait.length) break;
        let urls: string[] = [];
        try { urls = await upload(wait.map((i) => i.file!)); } catch { /* said below */ }
        if (urls.length < wait.length || urls.some((u) => !u)) {
          setErr(tRef.current(max > 1 ? 'A photo did not upload. It goes up again when you send, or you can remove it.' : 'The photo did not upload. Check the connection and try again.'));
          throw new Error('photo upload failed');
        }
        // into the list as it is now, not as it was before the upload: a photo removed meanwhile stays removed
        set(itemsRef.current.map((i) => { const k = wait.indexOf(i); return k >= 0 ? { ...i, url: urls[k], file: undefined, failed: false, up: false } : i; }));
      }
      setErr(null);
      // a state change alone reaches the page a moment later: the form reads its fields right after this
      flushSync(() => setItems(itemsRef.current));
    };
    return () => { delete form.nfFlush; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix]);
  return (
    <div className="list" style={{ gap: 8 }} ref={root}>
      <label className="drop">
        <input type="file" accept="image/*" multiple={max > 1} disabled={(max === 1 && busy) || disabled} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} required={required && !items.some((i) => i.url || i.file)} />
        <span><b>{busy ? t('Uploading…') : label}</b><br /><span className="mu xs">{max > 1 ? t('{n} of up to {max} photos', { n: items.length, max }) : items.length ? t('Tap to replace') : t('JPG or PNG from your phone')}</span></span>
      </label>
      {max > 1 && items.length > 0 && (
        <div className="works" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(84px,1fr))' }}>
          {items.map((it) => (
            <button type="button" key={it.preview} disabled={disabled} className={`work${it.failed ? ' failed' : ''}`} onClick={() => remove(it)} title={t('Remove')}>
              <img src={it.preview} alt="" style={{ aspectRatio: '1', objectFit: 'cover' }} /><span className="xs mu">{it.up ? t('Uploading…') : it.failed ? t('Not uploaded yet · Remove') : t('Remove')}</span>
            </button>
          ))}
        </div>
      )}
      {undo && <UndoBar text={t('Photo removed.')} onUndo={putBack} full={items.length >= max} />}
      {/* said aloud by screen readers when an upload starts and ends */}
      <span className="sr-only" role="status">{busy ? t('Uploading…') : ''}</span>
      {items.filter((i) => i.url).map((i) => <input key={i.url} type="hidden" name={name} value={i.url} />)}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
