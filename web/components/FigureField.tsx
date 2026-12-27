'use client';
import { useEffect, useRef, useState } from 'react';
import { avatarFrom, cropImage, cutOut, flipImage, NO_TOOL } from '@/lib/cutout';
import CropBox from './CropBox';
import PhotoTips from './PhotoTips';
import { findFeet } from './FigStand';
import { canRead, uploadBlob } from '@/lib/upload';
import { isLive } from '@/lib/supabase/config';
import Figure from './Figure';
import { useT } from './I18n';
import { unsent } from '@/lib/drafts';

const Arrow = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={dir === 'l' ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M4 12a8 8 0 0 1 14-5.3" /><path d="M18 2.5v4.6h-4.6" /><path d="M20 12a8 8 0 0 1-14 5.3" opacity=".35" />
  </svg>
);

/**
 * One photo for the whole profile: a full-height phone photo. The background is removed in the browser, the glow colour
 * comes from the clothes, and the small square photo for cards and search is cut from it automatically.
 * Round arrows under the picture mirror it. Results go into hidden inputs and are saved with the form.
 */
export default function FigureField({ name, initialFigure, initialPhoto, accent, onAccent, onChange, bindMirror, required, draftKey, onPreview, saved }: {
  name: string; initialFigure: string | null; initialPhoto: string | null; accent: string; onAccent: (c: string | null) => void; draftKey?: string;
  /** The form's answer after a save went through (a new object each time). */
  saved?: object;
  onChange?: (v: { figure: string | null; photo: string | null }) => void; bindMirror?: (fn: () => Promise<void>) => void; required?: boolean; onPreview?: () => void;
}) {
  const t = useT();
  const [fig, setFig] = useState<{ view: string | null; url: string | null }>({ view: initialFigure, url: initialFigure });
  const [ava, setAva] = useState<{ view: string | null; url: string }>({ view: initialPhoto, url: '' });
  const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const [crop, setCrop] = useState(false);
  const [gone, setGone] = useState(false); // “Remove my photo”: the save takes the saved one off the page
  const [had, setHad] = useState(Boolean(initialFigure || initialPhoto)); // is there a photo on the page now
  const has = Boolean(fig.view || ava.view);
  const up = async (b: Blob, prefix: string) => (isLive() ? uploadBlob(b, prefix) : '');

  // Save a figure: upload it and cut the small photo from it.
  async function putFigure(b: Blob) {
    const fv = URL.createObjectURL(b); const av = URL.createObjectURL(await avatarFrom(fv));
    setFig({ view: fv, url: fig.url }); setAva({ view: av, url: ava.url }); onChange?.({ figure: fv, photo: av });
    const [fu, au] = await Promise.all([up(b, 'figure'), up(await (await fetch(av)).blob(), 'avatar')]);
    setFig({ view: fv, url: fu || null }); setAva({ view: av, url: au });
    if (fu) onChange?.({ figure: fu, photo: au || av });
  }
  // One step with the picture. When it does not go up (no connection, signed out), the picture shown before comes back
  // with the reason: the form never shows a photo that a save would leave out.
  async function step(label: string, work: () => Promise<void>) {
    const was = { fig, ava }; setErr(null); setBusy(label);
    try { await work(); } catch (e) {
      setFig(was.fig); setAva(was.ava); onChange?.({ figure: was.fig.view, photo: was.ava.view }); setErr(t((e as Error).message));
    }
    setBusy(null);
  }
  async function putPhoto(b: Blob) {
    const v = URL.createObjectURL(b); const u = await up(b, 'avatar');
    setFig({ view: null, url: null }); setAva({ view: v, url: u }); onChange?.({ figure: null, photo: u || v });
  }
  const pick = (file?: File) => file && step(t('Removing the background… (the first time takes up to a minute)'), async () => {
    if (!(await canRead(file))) throw new Error('Could not read this photo. Try another one.');
    let why = 'We could not find you in full height, so this photo is used as a simple picture. For the glowing figure, take a photo from head to shoes.';
    const c = await cutOut(file).catch((e: Error) => { if (e.message === NO_TOOL) why = NO_TOOL; return null; });
    if (c && c.personShare >= 0.06) { await putFigure(c.blob); onAccent(c.accent); setGone(false); await checkStance(c.blob); return; }
    // No full-height person found, or nothing to look with: the photo stays as a simple picture (no figure).
    await putPhoto(file); onAccent(null); setGone(false);
    setErr(t(why));
  });
  // Shoes not in the photo: suggest another one (only a hint, the photo is kept).
  async function checkStance(b: Blob) {
    try {
      const img = new Image(); img.src = URL.createObjectURL(b); await img.decode();
      const st = findFeet(img);
      if (!st) setErr(t('We could not find your shoes in the photo. For the best page, take the photo from head to shoes, with a little floor under them.'));
    } catch { /* no check */ }
  }
  const mirror = () => step(t('Mirroring…'), async () => {
    if (fig.view) await putFigure(await flipImage(fig.view)); else if (ava.view) await putPhoto(await flipImage(ava.view));
  });
  function remove() {
    setErr(null); setCrop(false); setFig({ view: null, url: null }); setAva({ view: null, url: '' }); setGone(true); onAccent(null); onChange?.({ figure: null, photo: null });
  }
  const applyCrop = (r: { x: number; y: number; w: number; h: number }) => { setCrop(false); return step(t('Cropping…'), async () => {
    if (fig.view) await putFigure(await cropImage(fig.view, r)); else if (ava.view) await putPhoto(await cropImage(ava.view, r));
  }); };
  useEffect(() => { bindMirror?.(mirror); });
  // Keep the uploaded photo in the draft too: it comes back after a reload or a language switch.
  useEffect(() => {
    if (!draftKey) return;
    try {
      const d = JSON.parse(unsent.getItem(draftKey) ?? 'null') as { figure: string | null; photo: string; accent: string | null; gone?: boolean } | null;
      if (d?.gone) remove();
      else if (d?.photo) {
        setFig({ view: d.figure, url: d.figure }); setAva({ view: d.photo, url: d.photo });
        if (d.accent) onAccent(d.accent); onChange?.({ figure: d.figure, photo: d.photo });
      } else if (d) unsent.removeItem(draftKey); // a draft without a new photo: older pages kept the saved one like this
    } catch { /* no draft */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The picture this page knew as saved: kept as a draft only when another one stands here, so an old draft never puts an
  // older photo back over one changed since on another device.
  const base = useRef({ figure: initialFigure, photo: '', gone: false });
  useEffect(() => { if (saved) { base.current = { figure: fig.url, photo: ava.url, gone }; setHad(has); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [saved]);
  useEffect(() => {
    if (!draftKey) return; const b = base.current;
    if (fig.url === b.figure && ava.url === b.photo && gone === b.gone) return;
    // Only uploaded addresses are kept (local previews die with the page).
    try { if (gone || fig.url || ava.url) unsent.setItem(draftKey, JSON.stringify(gone ? { gone } : { figure: fig.url, photo: ava.url, accent: fig.url ? accent : null })); } catch { /* storage off */ }
  }, [draftKey, fig.url, ava.url, accent, gone]);
  return (
    <div className="figfield">
      <div>
        {crop && (fig.view || ava.view) ? <CropBox src={(fig.view || ava.view)!} onDone={applyCrop} onCancel={() => setCrop(false)} /> : <>
        <div className="figmaker-stage" style={{ ['--acc' as string]: accent }}>
          {has ? <Figure name={name || t('You')} accent={accent} figure={fig.view} photo={fig.view ? null : ava.view} big={Boolean(fig.view)} />
            : <div className="mu sm" style={{ padding: 20, textAlign: 'center' }}>{t('No photo yet')}</div>}
        </div>
        {has && <div className="flipbar">
          <button type="button" className="flipbtn" onClick={mirror} disabled={!!busy} title={t('Mirror')} aria-label={t('Mirror')}><Arrow dir="l" /></button>
          <span className="mu xs">{t('Mirror')}</span>
          <button type="button" className="flipbtn" onClick={mirror} disabled={!!busy} title={t('Mirror')} aria-label={t('Mirror')}><Arrow dir="r" /></button>
          <button type="button" className="btn ghost sm cropbtn" onClick={() => setCrop(true)} disabled={!!busy}>✂ {t('Crop')}</button>
          {onPreview && <button type="button" className="btn ghost sm cropbtn" onClick={onPreview} disabled={!!busy}>👁 {t('Preview my page')}</button>}
        </div>}
        </>}
      </div>
      <div className="list" style={{ gap: 8 }}>
        <b>{t('Your photo')}</b>
        <span className="mu xs">{t('One photo is enough: standing, head to shoes, in work clothes. We remove the background on your device, light you up in the color of your clothes, and make the small picture for cards and search from the same photo.')}</span>
        <label className="drop">
          <input type="file" accept="image/*" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} disabled={!!busy} required={required && !has} />
          <span><b>{busy ?? (has ? t('Choose another photo') : t('Choose a photo'))}</b><br /><span className="mu xs">{t('JPG or PNG from your phone')}</span></span>
        </label>
        {ava.view && fig.view && <span className="ava-mini"><img src={ava.view} alt="" /> <span className="mu xs">{t('Small picture for cards and search (made automatically)')}</span></span>}
        {has && <button type="button" className="linkbtn xs" style={{ alignSelf: 'flex-start' }} onClick={remove} disabled={!!busy}>{t('Remove my photo')}</button>}
        {gone && had && <span className="note xs" role="status">{t('The photo goes away when you save the page. Clients then see a dark figure instead of you.')}</span>}
        {err && <span className="note xs">{err}</span>}
        <PhotoTips open={!has} />
        <input type="hidden" name="figure_url" value={fig.url ?? ''} />
        <input type="hidden" name="figure_accent" value={fig.view ? accent : ''} />
        <input type="hidden" name="photo_override" value={ava.url} />
        {gone && <input type="hidden" name="photo_removed" value="1" />}
      </div>
    </div>
  );
}
