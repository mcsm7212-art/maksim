'use client';
import Disclaimer from '@/components/Disclaimer';
import { startTransition, useActionState, useState } from 'react';
import { askEstimate } from './actions';
import { useT } from '@/components/I18n';
import PhotoPicker from '@/components/PhotoPicker';
import GuestGate from '@/components/GuestGate';
import GasAlert from '@/components/GasAlert';
import { gasDanger } from '@/lib/danger';

/** "Compare offers": the client describes the job once and picks up to 3 pros by name. Nobody else gets it. */
export default function AskForm({ pros, cities, initial, guest, askName = false, next, photoFirst = false, city = '', zip = '', none }: { askName?: boolean; pros: { slug: string; name: string; sub: string }[]; cities: string[]; initial?: string; guest?: boolean; next?: string; photoFirst?: boolean; city?: string; zip?: string; none?: string }) {
  const [state, action, pending] = useActionState(askEstimate, undefined);
  const [picked, setPicked] = useState<string[]>([]); const t = useT();
  const names = pros.filter((p) => picked.includes(p.slug)).map((p) => p.name);
  const [miss, setMiss] = useState(false);
  const [gas, setGas] = useState(() => gasDanger(initial));
  const [photoErr, setPhotoErr] = useState(false); const [flushing, setFlushing] = useState(false);
  // No area yet: point at the city field right away instead of a round trip and an error under the button.
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const f = new FormData(e.currentTarget); const city = e.currentTarget.querySelector<HTMLSelectElement>('select[name="city"]');
    if (!String(f.get('city') ?? '').trim() && !String(f.get('zip') ?? '').trim()) {
      e.preventDefault(); setMiss(true); city?.scrollIntoView({ block: 'center', behavior: 'smooth' }); city?.focus({ preventScroll: true }); return;
    }
    setMiss(false); e.preventDefault();
    // Photos still uploading, or waiting in the browser (a guest who just signed in), go up first; if they cannot,
    // nothing is sent without them unless the person removes them (they were silently left out before).
    const form = e.currentTarget as HTMLFormElement & { nfFlush?: () => Promise<void> };
    if (flushing) return;
    (async () => {
      setFlushing(true);
      try { await form.nfFlush?.(); } catch { setPhotoErr(true); return; } finally { setFlushing(false); }
      setPhotoErr(false); const fd = new FormData(form); startTransition(() => action(fd));
    })();
  };
  return (
    <form action={action} className="list" onSubmit={onSubmit} data-flush>
      {photoFirst && <PhotoPicker name="photo_url" prefix="request" max={6} label={t('Add a photo to your request')} lazy={guest} />}
      <label className="f">{t('What needs doing?')}<textarea className="inp" name="text" required defaultValue={initial} onInput={(e) => setGas(gasDanger(e.currentTarget.value))} placeholder={t('E.g. water stain on the ceiling under the upstairs bathroom, appeared last week.')} /></label>
      {gas && <GasAlert t={t} more />}
      {!photoFirst && <PhotoPicker name="photo_url" prefix="request" max={6} label={t('Add photos of the problem')} lazy={guest} />}
      <div className="chips">
        <select className="inp" name="city" defaultValue={cities.includes(city) ? city : ''} style={{ width: 'auto' }} aria-label={t('City')} aria-invalid={miss || undefined} onChange={() => setMiss(false)}><option value="">{t('City')}…</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <input className="inp" name="zip" inputMode="numeric" maxLength={5} placeholder="ZIP" aria-label="ZIP" style={{ width: 110 }} defaultValue={zip} aria-invalid={miss || undefined} onInput={() => setMiss(false)} />
      </div>
      {miss && <div className="err" role="alert">{t('Choose your city or enter a ZIP code.')}</div>}
      {!pros.length ? <div className="note" role="status">{none ?? t('Nobody chosen yet. We never send your request to anyone you did not choose.')}</div> : <>
      <b>{t('Choose who gets it (up to 3)')} ({picked.length}/3)</b>
      <div className="list">
        {pros.map((p) => (
          <label key={p.slug} className="card bk" style={{ cursor: 'pointer' }}>
            <span><b>{p.name}</b><br /><span className="mu sm">{p.sub}</span></span>
            <input type="checkbox" name="pro" value={p.slug} checked={picked.includes(p.slug)} disabled={!picked.includes(p.slug) && picked.length >= 3}
              onChange={(e) => setPicked(e.target.checked ? [...picked, p.slug] : picked.filter((x) => x !== p.slug))} style={{ width: 20, height: 20, accentColor: 'var(--cu)' }} />
          </label>
        ))}
      </div>
      <div className="note" style={{ margin: 0 }}>{names.length ? <>{t('Goes only to')}: <b>{names.join(', ')}</b></> : t('Nobody chosen yet. We never send your request to anyone you did not choose.')}</div>
      {photoErr && <div className="err" role="alert">{t('The photos did not upload. Check the connection and press Send again, or remove the photos and send without them.')}</div>}
      {state?.error && <div className="err" role="alert">{t(state.error)}</div>}
      {state?.demo && <div className="note">{t('Demo mode: nothing was sent.')}</div>}
      <Disclaimer style={{ margin: 0 }} />
      {askName && !guest && <label className="f">{t('Your name for the pros')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} /></label>}
      {guest && <GuestGate cta={t('Send to the chosen pros')} loginNext={next ?? '/ask'} />}
      <button className="btn" disabled={pending || flushing}>{pending || flushing ? t('Sending…') : t('Send to the chosen pros')}</button>
      <span className="mu xs">{t('Each pro gets it in a separate chat and can answer or send a quote. City or ZIP is enough for now.')}</span>
      </>}
    </form>
  );
}
