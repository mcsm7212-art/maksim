/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
import { randomUUID } from 'node:crypto';
import ActionForm from './ActionForm';
import DeleteLater, { DeleteLaterButton } from './DeleteLater';
import PhotoPicker from './PhotoPicker';
import SubmitButton from './SubmitButton';
import { addJobPart, addPhotos, deleteJobPart, deletePhotoNow } from '@/app/account/actions';
import { askJobPhotos, showJobPhotos } from '@/app/orders/actions';
import type { Lang, T } from '@/lib/i18n-core';
import { dateLabel } from '@/lib/time';

type Photo = { id: string; url: string; kind: string; public?: boolean | null; /** the client's yes to this very photo (0109) */ agreed?: boolean | null };
type Part = { id: number | string; brand: string | null; part_no: string | null; name: string; photo_url: string | null };

/** A job's BEFORE and AFTER photos, side by side in two rows. The pro takes a wrong one away here (there was no way to), with the seconds for "Undo"; not one the client agreed to show
 *  ("Take them off my page" is for that), and none while a problem of the job is open (`open`): both sides and the team look at them then. */
export function JobPhotos({ photos, tr, open }: { photos: Photo[]; tr: T; open?: boolean }) {
  if (!photos.length) return null;
  return (
    <div className="list" style={{ gap: 6 }}>
      {(['before', 'after'] as const).map((k) => {
        const list = photos.filter((p) => p.kind === k); if (!list.length) return null;
        return <div key={k}><span className="status">{tr(k === 'before' ? 'Before' : 'After')}</span>
          <div className="works" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(80px,1fr))', marginTop: 6 }}>
            {list.map((p, i) => {
              const name = `${tr(k === 'before' ? 'Before' : 'After')}, ${i + 1}`;
              const pic = <a href={p.url} target="_blank" rel="noreferrer" className="work"><img src={p.url} alt={name} style={{ aspectRatio: '1', objectFit: 'cover' }} /></a>;
              // (the row stays the same one when the button goes: a deletion that is on its way then still says what came of it)
              return <DeleteLater key={p.id} run={deletePhotoNow.bind(null, p.id)} leave={`/api/photo-delete?id=${p.id}`} done="Photo deleted."><span className="jp">{pic}
                {!p.agreed && !open && <DeleteLaterButton className="linkbtn xs" label={tr('Delete')} name={`${tr('Delete photo')}: ${name}`} />}</span></DeleteLater>;
            })}
          </div></div>;
      })}
      {open && <span className="mu xs">{tr('A problem of this job is open, so its photos stay until the NovaFides team has answered.')}</span>}
    </div>
  );
}

/** Photos of a technician who had this visit before: the people of the job see them, nobody is asked about them (the question to the client is
 *  about the photos of the one who asks, 0109). */
