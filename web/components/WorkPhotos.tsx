/* eslint-disable @next/next/no-img-element */
'use client';
import { useEffect, useState } from 'react';
import { serviceById, usd } from '@/lib/catalog';
import { svcName } from '@/lib/i18n-base';
import { thumbOf, type WorkPhoto } from '@/lib/photo-info';
import Icon from './Icon';
import PhotoViewer from './PhotoViewer';
import { useLang, useT } from './I18n';

// Grid of work photos; a tap opens the full-screen viewer. "demo:<trade>" urls draw a sample tile.
// A link to "/<pro>#photo-<id>" opens the viewer on that photo.
export default function WorkPhotos({ photos, askSlug, licensed = true }: { photos: WorkPhoto[]; askSlug?: string | null; licensed?: boolean }) {
  const t = useT(); const lang = useLang();
  const real = photos.filter((p) => !p.url.startsWith('demo:'));
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    const m = window.location.hash.match(/^#photo-([\w-]+)$/); if (!m) return;
    const k = real.findIndex((p) => p.id === m[1]); if (k >= 0) setOpen(k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="works">
        {photos.map((p) => {
          const svc = p.serviceId ? serviceById(p.serviceId) : null;
          const label = p.title || p.caption || (svc ? svcName(svc, lang) : '');
          const k = real.indexOf(p);
          return (
            <button key={p.id} type="button" className="work" onClick={() => k >= 0 && setOpen(k)}
              aria-label={k >= 0 ? `${label || t('Work photo {n} of {m}', { n: k + 1, m: real.length })} · ${t('Open the photo full size')}` : undefined}>
              {p.url.startsWith('demo:')
                ? <span className="wph"><Icon name={p.url === 'demo:electrical' ? 'bolt' : p.url === 'demo:handyman' ? 'tool' : 'drop'} size={28} /><small>{t('Sample photo')}</small></span>
                : <img src={thumbOf(p.url)} alt={label || t('Work photo {n} of {m}', { n: k + 1, m: real.length })} loading="lazy"
                    onError={(e) => { if (e.currentTarget.src !== p.url) e.currentTarget.src = p.url; }} />}
              {p.price != null && <em className="work-price">{usd(p.price)}</em>}
              {label && <span>{label}</span>}
            </button>
          );
        })}
      </div>
      {open != null && real.length > 0 && <PhotoViewer photos={real} start={open} onClose={() => setOpen(null)} askSlug={askSlug} licensed={licensed} />}
    </>
  );
}
