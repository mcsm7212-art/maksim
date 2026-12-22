/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
import ActionForm from './ActionForm';
import PhotoPicker from './PhotoPicker';
import SubmitButton from './SubmitButton';
import { addJobPart, addPhotos, deleteJobPart, publishJobPhotos } from '@/app/account/actions';
import type { T } from '@/lib/i18n-core';

type Photo = { id: string; url: string; kind: string; public?: boolean | null; client_hidden?: boolean | null };
type Part = { id: number | string; brand: string | null; part_no: string | null; name: string; photo_url: string | null };

/** A job's BEFORE and AFTER photos, side by side in two rows. */
export function JobPhotos({ photos, tr }: { photos: Photo[]; tr: T }) {
  if (!photos.length) return null;
  return (
    <div className="list" style={{ gap: 6 }}>
      {(['before', 'after'] as const).map((k) => {
        const list = photos.filter((p) => p.kind === k); if (!list.length) return null;
        return <div key={k}><span className="status">{tr(k === 'before' ? 'Before' : 'After')}</span>
          <div className="works" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(80px,1fr))', marginTop: 6 }}>
            {list.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="work"><img src={p.url} alt={`${k} photo`} style={{ aspectRatio: '1', objectFit: 'cover' }} /></a>)}
          </div></div>;
      })}
    </div>
  );
}

/**
 * The pro's work on one job, on the job's own page (it used to fill Today): BEFORE and AFTER photos with the choice to
 * show them on the pro's page, and the parts installed. Shown from the confirmed visit on.
 */
export default function JobWork({ booking, status, photos, parts, tr }: { booking: string; status: string; photos: Photo[]; parts: Part[]; tr: T }) {
  const after = status === 'in_progress' || status === 'done';
  const shown = photos.some((p) => p.public);
  return (
    <section className="card formcard job-work" id="job-photos" aria-labelledby="job-photos-h">
      <h2 id="job-photos-h" className="h3">{tr('Job photos and parts')}</h2>
      <JobPhotos photos={photos} tr={tr} />
      {photos.length > 0 && (photos.some((p) => p.client_hidden)
        ? <span className="mu xs">{tr('The client asked to keep these photos private.')}</span>
        : <ActionForm action={publishJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={booking} /><input type="hidden" name="on" value={shown ? '0' : '1'} />
            <button className="btn ghost sm">{shown ? `✓ ${tr('Shown on my page')} · ${tr('Hide')}` : tr('Show these photos on my page')}</button>
            <span className="mu xs">{tr('Only if there are no faces, house numbers, addresses or personal items. Clients find you by photo search.')}</span></ActionForm>)}
      <ActionForm action={addPhotos} className="list">
        <input type="hidden" name="booking" value={booking} /><input type="hidden" name="kind" value={after ? 'after' : 'before'} />
        {/* saved photos leave the picker, so BEFORE photos are not sent again as AFTER */}
        <PhotoPicker saved={photos.map((x) => x.url)} name="work_url" prefix="job" max={8} label={tr(after ? 'Add AFTER photos' : 'Add BEFORE photos')} />
        <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save job photos')}</SubmitButton>
      </ActionForm>
      {after && <div className="list" style={{ gap: 6 }}>
        <b className="sm">🔩 {tr('Parts installed')}</b>
        {parts.map((x) => <ActionForm key={x.id} action={deleteJobPart} className="chips sm" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="booking" value={booking} />
          <span>{[x.brand, x.part_no, x.name].filter(Boolean).join(' · ')}</span><button className="linkbtn xs">{tr('Delete')}</button></ActionForm>)}
        <ActionForm action={addJobPart} className="partform"><input type="hidden" name="booking" value={booking} />
          <input className="inp" name="brand" maxLength={40} placeholder={tr('Brand (e.g. Grohe)')} aria-label={tr('Brand')} />
          <input className="inp" name="part_no" maxLength={40} placeholder={tr('Part number (e.g. 47678000)')} aria-label={tr('Part number')} />
          <input className="inp" name="name" minLength={2} maxLength={120} required placeholder={tr('What part (e.g. shower cartridge)')} aria-label={tr('Part')} />
          <PhotoPicker saved={parts.map((x) => x.photo_url).filter(Boolean) as string[]} name="part_photo" prefix="part" max={1} label={tr('Photo of the old part (optional)')} />
          <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Add part')}</SubmitButton>
          <span className="mu xs">{tr('Clients who photograph the same part will find you.')}</span></ActionForm>
      </div>}
    </section>
  );
}
