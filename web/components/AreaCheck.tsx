'use client';
import dynamic from 'next/dynamic';
import { useRef, useState, type FormEvent } from 'react';
import { areaAnswer } from '@/app/geo-actions';
import { useT } from './I18n';

// The map (Leaflet and its tiles) loads only when the client asks for it (Part 8, speed): the text says the area first.
const ServiceAreaMap = dynamic(() => import('./ServiceAreaMap'), { ssr: false, loading: () => <div className="area-map-wait" aria-hidden /> });

type Pt = [number, number]; // [lat, lng]
type Ans = { k: 'yes' | 'no' | 'ask' | 'unknown' | 'error'; place?: string };

/**
 * "Do you work in my ZIP?" on a pro's page: yes, no, or "near the edge: ask the pro". The server answers from the pro's
 * real area (the rule search uses), so the browser never gets the pro's point. The map comes on a tap; it gets only the
 * public shape: a circle around a rounded center, or the drawn area moved onto that rounded center.
 */
export default function AreaCheck({ slug, lat, lng, radius, polygon, who }: { slug: string; lat: number; lng: number; radius: number; polygon?: Pt[] | null; who: string }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [ans, setAns] = useState<Ans | null>(null);
  const [busy, setBusy] = useState(false);
  const [map, setMap] = useState(false);
  const seq = useRef(0); // the latest question: an answer to an older one is dropped
  const check = async (e: FormEvent) => {
    e.preventDefault();
    const text = q.trim(); if (!text) return;
    const id = ++seq.current;
    setBusy(true);
    let a: Ans;
    try { a = await areaAnswer(slug, text); } catch { a = { k: 'error' }; }
    if (id !== seq.current) return;
    setAns(a); setBusy(false);
  };
  const p = ans?.place ?? '';
  const say = !ans ? '' : ans.k === 'yes' ? t('Yes: {place} is in the area {name} works in.', { place: p, name: who })
    : ans.k === 'no' ? t('No: {place} is outside the area {name} marked. You can still write and ask.', { place: p, name: who })
    : ans.k === 'ask' ? t('Near the edge: {place} is just outside the area {name} marked. Ask {name} before booking.', { place: p, name: who })
    : ans.k === 'unknown' ? t('This place was not found. Type a 5-digit ZIP code.') : t('Could not check right now. Try again in a moment.');
  return (
    <>
      <form className="zipbox" onSubmit={check}>
        <div className="zip-top"><label htmlFor="zipq"><b>{t('Do you work in my ZIP?')}</b></label>
          {/* One button that stays where it is (focus is not lost): it opens and closes the map below. */}
          <button type="button" className="btn ghost sm area-map-btn" aria-expanded={map} aria-controls="area-map" onClick={() => setMap(!map)}>{t(map ? 'Hide the map' : 'Show on the map')}</button></div>
        <div className="zip-row">
          <input id="zipq" className="inp" inputMode="numeric" autoComplete="postal-code" maxLength={40} value={q}
            onChange={(e) => { setQ(e.target.value); setAns(null); setBusy(false); seq.current++; }} placeholder={t('ZIP code, e.g. 94401')} />
          <button className="btn ghost" disabled={busy || !q.trim()}>{t('Check')}</button>
        </div>
        <p className={`zip-ans sm${ans ? ` ${ans.k}` : ''}`} role="status" aria-live="polite">{say}</p>
      </form>
      <div id="area-map" className="area-map" hidden={!map}>{map && <ServiceAreaMap readOnly polygon={polygon} lat={lat} lng={lng} radius={radius} />}</div>
    </>
  );
}
