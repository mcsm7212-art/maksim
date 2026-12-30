/* eslint-disable @next/next/no-img-element */
'use client';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isLive } from '@/lib/supabase/config';
import { canRead, shrink, uploadClosedPhotos, uploadEach, type Up } from '@/lib/upload';
import { MEDIUM_PX } from '@/lib/photo-info';
import { dropForeign, formPics, onCameIn, unsent, writer } from '@/lib/drafts';
import { OTHER_NOW, SIGNED_OUT } from '@/lib/signed-out';
import { sendForm } from '@/lib/keep-form';
import { useT } from './I18n';
import { UndoBar } from './Undo';

/** A photo as text for the tab's storage, and back. */
const asText = (b: Blob) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(b); });
const asFile = (x: string) => new File([Uint8Array.from(atob(x.slice(x.indexOf(',') + 1)), (c) => c.charCodeAt(0))], 'photo.jpg', { type: 'image/jpeg' });

/** Picks photos, uploads them right away, and puts their URLs into hidden inputs named `name`. */
export default function PhotoPicker({ name, max = 1, prefix, label, onChange, required, draftKey, tabKey: ownKey, draft, restore, given, lazy, saved, disabled, closed, renderExtra }: {
  name: string; max?: number; prefix: string; label: string; onChange?: (previews: string[], urls: string[]) => void; required?: boolean; draftKey?: string; lazy?: boolean;
  /** Optional local editor. Accepted copies go through the same validation, limits and upload queue. */
  renderExtra?: (add: (file: File) => void) => React.ReactNode;
  /** The photos of a form that is not sent yet stay in this tab under this key (sessionStorage) and come back after a reload: the
   *  addresses of those that went up, and a small copy of each one that waits here: for the sign-in (`lazy`: a guest goes to the mail
   *  program for the code, and the phone loads the page again), or because it did not go up. Those that cannot come back are said here, and the picker is marked
   *  `data-lost`, so the form does not go without them by itself. The form takes the key away once it was sent. */
  tabKey?: string;
  /** The same for a form that keeps its words by components/KeepForm: the name it keeps them under. */
  draft?: string;
  /** Addresses of photos that went up earlier and come back with the form's own draft (a form that keeps everything in one place). */
  restore?: string[];
  /** Addresses of photos that stand in the picker from the start (`tabKey`: until this tab has a list of its own for the form). */
  given?: string[];
  /** No new photos meanwhile (the form is being sent). */
  disabled?: boolean;
  /** Not for everybody (posts for friends, the Lounge): the files go to the closed storage. */
  closed?: boolean;
  /** Addresses the page already has saved (a form that stays on the page): those leave the picker, so they are not sent twice. */
  saved?: string[];
}) {
  // up: uploading now (the tile shows at once and holds its place). failed: the upload did not go through; the photo
  // waits here (marked) and goes up again when the form is sent.
  const tabKey = ownKey ?? (draft ? formPics(draft) : undefined);
  const [items, setItems] = useState<{ url: string; preview: string; file?: File; failed?: boolean; up?: boolean }[]>([]);
  const root = useRef<HTMLDivElement>(null); const itemsRef = useRef(items); itemsRef.current = items;
  const upload = (files: File[]): Promise<Up[]> => (closed ? uploadClosedPhotos(files, prefix) : uploadEach(files, prefix)).catch(() => files.map(() => ({ why: 'send' as const })));
  const [busy, setBusy] = useState(false); const t = useT(); const tRef = useRef(t); tRef.current = t;
  const [err, setErr] = useState<string | null>(null);
  // the ref holds the newest list at once (an upload that ends before the next render must not bring back a saved photo)
  const set = (next: typeof items) => { itemsRef.current = next; setItems(next); keepTab(); onChange?.(next.map((i) => i.preview), next.map((i) => i.url).filter(Boolean)); };
  // `tabKey`: the copies of the photos that wait here, and `gone`: photos of before a reload that did not come back.
  const copies = useRef(new Map<File, string>()); const [gone, setGone] = useState(false); const goneRef = useRef(false); const tabOn = useRef(false);
  const tellGone = (x: boolean) => { goneRef.current = x; setGone(x); };
  const came = useRef(new Set<string>()), owner = useRef(''); // the previews of the photos that did come back; whose page it is
  const keepTab = () => {
    if (!tabKey || !tabOn.current) return;
    const all = itemsRef.current, wait = all.filter((i) => !i.url), pics = wait.flatMap((i) => (i.file && copies.current.get(i.file)) || []);
    // A tab holds a few megabytes, and the words of the form need their room too: copies that do not fit are left out, and then
    // `lost` says that not all of them come back. Until a photo is up or copied, it is one of those.
    let n = pics.length; while (n && pics.slice(0, n).join('').length > 2_200_000) n--;
    for (; n >= 0; n--) try {
      if (all.length || goneRef.current || given?.length) sessionStorage.setItem(tabKey, JSON.stringify({ _uid: owner.current, urls: all.flatMap((i) => i.url || []), pics: pics.slice(0, n), lost: goneRef.current || n < wait.length })); else sessionStorage.removeItem(tabKey);
      return;
    } catch { /* no room, or storage off */ }
  };
  const keepCopy = async (f: File) => { if (tabKey) try { copies.current.set(f, await asText(await shrink(f, MEDIUM_PX, 0.75))); keepTab(); } catch { /* one of the lost ones, if the page is loaded again */ } };
  useEffect(() => {
    if (!tabKey) return; tabOn.current = true; owner.current = writer(); dropForeign(tabKey); // (not one's own: forgotten)
    try {
      const d = JSON.parse(sessionStorage.getItem(tabKey) ?? 'null') as { urls?: string[]; pics?: string[]; lost?: boolean } | null;
      const waiting = (d?.pics ?? []).map((x) => { const file = asFile(x); copies.current.set(file, x); return { url: '', preview: URL.createObjectURL(file), file }; });
      const back = [...(d?.urls ?? []).map((u) => ({ url: u, preview: u })), ...waiting].slice(0, max);
      came.current = new Set(back.map((i) => i.preview));
      if (back.length || d?.lost) for (let x = root.current?.closest('details'); x; x = x.parentElement?.closest('details') ?? null) x.open = true; // (its fold is open: they are there to see)
      if (d?.lost) tellGone(true); if (back.length) set(back); else if (!d && given?.length) set(given.slice(0, max).map((u) => ({ url: u, preview: u })));
    } catch { /* none */ }
    return () => { tabOn.current = false; }; // an upload that ends after the page was left writes nothing any more
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // (a guest who confirmed a code on this page: the photos are theirs from now on)
  useEffect(() => onCameIn((uid) => { owner.current = uid; keepTab(); }), []); // eslint-disable-line react-hooks/exhaustive-deps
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
    try { const urls = JSON.parse(unsent.getItem(draftKey) ?? '[]') as string[]; if (Array.isArray(urls) && urls.length) set(urls.filter((u) => typeof u === 'string' && u.startsWith('http')).slice(0, max).map((u) => ({ url: u, preview: u }))); } catch { /* no draft */ }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftKey || !loaded.current) return;
    try { const urls = items.map((i) => i.url).filter(Boolean); if (urls.length) unsent.setItem(draftKey, JSON.stringify(urls)); else unsent.removeItem(draftKey); } catch { /* storage off */ }
  }, [items, draftKey]);
  useEffect(() => {
    if (restore?.length && !itemsRef.current.length) set(restore.slice(0, max).map((u) => ({ url: u, preview: u })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restore]);

  const savedKey = (saved ?? []).join('\n');
  useEffect(() => {
    if (!savedKey) return; const done = new Set(savedKey.split('\n'));
    if (itemsRef.current.some((i) => i.url && done.has(i.url))) set(itemsRef.current.filter((i) => !(i.url && done.has(i.url))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  // The uploads on their way now, one per pick: a form that sends waits for all of them (a tap on Send during
  // "Uploading…" sent the form without the photo, and a second pick while the first was going was forgotten).
  const jobs = useRef(new Set<Promise<void>>());
  const fails = useRef(0); // rounds of uploads so far that lost a photo or left one waiting (a form that waited for one does not send after it)
  async function pick(list: FileList | File[] | null) {
    if (!list?.length) return;
    // A one-photo picker takes a new photo once the last one is up (its input waits meanwhile): a photo that went up
    // while a newer pick replaced it, and the newer one then failed, could leave the form without either.
    if (max === 1 && jobs.current.size) return;
    // Only photos: a document, or a file the browser cannot open as a picture, is left out, named with a word why.
    const names = (fs: File[]) => (fs.length ? tRef.current('We cannot open {names} as a photo here. Pick a JPG or PNG photo.', { names: fs.map((f) => f.name).join(', ') }) : '');
    const pics = [...list].filter((f) => f.type.startsWith('image/')), others = [...list].filter((f) => !f.type.startsWith('image/')); // (read now: the list is empty once the field is cleared for the next pick)
    // the tiles already here hold their places, uploading or not (two quick picks cannot both take the last place)
    const files = pics.slice(0, max === 1 ? 1 : Math.max(0, max - itemsRef.current.length));
    const extra = files.length < pics.length ? t('Up to {max} photos: the extra ones were not added.', { max }) : '';
    const tell = (bad: File[] = [], ...more: string[]) => setErr([names([...others, ...bad]), extra, ...more].filter(Boolean).join(' ') || null);
    tell();
    if (!files.length) return;
    if (goneRef.current) tellGone(false); // added again
    // A photo that did not upload waits in the picker only where the form uploads it again when sent (data-flush: the
    // forms that call nfFlush first); in a plain form, and in a one-photo picker, the message asks to pick it again.
    const retry = max > 1 && Boolean(root.current?.closest('form')?.hasAttribute('data-flush'));
    const uploading = isLive() && !lazy;
    const added: typeof items = files.map((f) => ({ url: '', preview: URL.createObjectURL(f), file: isLive() ? f : undefined, up: uploading }));
    const before = itemsRef.current; // a one-photo picker gets its photo back if the new one does not upload
    set(max === 1 ? added : [...before, ...added]);
    if (uploading) setBusy(true);
    const job = (async () => {
      // Each file by itself: one that cannot be opened or sent does not hold the others back. A guest's photos wait here until
      // the sign-in (nfFlush uploads them), but a file that is no picture for this browser is said at once.
      const got: (Up | null)[] = [];
      if (uploading) got.push(...await upload(files)); else for (const f of files) { const ok = await canRead(f); if (ok) await keepCopy(f); got.push(ok ? null : { why: 'read' }); }
      const now = itemsRef.current; const of = (i: (typeof items)[number]) => { const k = added.indexOf(i); return k >= 0 ? got[k] : null; };
      const lost = now.map(of).filter((x) => x?.why); // a tile removed meanwhile has nothing to say
      // by the tile itself, into the list as it is now: a tile removed meanwhile stays removed, a newer pick stays
      const next = now.flatMap((i) => { const x = of(i); return !x ? [i] : x.url ? [{ ...i, url: x.url, file: undefined, up: false }] : x.why !== 'read' && retry ? [{ ...i, failed: true, up: false }] : []; });
      if (!lost.length) { if (uploading) set(next); return; }
      fails.current += 1;
      tell(files.filter((_, k) => got[k]?.why === 'read' && now.includes(added[k])), lost.some((x) => x!.why === 'out') ? tRef.current(SIGNED_OUT) : lost.some((x) => x!.why === 'other') ? tRef.current(OTHER_NOW) : '',
        lost.some((x) => x!.why === 'send') ? tRef.current(retry ? 'A photo did not upload. It goes up again when you send, or you can remove it.' : 'The photo did not upload. Check the connection and try again.') : '');
      set(max === 1 && !next.length ? before : next);
      // They wait for the next press: a small copy of each stays in this tab, so that a reload on a bad line does not lose them.
      for (const i of next) if (i.failed && i.file && !copies.current.has(i.file)) void keepCopy(i.file);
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
    // (`detail: 'came'`: only the photos that came back with the page, they have gone with a request already)
    const onReset = (e: Event) => { const only = (e as CustomEvent).detail === 'came'; tellGone(false); set(only ? itemsRef.current.filter((i) => !came.current.has(i.preview)) : []); setErr(null); };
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
      const had = fails.current;
      // Until nothing waits: a photo picked or removed while this runs counts (the list is read again each round).
      for (;;) {
        while (jobs.current.size) await Promise.all([...jobs.current]);
        // One that was on its way at the press did not go up, or could not be taken: this press ends here and the message stands. (Not
        // tried again at once: without a connection the form would stay locked twice as long. The next press tries it again.)
        if (fails.current !== had) throw new Error('photo left out');
        const wait = itemsRef.current.filter((i) => i.file && !i.url);
        if (!wait.length) break;
        const got = await upload(wait.map((i) => i.file!));
        // into the list as it is now, not as it was before the upload: a photo removed meanwhile stays removed
        set(itemsRef.current.map((i) => { const x = got[wait.indexOf(i)]; return !x ? i : x.url ? { ...i, url: x.url, file: undefined, failed: false, up: false } : { ...i, failed: true, up: false }; }));
        const bad = got.find((x) => x.why);
        if (bad || got.length < wait.length) {
          setErr(tRef.current(bad?.why === 'out' ? SIGNED_OUT : bad?.why === 'other' ? OTHER_NOW : max > 1 ? 'A photo did not upload. It goes up again when you send, or you can remove it.' : 'The photo did not upload. Check the connection and try again.'));
          throw new Error('photo upload failed');
        }
      }
      setErr(null);
      // a state change alone reaches the page a moment later: the form reads its fields right after this
      flushSync(() => setItems(itemsRef.current));
    };
    return () => { delete form.nfFlush; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix]);
  return (
    <div className="list" style={{ gap: 8 }} ref={root} data-lost={gone ? '' : undefined}>
      <label className="drop">
        <input type="file" accept="image/*" multiple={max > 1} disabled={(max === 1 && busy) || disabled} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} required={required && !items.some((i) => i.url || i.file)} />
        <span><b>{busy ? t('Uploading…') : label}</b><br /><span className="mu xs">{max > 1 ? t('{n} of up to {max} photos', { n: items.length, max }) : items.length ? t('Tap to replace') : t('JPG or PNG from your phone')}</span></span>
      </label>
      {!disabled && items.length < max && renderExtra?.((file) => { void pick([file]); })}
      {items.length > 0 && (
        <div className="works" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(84px,1fr))' }}>
          {items.map((it, n) => (
            <button type="button" key={it.preview} disabled={disabled} className={`work${it.failed ? ' failed' : ''}`} onClick={() => remove(it)} title={t('Remove')}>
              <img src={it.preview} alt={t('Photo {n}', { n: n + 1 })} style={{ aspectRatio: '1', objectFit: 'cover' }} /><span className="xs mu" style={it.failed ? { whiteSpace: 'normal' } : undefined}>{it.up ? t('Uploading…') : it.failed ? t('Not uploaded yet · Remove') : t('Remove')}</span>
            </button>
          ))}
        </div>
      )}
      {gone && <p className="note sm" role="status" style={{ margin: 0 }}>{t(items.length ? 'Not all of your photos came back with the page. Please add the missing ones again.' : 'Your photos did not come back with the page. Please add them again.')}</p>}
      {undo && <UndoBar text={t('Photo removed.')} onUndo={putBack} full={items.length >= max} />}
      {/* said aloud by screen readers when an upload starts and ends */}
      <span className="sr-only" role="status">{busy ? t('Uploading…') : ''}</span>
      {items.filter((i) => i.url).map((i) => <input key={i.url} type="hidden" name={name} value={i.url} />)}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
