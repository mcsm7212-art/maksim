/* eslint-disable @next/next/no-img-element */
'use client';
import { useEffect, useRef, useState } from 'react';
import { serviceById, usd } from '@/lib/catalog';
import { svcName } from '@/lib/i18n-base';
import { thumbOf, type WorkPhoto } from '@/lib/photo-info';
import Icon from './Icon';
import PhotoViewer, { photoUrl } from './PhotoViewer';
import { useLang, useT } from './I18n';

/** The photo a link points at: "/<pro>?photo=<id>" (each photo's own link), or the older "/<pro>#photo-<id>". */
const linkedPhoto = () => new URLSearchParams(window.location.search).get('photo') ?? window.location.hash.match(/^#photo-([\w-]+)$/)?.[1] ?? null;

// Grid of work photos; a tap opens the full-screen viewer. "demo:<trade>" urls draw a sample tile.
// A link to one photo opens the viewer on that photo.
export default function WorkPhotos({ photos, askSlug, licensed = true, ownPrices, paused = false, proName }: { photos: WorkPhoto[]; askSlug?: string | null; licensed?: boolean; ownPrices?: Record<string, number>; paused?: boolean; proName?: string }) {
  const t = useT(); const lang = useLang();
  const real = photos.filter((p) => !p.url.startsWith('demo:'));
  // `grow`: opened by a tap on the tile, so the photo grows out of it
  const [open, setOpen] = useState<{ k: number; adopt: boolean; grow?: boolean } | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  // After closing: the last photo looked at (not the one the viewer was opened on) is in view and has the focus.
  const after = useRef<{ k: number; leave: boolean; back?: boolean } | null>(null);
  useEffect(() => {
    const id = linkedPhoto(); if (!id) return;
    const k = real.findIndex((p) => p.id === id); if (k < 0) return;
    // The viewer's own step in the history (Back from a page opened from the viewer, or a reload): open it right there.
    const adopt = Boolean(window.history.state?.nfViewer);
    // A link from outside has done its job: Back to this page or a reload does not open the photo again.
    if (!adopt) try { window.history.replaceState(null, '', photoUrl(null)); } catch { /* old browser */ }
    setOpen({ k, adopt });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) return;
    // Forward into the viewer's step after closing it: the photo opens again.
    const onPop = () => {
      if (!window.history.state?.nfViewer) return; const id = linkedPhoto();
      const k = real.findIndex((p) => p.id === id); if (k >= 0) setOpen({ k, adopt: true });
    };
    window.addEventListener('popstate', onPop);
    const a = after.current; after.current = null; let done = () => {};
    const el = a && !a.leave ? grid.current?.querySelector<HTMLElement>(`[data-k="${a.k}"]`) : null;
    if (el) {
      // In view = not off the screen and not under the sticky top bar or the phone's booking bar.
      const hidden = (x: number, y: number) => { if (y < 0 || y >= window.innerHeight) return true; const e = document.elementFromPoint(x, y); return !e || !el.contains(e); };
      // A tile taller than the clear part of a low window: its top (the photo) goes just under the top bar.
      const show = () => { const r = el.getBoundingClientRect(); const x = r.left + r.width / 2;
        if (hidden(x, r.top + 4) || hidden(x, r.bottom - 4)) el.scrollIntoView({ block: r.height > window.innerHeight * 0.5 ? 'start' : 'center' }); };
      show(); el.focus({ preventScroll: true });
      const ts = [window.setTimeout(show, 150)]; // a browser that puts the scroll back a little later
      // Close and Esc step back in the history a moment later, and the browser then puts the page back where it was
      // when the viewer opened: bring the tile into view once more after that step (only that one).
      const again = () => { window.removeEventListener('popstate', again); ts.push(window.setTimeout(show, 0), window.setTimeout(show, 150)); };
      if (a?.back) { window.addEventListener('popstate', again); ts.push(window.setTimeout(() => window.removeEventListener('popstate', again), 1500)); }
      // The person scrolls, taps or presses a key after closing: the page stays where they put it (no late jump back).
      const t0 = performance.now(); const yours = (e: Event) => { if (e.timeStamp >= t0) done(); };
      const kinds = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
      kinds.forEach((k) => window.addEventListener(k, yours, { capture: true, passive: true }));
      done = () => { kinds.forEach((k) => window.removeEventListener(k, yours, { capture: true })); window.removeEventListener('popstate', again); ts.forEach((x) => window.clearTimeout(x)); };
    }
    return () => { window.removeEventListener('popstate', onPop); done(); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="works" ref={grid}>
        {photos.map((p) => {
          const svc = p.serviceId ? serviceById(p.serviceId) : null;
          const label = p.title || p.caption || (svc ? svcName(svc, lang) : '');
          const k = real.indexOf(p), when = p.kind === 'before' ? t('Before') : p.kind === 'after' ? t('After') : '', say = [when, label].filter(Boolean).join(' · ');
          return (
            <button key={p.id} type="button" className="work" data-k={k >= 0 ? k : undefined} onClick={() => { if (k >= 0) setOpen({ k, adopt: false, grow: true }); }}
              aria-label={k >= 0 ? `${say || t('Work photo {n} of {m}', { n: k + 1, m: real.length })} · ${t('Open the photo full size')}` : undefined}>
              {p.url.startsWith('demo:')
                ? <span className="wph"><Icon name={p.url === 'demo:electrical' ? 'bolt' : p.url === 'demo:handyman' ? 'tool' : 'drop'} size={28} /><small>{t('Sample photo')}</small></span>
                : <img src={thumbOf(p.url)} alt={say || t('Work photo {n} of {m}', { n: k + 1, m: real.length })} loading="lazy"
                    onError={(e) => { if (e.currentTarget.src !== p.url) e.currentTarget.src = p.url; }} />}
              {when && <em className="work-price work-when">{when}</em>}
              {p.price ? <em className="work-price">{usd(p.price)}</em> : null}
              {label && <span>{label}</span>}
            </button>
          );
        })}
      </div>
      {open != null && real.length > 0 && <PhotoViewer photos={real} start={open.k} adopt={open.adopt} grow={open.grow}
        tile={(k) => grid.current?.querySelector<HTMLImageElement>(`[data-k="${k}"] img`) ?? null}
        onClose={(last, leave, back) => { after.current = { k: last, leave, back }; setOpen(null); }}
        askSlug={askSlug} licensed={licensed} ownPrices={ownPrices} paused={paused} proName={proName} />}
    </>
  );
}
