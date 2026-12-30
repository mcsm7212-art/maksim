'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useLang, useT } from '@/components/I18n';

const words = {
  en: {
    title: 'Show the pro where to look',
    how: 'Tap the photo or use the arrow keys to place a ring. Only a marked copy will be uploaded when you add it. Leave out faces and addresses.',
    add: 'Add marked copy', reset: 'Remove mark', fail: 'This photo could not be marked. Try a JPG or PNG.',
  },
  es: {
    title: 'Indica dónde está el problema',
    how: 'Toca la foto o usa las flechas para colocar un círculo. Al añadirla, solo se subirá una copia marcada. Evita rostros y direcciones.',
    add: 'Añadir copia marcada', reset: 'Quitar marca', fail: 'No se pudo marcar la foto. Prueba con un JPG o PNG.',
  },
  ru: {
    title: 'Покажите мастеру, где проблема',
    how: 'Коснитесь фото или переместите кружок стрелками. При добавлении загрузится только копия с отметкой. Выберите снимок без лиц и адресов.',
    add: 'Добавить копию с отметкой', reset: 'Снять отметку', fail: 'Не удалось отметить место на фото. Попробуйте JPG или PNG.',
  },
};
type Spot = { x: number; y: number };
const clamp = (x: number) => Math.max(0, Math.min(1, x));

export default function PhotoMark({ file, add, onClose }: {
  file: File; add: (copy: File) => void; onClose: () => void;
}) {
  const copy = words[useLang()], t = useT(), title = useId(), how = useId();
  const modal = useRef<HTMLDialogElement>(null), preview = useRef<HTMLCanvasElement>(null);
  const clean = useRef<HTMLCanvasElement | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [failed, setFailed] = useState(false), [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const box = modal.current!;
    if (!box.showModal) { setFailed(true); box.open = true; return; }
    box.showModal();
    if (!file.type.startsWith('image/') || !URL.createObjectURL) { setFailed(true); return; }
    const photo = new Image();
    const url = URL.createObjectURL(file);
    photo.onload = () => {
      const base = document.createElement('canvas');
      const scale = Math.min(1, 1600 / Math.max(photo.naturalWidth, photo.naturalHeight));
      base.width = Math.round(photo.naturalWidth * scale);
      base.height = Math.round(photo.naturalHeight * scale);
      const ctx = base.getContext('2d');
      if (!ctx || !base.width || !base.height) { setFailed(true); return; }
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, base.width, base.height);
      try { ctx.drawImage(photo, 0, 0, base.width, base.height); }
      catch { setFailed(true); return; }
      // Keep just the capped canvas while the client chooses the spot.
      photo.onerror = null; photo.removeAttribute('src');
      clean.current = base;
      setReady(true);
    };
    photo.onerror = () => setFailed(true);
    photo.src = url;
    return () => {
      photo.onload = photo.onerror = null;
      URL.revokeObjectURL(url);
      clean.current = null;
      box.close();
    };
  }, [file]);
  useEffect(() => {
    const canvas = preview.current, base = clean.current;
    if (!canvas || !ready || !base) return;
    canvas.width = base.width; canvas.height = base.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) { setFailed(true); return; }
    ctx.drawImage(base, 0, 0);
    if (!spot) return;
    const r = Math.max(3, Math.min(canvas.width, canvas.height) * .075);
    ctx.beginPath(); ctx.arc(spot.x * canvas.width, spot.y * canvas.height, r, 0, Math.PI * 2);
    // Two contrasting contours keep the ring visible on both metal and dark cabinetry.
    for (const [line, color] of [[.24, '#192d41'], [.17, '#fff'], [.11, '#ef530e']] as const) {
      ctx.lineWidth = r * line; ctx.strokeStyle = color; ctx.stroke();
    }
  }, [ready, spot]);
  const save = () => {
    const canvas = preview.current;
    if (!canvas || !spot || saving) return;
    setSaving(true);
    const reject = () => { setFailed(true); setSaving(false); };
    try {
      canvas.toBlob((blob) => {
        // Escape, navigating away or resetting the form while encoding cancels the copy.
        if (!modal.current?.open) return;
        if (!blob) { reject(); return; }
        add(new File([blob], 'marked-copy.jpg', { type: 'image/jpeg' }));
        onClose();
      }, 'image/jpeg', .94);
    } catch { reject(); }
  };
  return <dialog ref={modal} aria-labelledby={title} aria-describedby={how} onCancel={onClose}
    className="card" style={{ color: 'inherit', width: 'min(92vw, 560px)', maxHeight: '90dvh', overflow: 'auto', margin: 'auto', padding: 18 }}>
    <b id={title}>{copy.title}</b>
    <p className="sm mu" id={how}>{copy.how}</p>
    {failed && <p className="err" role="alert">{copy.fail}</p>}
    {ready && !failed && <button type="button" disabled={saving} aria-label={copy.how} style={{ display: 'block', margin: '0 auto 14px', padding: 0, border: 0, cursor: 'crosshair', maxWidth: '100%' }}
      onClick={(e) => {
        const bounds = preview.current!.getBoundingClientRect();
        setSpot(e.detail === 0 ? { x: .5, y: .5 } : { x: clamp((e.clientX - bounds.left) / bounds.width), y: clamp((e.clientY - bounds.top) / bounds.height) });
      }}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const delta = e.shiftKey ? .1 : .02;
        setSpot({ x: clamp((spot?.x ?? .5) + (e.key === 'ArrowRight' ? delta : e.key === 'ArrowLeft' ? -delta : 0)),
          y: clamp((spot?.y ?? .5) + (e.key === 'ArrowDown' ? delta : e.key === 'ArrowUp' ? -delta : 0)) });
      }}>
      <canvas ref={preview} style={{ display: 'block', maxWidth: '100%', maxHeight: '44vh', width: 'auto', height: 'auto' }} />
    </button>}
    <div className="chips">
      <button type="button" className="btn sm wrapbtn" disabled={!spot || failed || saving} onClick={save}>{copy.add}</button>
      {spot && <button type="button" className="btn sm ghost" disabled={saving} onClick={() => setSpot(null)}>{copy.reset}</button>}
      <button type="button" className="btn sm ghost" onClick={onClose}>{t('Cancel')}</button>
    </div>
  </dialog>;
}