export function EarlierPhotos({ photos, tr }: { photos: Photo[]; tr: T }) {
  if (!photos.length) return null;
  return <div className="list earlier-pics" style={{ gap: 6, marginTop: 8 }}>
    <span className="mu xs">{tr('Taken by a technician who had this visit before. Only the people of this job see these photos.')}</span>
    <div className="jobstrip">{photos.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" /><small>{tr(p.kind === 'after' ? 'After' : 'Before')}</small></a>)}</div>
  </div>;
}

/** What the client said about showing the photos of their home (0103): asked when, yes or no, answered when. */
export type PhotoConsent = { asked: string | null; ok: boolean | null; answered: string | null };

/** The photos on the pro's page: the pro asks, the client answers on the order; the pro can take them off the page again.
 *  Photos added after the client's yes wait for a new question. */
function ShowPhotos({ booking, after, photos, consent, tr, lang, vision, gone }: { booking: string; after: boolean; photos: Photo[]; consent: PhotoConsent; tr: T; lang: Lang; vision: boolean; gone?: boolean }) {
  const at = (x: string | null | undefined) => (x ? new Date(x).getTime() : 0);
  const waits = Boolean(consent.asked) && at(consent.answered) < at(consent.asked);
  const agreed = photos.filter((p) => consent.ok && p.agreed); const fresh = photos.length - agreed.length;
  const shown = agreed.some((p) => p.public);
  if (consent.ok === false && !waits) return <span className="mu xs">{tr('The client asked to keep these photos private.')}</span>;
  return <div className="list" style={{ gap: 6 }}>
    {agreed.length > 0 && <ActionForm action={showJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={booking} /><input type="hidden" name="on" value={shown ? '0' : '1'} />
      <span className="sm">{tr(shown ? '✓ On your page: the client agreed.' : 'The client agreed, and the photos are not on your page.')}</span>
      <button className="btn ghost sm">{tr(shown ? 'Take them off my page' : 'Show them on my page')}</button></ActionForm>}
    {gone ? fresh > 0 && <span className="mu xs">{tr('This client closed the account, so nobody can agree. The photos stay private.')}</span>
      : waits ? <span className="mu xs">✉ {tr('You asked the client on {date}. The photos show on your page after a yes.', { date: dateLabel(consent.asked!, lang) })}</span>
      : !after ? <span className="mu xs">{tr('Once the work has started, you can ask the client to show the photos on your page.')}</span>
      : fresh > 0 && <ActionForm action={askJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={booking} />
          <button className="btn ghost sm wrapbtn">{tr(consent.ok ? 'Ask the client about the new photos' : 'Ask the client to show these photos on my page')}</button>
          <span className="mu xs">{tr('It is their home, so they decide: they get a note and answer on their order. Only photos without faces, house numbers, addresses or personal items.')}{vision ? ` ${tr('Clients find you by photo search.')}` : ''}</span></ActionForm>}
  </div>;
}

/**
 * The pro's work on one job, on the job's own page (it used to fill Today): BEFORE and AFTER photos with the question to
 * the client about showing them on the pro's page, and the parts installed. Shown from the confirmed visit on.
 */
export default function JobWork({ booking, status, photos, earlier, parts, tr, lang, consent, vision, gone, open }: { booking: string; status: string; photos: Photo[]; /** of a technician who had this visit before */ earlier: Photo[]; parts: Part[]; tr: T; lang: Lang; consent: PhotoConsent;
  /** search by photo is switched on: only then the page promises that clients find the pro by it */ vision: boolean; /** the client has closed the account: nobody can be asked */ gone?: boolean; /** a problem of this job waits for the team's answer */ open?: boolean }) {
  const after = status === 'in_progress' || status === 'done';
  return (
    <section className="card formcard job-work" id="job-photos" aria-labelledby="job-photos-h">
      <h2 id="job-photos-h" className="h3">{tr('Job photos and parts')}</h2>
      <EarlierPhotos photos={earlier} tr={tr} />
      <JobPhotos photos={photos} tr={tr} open={open} />
      {photos.length > 0 && <ShowPhotos booking={booking} after={after} photos={photos} consent={consent} tr={tr} lang={lang} vision={vision} gone={gone} />}
      {/* Saved photos leave the picker; those not saved yet stay in this tab. BEFORE photos that nobody saved when the work began stay what they are, in a form of their own that
          shows only while it holds some: in one field for both they were saved as AFTER photos. */}
      {(after ? ['after', 'before'] : ['before']).map((kind) => <ActionForm key={kind} action={addPhotos} className={`list${after && kind === 'before' ? ' late-pics' : ''}`}>
        <input type="hidden" name="booking" value={booking} /><input type="hidden" name="kind" value={kind} />
        {after && kind === 'before' && <span className="sm">{tr('These BEFORE photos are not saved yet.')}</span>}
        <PhotoPicker saved={photos.map((x) => x.url)} name="work_url" prefix="job" draft={`photos_${kind}_${booking}`} max={8} label={tr(kind === 'after' ? 'Add AFTER photos' : 'Add BEFORE photos')} />
        <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save job photos')}</SubmitButton>
      </ActionForm>)}
      {after && <div className="list" style={{ gap: 6 }}>
        <b className="sm">🔩 {tr('Parts installed')}</b>
        {parts.map((x) => <ActionForm key={x.id} action={deleteJobPart} className="chips sm" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="booking" value={booking} />
          <span>{[x.brand, x.part_no, x.name].filter(Boolean).join(' · ')}</span><button className="linkbtn xs">{tr('Delete')}</button></ActionForm>)}
        <ActionForm action={addJobPart} draft={`part_${booking}`} className="partform"><input type="hidden" name="booking" value={booking} />
          {/* (the newest part this form knows of: what a press without an answer has made is newer) */}
          <input type="hidden" name="seen" value={Math.max(0, ...parts.map((x) => Number(x.id)))} />
          {/* (one press, one part, however often it is sent; the page is drawn anew with another key when the part stands there) */}
          <input type="hidden" name="submit_key" value={randomUUID()} />
          <input className="inp" name="brand" maxLength={40} placeholder={tr('Brand (e.g. Grohe)')} aria-label={tr('Brand')} />
          <input className="inp" name="part_no" maxLength={40} placeholder={tr('Part number')} aria-label={tr('Part number')} />
          <input className="inp" name="name" minLength={2} maxLength={120} required placeholder={tr('What part (e.g. shower cartridge)')} aria-label={tr('Part')} />
          <PhotoPicker saved={parts.map((x) => x.photo_url).filter(Boolean) as string[]} name="part_photo" prefix="part" draft={`part_${booking}`} max={1} label={tr('Photo of the old part (optional)')} />
          <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Add part')}</SubmitButton>
          {vision && <span className="mu xs">{tr('Clients who photograph the same part will find you.')}</span>}</ActionForm>
      </div>}
    </section>
  );
}
