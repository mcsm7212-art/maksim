'use client';
import { useActionState, useMemo, useRef, useState } from 'react';
import { savePhotoDetails } from '@/app/account/actions';
import { photoNeedsLicense, SERVICES } from '@/lib/catalog';
import { typedPrice } from '@/lib/money';
import { DURATIONS, WARRANTIES } from '@/lib/photo-info';
import { useT } from './I18n';
import KeepForm, { forgetKept } from './KeepForm';
import { sendKeeping } from '@/lib/keep-form';
import { careful } from '@/lib/careful';

export type PhotoRow = {
  id: string; title: string | null; price: number | null; city: string | null; done_month: string | null; duration: string | null;
  warranty: string | null; permit: boolean | null; materials: string | null; caption: string | null; service_id: string | null;
};

/** The pro fills in what the client will read under one work photo. Every field is optional. */
export default function PhotoDetailsForm({ p, services, cities, licensed = true }: { p: PhotoRow; services: { id: string; name: string }[]; cities: string[]; licensed?: boolean }) {
  const t = useT();
  const [st, act, busy] = useActionState(careful(savePhotoDetails, undefined, (r) => { if (r?.ok) forgetKept(`photo_${p.id}`); }), {});
  const thisMonth = new Date().toISOString().slice(0, 7);
  const id = (k: string) => `pd-${p.id}-${k}`;
  // The job type is what a client's request starts with ("Ask for a job like this"). While the pro has not picked one,
  // it follows the title: "Water softener installation" picks that job. The pro sees it and can change it.
  const pool = useMemo(() => { const ids = new Set(services.map((s) => s.id)); return SERVICES.filter((s) => ids.has(s.id)); }, [services]);
  const [svc, setSvc] = useState(p.service_id ?? '');
  const [auto, setAuto] = useState(!p.service_id);
  const [guessed, setGuessed] = useState(false);
  const [priceV, setPriceV] = useState(p.price ? String(p.price) : '');
  const [permitV, setPermitV] = useState(Boolean(p.permit));
  // California: without a CSLB license a pro may not take a job of $1,000+ or one that needs a permit.
  const sv = svc ? SERVICES.find((s) => s.id === svc) : undefined;
  const licWarn = !licensed && photoNeedsLicense({ permit: permitV, price: typedPrice(priceV) || null }, sv);
  const turn = useRef(0); // only the last words typed, and none after the pro picked a job themselves
  const fromTitle = (title: string) => {
    if (!auto) return;
    const n = ++turn.current;
    import('@/lib/search').then(({ rank }) => {
      if (n !== turn.current) return;
      const h = rank(pool, title); const best = h[0] && (h.length === 1 || h[0].score > h[1].score) ? h[0].s.id : '';
      setSvc(best); setGuessed(Boolean(best));
    }).catch(() => { /* no connection: the pro picks the job from the list */ });
  };
  return (
    <form action={act} onSubmit={(e) => sendKeeping(e, act)} className="pd-form" aria-busy={busy}>
      {/* (from the press to its answer nothing is changed: what is typed then would be forgotten with what was saved) */}
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
      <input type="hidden" name="id" value={p.id} />
      <p className="mu xs" style={{ margin: 0 }}>✎ {t('Write in English: clients read your profile in English. Everything here is optional.')}</p>
      <label className="f" htmlFor={id('title')}>{t('What was done')}
        <input id={id('title')} className="inp" name="title" maxLength={80} defaultValue={p.title ?? ''} placeholder={t('e.g. 50-gallon water heater replacement')}
          onChange={(e) => fromTitle(e.target.value)} /></label>
      <div className="pd-two">
        <label className="f" htmlFor={id('service')}>{t('Job type')}
          <select id={id('service')} className="inp" name="service" value={svc} onChange={(e) => { turn.current++; setSvc(e.target.value); setAuto(false); setGuessed(false); }}>
            <option value="">{t('Not chosen')}</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <span className="mu xs">{guessed ? `✓ ${t('Picked from what you wrote above. Change it if it is wrong.')} ` : ''}{t('A client who taps “Ask for a job like this” gets this job already chosen, with the price you set here or in your list. Without a price they read that it comes in the quote before work starts.')}</span></label>
        <label className="f" htmlFor={id('price')}>{t('Price of the job, $')}
          <input id={id('price')} className="inp" name="price" inputMode="decimal" maxLength={12} defaultValue={p.price || ''} placeholder="2400" onChange={(e) => setPriceV(e.target.value)} />
          <span className="mu xs">{t('Total the client paid for labor and parts. Leave empty to not show it.')}</span></label>
      </div>
      <div className="pd-two">
        <label className="f" htmlFor={id('city')}>{t('City')}
          <input id={id('city')} className="inp" name="city" maxLength={40} list={id('cities')} defaultValue={p.city ?? ''} placeholder="San Jose" />
          <datalist id={id('cities')}>{cities.map((c) => <option key={c} value={c} />)}</datalist></label>
        <label className="f" htmlFor={id('month')}>{t('When it was done')}
          <input id={id('month')} className="inp" name="done_month" type="month" max={thisMonth} min="2000-01" defaultValue={p.done_month ?? ''} placeholder="2026-03" /></label>
      </div>
      <div className="pd-two">
        <label className="f" htmlFor={id('duration')}>{t('How long it took')}
          <select id={id('duration')} className="inp" name="duration" defaultValue={p.duration ?? ''}>
            <option value="">{t('Not chosen')}</option>
            {Object.entries(DURATIONS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select></label>
        <label className="f" htmlFor={id('warranty')}>{t('Warranty you gave')}
          <select id={id('warranty')} className="inp" name="warranty" defaultValue={p.warranty ?? ''}>
            <option value="">{t('Not chosen')}</option>
            {Object.entries(WARRANTIES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select></label>
      </div>
      <label className="pd-check"><input type="checkbox" name="permit" value="1" defaultChecked={Boolean(p.permit)} onChange={(e) => setPermitV(e.target.checked)} /> {t('A city permit was pulled for this job')}</label>
      {licWarn && <p className="note xs" role="note" style={{ margin: 0 }}>⚠ {t('You have no CSLB license: a job of $1,000 or more, or one with a permit, needs one in California. Clients will see this photo, but they cannot book a job like it with you.')}</p>}
      <label className="f" htmlFor={id('materials')}>{t('Materials and brands')}
        <input id={id('materials')} className="inp" name="materials" maxLength={120} defaultValue={p.materials ?? ''} placeholder={t('e.g. Bradford White 50 gal, PEX-A, new shut-off valves')} /></label>
      <label className="f" htmlFor={id('caption')}>{t('Description')}
        <textarea id={id('caption')} className="inp" name="caption" rows={4} maxLength={600} defaultValue={p.caption ?? ''}
          placeholder={t('What was wrong, what you did, and anything a client should know.')} /></label>
      </fieldset>
      <KeepForm id={`photo_${p.id}`} say />
      <div className="chips" style={{ alignItems: 'center' }}>
        <button className="btn sm" disabled={busy}>{t(busy ? 'Saving…' : 'Save details')}</button>
        {st.ok && <span className="ok xs" role="status">✓ {t(st.ok)}</span>}
        {st.error && <span className="err xs" role="alert">{t(st.error)}</span>}
      </div>
    </form>
  );
}
