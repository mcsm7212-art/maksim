'use client';
import Disclaimer from '@/components/Disclaimer';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { askEstimate, placeSay } from './actions';
import { useT } from '@/components/I18n';
import FormError from '@/components/FormError';
import PhotoPicker from '@/components/PhotoPicker';
import GuestGate from '@/components/GuestGate';
import GasAlert from '@/components/GasAlert';
import LicenseNote, { type NotePro } from '@/components/LicenseNote';
import { gasDanger } from '@/lib/danger';
import { careful } from '@/lib/careful';
import { ASK_LETTERS } from './limits';

/** Someone who can get the request. `note`: the public facts of a pro without a contractor license, else null. */
type Person = { slug: string; name: string; sub: string; note: NotePro | null };

// The request that is not sent yet stays in this tab, all of it together: the words, the place, the name, who was picked (for
// each trade) and the photos that went up. Back, a reload, the sign-in page or another language bring it back as it was.
// "_…" is what the page's link had filled in: a new link's words and place win over an older draft (as in app/book/BookForm).
const KEY = 'nf_book_ask', FIELDS = ['text', 'city', 'zip', 'my_name'] as const;
type Field = (typeof FIELDS)[number];
type Draft = { [k in Field | '_text' | '_city' | '_zip']?: string } & { pros?: Record<string, string[]>; photos?: string[]; /** photos that had not gone up yet: a file cannot be kept here */ wait?: boolean };
const readDraft = (): Draft => { try { const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
const field = (f: Element | null, k: Field) => f?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[name="${k}"]`) ?? null;
const boxes = (f: Element) => [...f.querySelectorAll<HTMLInputElement>('input[name="pro"]')];

/** "Compare offers": the client describes the job once and picks up to 3 pros by name. Nobody else gets it. `lines`: as in
 *  the search list, an independent pro or a company with its technicians; `why`: why only some of the pros are here;
 *  `place`: what is odd about the place the page filled in (placeSay). */
export default function AskForm({ trade, lines, cities, initial = '', guest, askName = false, next, photoFirst = false, city = '', zip = '', place = null, why }: { trade: string; askName?: boolean; lines: { key: string; co: { name: string; sub: string } | null; team: Person[] }[]; cities: string[]; initial?: string; guest?: boolean; next?: string; photoFirst?: boolean; city?: string; zip?: string; place?: string | null; why?: string[] }) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  // (Next.js opens a page from its top only after a link: after a form it stays scrolled down as the form was, and "Sent to …" stood under the header)
  const [state, action, pending] = useActionState(careful(askEstimate, () => { scrollTo(0, 0); try { sessionStorage.removeItem(KEY); } catch { /* storage off */ } }), undefined);
  const base: Record<Field, string> = { text: initial, city: cities.includes(city) ? city : '', zip, my_name: '' };
  const [picked, setPicked] = useState<string[]>([]);
  const people = lines.flatMap((l) => l.team.map((p) => ({ slug: p.slug, name: l.co ? `${p.name} (${l.co.name})` : p.name })));
  const names = picked.flatMap((s) => people.find((p) => p.slug === s)?.name ?? []);
  const [miss, setMiss] = useState(false); const [none, setNone] = useState(false); const who = useRef<HTMLElement>(null);
  const [gas, setGas] = useState(() => gasDanger(initial));
  // What is typed, for the note under a picked pro.
  const [words, setWords] = useState(initial);
  // What stood in the fields before this script ran: typed on a slow phone, or put back by the browser after Back. React then
  // writes the page's own words over it, so it is read here, in the very first pass.
  const [was] = useState<Partial<Record<Field, string>>>(() => (typeof document === 'undefined' ? {} : Object.fromEntries(FIELDS.flatMap((k) => { const el = field(document.querySelector('form[data-ask]'), k); return el ? [[k, el.value]] : []; }))));
  const [ready, setReady] = useState(false); const live = useRef({ picked, ready }); live.current = { picked, ready }; // as they are now, for an upload that ends later
  const kept = useRef<Record<string, string[]>>({});
  const pics = useRef<{ urls: string[]; wait: boolean }>({ urls: [], wait: false }); const [oldPics, setOldPics] = useState<string[]>(); const [lostPics, setLostPics] = useState(false);
  const [say, setSay] = useState(place); const looked = useRef(0);

  // The place: said while the form is filled in, also when it came back with the draft.
  const look = () => {
    const f = ref.current, n = ++looked.current; const c = field(f, 'city')?.value ?? '', z = field(f, 'zip')?.value.trim() ?? '';
    if ((!c && !z) || (z && z.length < 5)) { setSay(null); return; }
    placeSay(c, z).then((s) => { if (n === looked.current) setSay(s); }, () => { /* no connection: the send says it */ });
  };
  // What is missing is said by the field itself, in the page's language: before a guest gets a code, and before the send.
  const mark = () => {
    const f = ref.current; if (!f) return; const text = field(f, 'text')!.value.trim(), z = field(f, 'zip')!.value.trim();
    field(f, 'text')!.setCustomValidity(text.length < 10 ? t('Describe the job in a few words.') : text.length > ASK_LETTERS ? t('Please make the text shorter: up to 3,500 letters.') : '');
    field(f, 'city')!.setCustomValidity(field(f, 'city')!.value || z ? '' : t('Choose your city or enter a ZIP code.'));
    field(f, 'zip')!.setCustomValidity(!z || /^\d{5}$/.test(z) ? '' : t('A ZIP code has 5 digits.'));
    boxes(f)[0]?.setCustomValidity(picked.length ? '' : t('Choose 1 to 3 pros.'));
  };
  const save = () => {
    const f = ref.current; if (!f || !live.current.ready) return;
    kept.current = { ...kept.current, [trade]: live.current.picked };
    const d: Draft = { ...Object.fromEntries(FIELDS.flatMap((k) => { const el = field(f, k); return el ? [[k, el.value]] : []; })), _text: base.text, _city: base.city, _zip: base.zip, pros: kept.current, photos: pics.current.urls, wait: pics.current.wait };
    try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage off */ }
  };
  useEffect(() => {
    const f = ref.current; if (!f) return; const d = readDraft();
    // Under the same link the draft wins, also an emptied field; a new link's words, or its place, win; else the draft fills
    // what the link left empty.
    const same = d._text === base.text, fits = { text: same || !base.text, place: (d._city === base.city && d._zip === base.zip) || !(base.city || base.zip) };
    for (const k of FIELDS) {
      const el = field(f, k); if (!el) continue;
      const now = was[k] !== undefined && was[k] !== base[k] ? was[k] : k === 'my_name' || (k === 'text' ? fits.text : fits.place) ? d[k] : undefined;
      if (typeof now !== 'string' || (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === now))) continue;
      el.value = now;
    }
    const text = field(f, 'text')!.value; const mine = same || (text !== '' && text === d.text); // the picks and photos belong to these words
    kept.current = mine && d.pros && typeof d.pros === 'object' ? d.pros : {};
    // Who was picked comes back by name. The browser's own ticks after Back go by their place in the list, and the list may have
    // changed meanwhile (autoComplete="off" below keeps them away); without a draft, ticks made before this script ran count.
    const all = boxes(f); const old = kept.current[trade];
    const now = (Array.isArray(old) ? old : all.filter((x) => x.checked).map((x) => x.value)).filter((s) => all.some((x) => x.value === s)).slice(0, 3);
    for (const x of all) x.checked = now.includes(x.value);
    setPicked(now); setWords(text); setGas(gasDanger(text));
    if (mine && Array.isArray(d.photos) && d.photos.length) setOldPics(d.photos.filter((u) => typeof u === 'string'));
    if (mine && d.wait) setLostPics(true);
    if (field(f, 'city')!.value !== base.city || field(f, 'zip')!.value !== base.zip) look();
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { mark(); save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, picked, words]);
  // A page the browser brings back: the ticks, the counter and the names beside the button always say the same.
  useEffect(() => {
    const see = () => { if (ref.current && live.current.ready) for (const x of boxes(ref.current)) x.checked = live.current.picked.includes(x.value); };
    window.addEventListener('pageshow', see); return () => window.removeEventListener('pageshow', see);
  }, []);
  useEffect(() => { if (state?.place) setSay(state.place); }, [state]);

  const [photoErr, setPhotoErr] = useState(false); const [flushing, setFlushing] = useState(false); const lock = useRef(false);
  useEffect(() => { if (!pending) lock.current = false; }, [pending]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (lock.current) return; // one send at a time, also between fast taps
    // Photos still uploading, or waiting in the browser (a guest who just signed in), go up first; if they cannot,
    // nothing is sent without them unless the person removes them (they were silently left out before).
    const form = e.currentTarget as HTMLFormElement & { nfFlush?: () => Promise<void> };
    lock.current = true;
    (async () => {
      setFlushing(true);
      try { await form.nfFlush?.(); } catch { lock.current = false; setPhotoErr(true); return; } finally { setFlushing(false); }
      setPhotoErr(false); save(); const fd = new FormData(form); startTransition(() => action(fd));
    })();
  };
  const busy = pending || flushing;
  // Nobody picked: said over the list (the browser's own bubble has no room beside a box at the edge of a phone).
  const noOne = (e: React.FormEvent<HTMLInputElement>) => {
    e.preventDefault(); setNone(true); if (ref.current?.querySelector('textarea:invalid, select:invalid, [name="zip"]:invalid')) return;
    who.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); e.currentTarget.focus({ preventScroll: true });
  };
  // One person to pick: a card of their own, or a row in their company's card. The note stands beside the label, not in it:
  // a tap on its link must not tick the box.
  const person = (p: Person, inCo: boolean) => (
    <div key={p.slug} className="list" style={{ gap: 6 }}>
      <label className={inCo ? 'bk' : 'card bk'} style={{ cursor: 'pointer', gridTemplateColumns: 'minmax(0,1fr) auto', ...(inCo ? { padding: '8px 0', borderTop: '1px solid var(--line)' } : {}) }}>
        <span><b>{p.name}</b><br /><span className="mu sm">{p.sub}</span></span>
        <input type="checkbox" name="pro" value={p.slug} autoComplete="off" onInvalid={noOne} checked={picked.includes(p.slug)} disabled={!picked.includes(p.slug) && picked.length >= 3}
          onChange={(e) => setPicked(e.target.checked ? [...picked, p.slug] : picked.filter((x) => x !== p.slug))} style={{ width: 20, height: 20, accentColor: 'var(--cu)' }} />
      </label>
      {p.note && picked.includes(p.slug) && <LicenseNote words={words} pro={p.note} />}
    </div>);
  const photos = (label: string) => <>
    <PhotoPicker name="photo_url" prefix="request" max={6} label={label} lazy={guest} restore={oldPics} onChange={(all, urls) => { pics.current = { urls, wait: urls.length < all.length }; if (all.length > urls.length) setLostPics(false); save(); }} />
    {lostPics && <p className="note sm" role="status" style={{ margin: 0 }}>{t('Your photos did not come back with the page. Please add them again.')}</p>}
  </>;
  return (
    <form ref={ref} action={action} className="list" onSubmit={onSubmit} onInput={() => { mark(); save(); }} onChange={() => { mark(); save(); }} data-flush data-ask>
      {photoFirst && photos(t('Add a photo to your request'))}
      <label className="f">{t('What needs doing?')}<textarea className="inp" name="text" required defaultValue={initial} onInput={(e) => { setWords(e.currentTarget.value); setGas(gasDanger(e.currentTarget.value)); }} placeholder={t('E.g. water stain on the ceiling under the upstairs bathroom, appeared last week.')} /></label>
      {gas && <GasAlert t={t} more />}
      {!photoFirst && photos(t('Add photos of the problem'))}
      <span className="mu xs">{t('Take one photo of the whole place, one of the problem up close, and one of the label with the brand, if there is one.')}</span>
      <div className="chips">
        <select className="inp" name="city" defaultValue={base.city} style={{ width: 'auto' }} aria-label={t('City')} aria-invalid={miss || undefined} onInvalid={() => setMiss(true)} onChange={() => { setMiss(false); look(); }}><option value="">{t('City')}…</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <input className="inp" name="zip" inputMode="numeric" maxLength={5} placeholder="ZIP" aria-label="ZIP" style={{ width: 110 }} defaultValue={zip} aria-invalid={miss || undefined} onInput={() => { setMiss(false); look(); }} />
      </div>
      {miss && <div className="err" role="alert">{t('Choose your city or enter a ZIP code.')}</div>}
      {say && <p className="note sm" role="status" style={{ margin: 0 }}>{say}</p>}
      <input type="hidden" name="place_said" value={say ?? ''} />
      <b ref={who}>{t('Choose who gets it (up to 3)')} ({picked.length}/3)</b>
      {none && !picked.length && <div className="err" role="alert">{t('Choose 1 to 3 pros.')}</div>}
      {why?.map((x) => <span key={x} className="mu sm">{x}</span>)}
      <div className="list">
        {lines.map((l) => !l.co ? person(l.team[0], false) : <div key={l.key} className="card" role="group" aria-label={l.co.name} style={{ padding: '16px 16px 8px' }}>
          <b>{l.co.name}</b> <span className="badge co">{t('Company')}</span><br /><span className="mu sm">{l.co.sub}</span>
          <div style={{ marginTop: 8 }}>{l.team.map((p) => person(p, true))}</div>
        </div>)}
      </div>
      {photoErr && <div className="err" role="alert">{t('The photos did not upload. Check the connection and press Send again, or remove the photos and send without them.')}</div>}
      <Disclaimer style={{ margin: 0 }} />
      {askName && !guest && <label className="f">{t('Your name for the pros')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} /></label>}
      {guest && <GuestGate cta={t('Send to the chosen pros')} loginNext={next ?? '/ask'} />}
      <FormError error={state?.error} className="err" />
      {state?.place && state.place === say && <div className="note" role="alert" style={{ margin: 0 }}>{say} {t('If the place is right, press the button again.')}</div>}
      {state?.demo && <div className="note">{t('Demo mode: nothing was sent.')}</div>}
      {/* beside the button, a guest's or the form's own: who gets it, by name */}
      <div className="note ask-to" style={{ margin: 0 }}>{names.length ? <>{t('Goes only to')}: <b>{names.join(', ')}</b></> : t('Nobody chosen yet. We never send your request to anyone you did not choose.')}</div>
      <button className="btn" disabled={busy}>{busy ? t('Sending…') : t('Send to the chosen pros')}</button>
      <span className="mu xs">{t('Each pro gets it in a separate chat and can answer or send a quote. City or ZIP is enough for now.')}</span>
    </form>
  );
}
