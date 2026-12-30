'use client';
import Disclaimer from '@/components/Disclaimer';
import Link from 'next/link';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { askEstimate } from './actions';
import { askPlace } from '@/lib/ask-site';
import { useT } from '@/components/I18n';
import FormError from '@/components/FormError';
import GuidePhotos from '@/components/guide/GuidePhotos';
import GuideDraft from '@/components/guide/GuideDraft';
import GuestGate from '@/components/GuestGate';
import PageOf from '@/components/PageOf';
import DangerNote from '@/components/DangerNote';
import GasAlert from '@/components/GasAlert';
import LicenseNote, { type NotePro } from '@/components/LicenseNote';
import { worst, type Danger } from '@/lib/job-danger';
import { careful } from '@/lib/careful';
import { dropForeign, keepInTab, oldWords, onCameIn, picsKey, writer } from '@/lib/drafts';
import { ASK_LETTERS } from './limits';

/** Someone who can get the request. `note`: the public facts of a pro without a contractor license, else null. */
type Person = { slug: string; name: string; sub: string; note: NotePro | null };

// The request that is not sent yet stays in this tab, all of it together: the words, the place, the name, who was picked (for
// each trade), and beside it the photos (components/PhotoPicker keeps them, `tabKey`). Back, a reload, the sign-in page or
// another language bring it back as it was.
// "_…" is what the page's link had filled in: a new link's words and place win over an older draft (as in app/book/BookForm).
const KEY = 'nf_book_ask', PICS = picsKey(KEY), FIELDS = ['text', 'city', 'zip', 'my_name'] as const;
type Field = (typeof FIELDS)[number];
type Draft = { [k in Field | '_text' | '_city' | '_zip' | '_pros' | '_uid']?: string } & { pros?: Record<string, string[]> };
const readDraft = (): Draft => { try { const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
const field = (f: Element | null, k: Field) => f?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[name="${k}"]`) ?? null;
const boxes = (f: Element) => [...f.querySelectorAll<HTMLInputElement>('input[name="pro"]')];
/** Lines of the list at first, and with every "Show more". With more people than MANY the third tick folds the list to the three. */
const FIRST = 12, MANY = 5;
const letters = (x: string) => (x.match(/\p{L}/gu) ?? []).length;

/** "Compare offers": the client describes the job once and picks up to 3 pros by name. Nobody else gets it. `lines`: as in
 *  the search list, an independent pro or a company with its technicians; `why`: why only some of the pros are here;
 *  `place`: what is odd about the place the page filled in (placeSay); `danger`: what the server read in the words the page opened with (the rules
 *  themselves, lib/danger.ts, are long: they come to the phone when there are words to read); `uid`: the account the page was made for; `trade`: "all"
 *  when the client does not know whom they need; `chosen`: ticked by the link (from the comparison). */
export default function AskForm({ uid, trade, houseKey, serviceId, lines, cities, initial = '', chosen = [], guest, askName = false, next, photoFirst = false, city = '', zip = '', place = null, danger = null, jobDanger, why }: { uid?: string; trade: string; houseKey?: string; serviceId?: string; askName?: boolean; lines: { key: string; co: { name: string; sub: string } | null; team: Person[] }[]; cities: string[]; initial?: string; chosen?: string[]; guest?: boolean; next?: string; photoFirst?: boolean; city?: string; zip?: string; place?: string | null; danger?: Danger | null; /** what the chosen job tells of danger by itself, whatever is typed */ jobDanger?: Danger; why?: string[] }) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(careful(askEstimate, () => { try { sessionStorage.removeItem(KEY); sessionStorage.removeItem(PICS); } catch { /* storage off */ } }), undefined);
  const base: Record<Field, string> = { text: initial, city: cities.includes(city) ? city : '', zip, my_name: '' };
  const [picked, setPicked] = useState<string[]>(chosen), unsure = trade === 'all' && !chosen.length;
  const people = lines.flatMap((l) => l.team.map((p) => ({ slug: p.slug, name: l.co ? `${p.name} (${l.co.name})` : p.name })));
  // A long list: twelve lines, "Show more", and after the third tick only the three with "Change", so that the button is near.
  // Whoever was ticked once stays on the page, wherever they stand in the list.
  const full = (a: string[]) => (a.length >= 3 && people.length > MANY ? a : null);
  const [upTo, setUpTo] = useState(FIRST); const [fold, setFold] = useState<string[] | null>(() => full(chosen)); const [stay, setStay] = useState<string[]>(chosen);
  const seen = (slug: string) => !fold || fold.includes(slug); const drawn = (l: (typeof lines)[number], i: number) => (fold ? l.team.some((p) => seen(p.slug)) : i < upTo || l.team.some((p) => stay.includes(p.slug)));
  const more = fold ? [] : lines.filter((l, i) => !drawn(l, i));
  const after = useRef<(() => void) | null>(null); // where the page goes once the list has changed
  useEffect(() => { const f = after.current; after.current = null; f?.(); }, [fold, upTo]);
  const toBox = (slug?: string) => { after.current = () => (ref.current ? boxes(ref.current) : []).find((x) => x.value === slug)?.focus({ preventScroll: true }); };
  const list = useRef(picked); list.current = picked; // (the newest at once: several ticks may come back one right after the other, also one that stands there already)
  const pick = (slug: string, on: boolean) => {
    if (list.current.includes(slug) === on) return; const now = on ? [...list.current, slug] : list.current.filter((x) => x !== slug); list.current = now; setPicked(now); if (!on) return;
    if (!stay.includes(slug)) setStay([...stay, slug]); if (full(now) && !fold) { setFold(now); after.current = () => who.current?.scrollIntoView({ block: 'start' }); }
  };
  const names = picked.flatMap((s) => people.find((p) => p.slug === s)?.name ?? []);
  const [miss, setMiss] = useState(false); const [none, setNone] = useState(false); const who = useRef<HTMLElement>(null);
  // What is typed: for the warning (a gas smell, fire, shock, a burst pipe), the note under a picked pro and the way to Questions.
  const [words, setWords] = useState(initial); const [risk, setRisk] = useState(danger);
  useEffect(() => {
    if (!words.trim()) return setRisk(jobDanger ?? null);
    let on = true; import('@/lib/danger').then((m) => { if (on) setRisk(worst(jobDanger, m.worstDanger(words))); }, () => { /* no connection: asked for again at the next letter */ });
    return () => { on = false; };
  }, [words, jobDanger]);
  // What stood in the fields before this script ran: typed on a slow phone, or put back by the browser after Back. React then
  // writes the page's own words over it, so it is read here, in the very first pass. (Not the words of somebody who has left.)
  const [was] = useState<Partial<Record<Field, string>>>(() => (typeof document === 'undefined' || oldWords() ? {} : Object.fromEntries(FIELDS.flatMap((k) => { const el = field(document.querySelector('form[data-ask]'), k); return el ? [[k, el.value]] : []; }))));
  const [ready, setReady] = useState(false); const live = useRef({ picked, ready }); live.current = { picked, ready }; // as they are now, for an upload that ends later
  const kept = useRef<Record<string, string[]>>({}); const owner = useRef(''); // (whose page this is: lib/drafts)
  const [other, setOther] = useState(0); const told = useRef(false); const [lostPics, setLostPics] = useState(false);
  const [say, setSay] = useState(place); const looked = useRef(0);

  // The place: said while the form is filled in, also when it came back with the draft.
  const look = () => {
    const f = ref.current, n = ++looked.current; const c = field(f, 'city')?.value ?? '', z = field(f, 'zip')?.value.trim() ?? '';
    if ((!c && !z) || (z && z.length < 5)) { setSay(null); return; }
    void askPlace(c, z).then((s) => { if (n === looked.current && s !== undefined) setSay(s); }); // (no answer: the send says it)
  };
  // What is missing is said by the field itself, in the page's language: before a guest gets a code, and before the send.
  const mark = () => {
    const f = ref.current; if (!f) return; const text = field(f, 'text')!.value.trim(), z = field(f, 'zip')!.value.trim();
    field(f, 'text')!.setCustomValidity(text.length < 10 ? t('Describe the job in a few words.') : text.length > ASK_LETTERS ? t('Please make the text shorter: up to 3,500 letters.') : '');
    field(f, 'city')!.setCustomValidity(field(f, 'city')!.value || z ? '' : t('Choose your city or enter a ZIP code.'));
    field(f, 'zip')!.setCustomValidity(!z || /^\d{5}$/.test(z) ? '' : t('A ZIP code has 5 digits.'));
    field(f, 'my_name')?.setCustomValidity(letters(field(f, 'my_name')!.value) < 2 ? t('Please write your name: the pro sees it.') : '');
    boxes(f).forEach((x, i) => x.setCustomValidity(picked.length || i ? '' : t('Choose 1 to 3 pros.')));
  };
  const save = () => {
    const f = ref.current; if (!f || !live.current.ready) return;
    kept.current = { ...kept.current, [trade]: live.current.picked };
    const d: Draft = { ...Object.fromEntries(FIELDS.flatMap((k) => { const el = field(f, k); return el ? [[k, el.value]] : []; })), _uid: owner.current, _text: base.text, _city: base.city, _zip: base.zip, _pros: chosen.join(), pros: kept.current };
    try { keepInTab(KEY, JSON.stringify(d)); } catch { /* storage off */ }
  };
  useEffect(() => {
    const f = ref.current; if (!f) return; owner.current = writer(); dropForeign(KEY); const d = readDraft();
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
    // changed meanwhile (autoComplete="off" below keeps them away); ticks made by hand before this script ran win, as the words typed then do.
    // (Those ticked by the link win over an older draft; under the same link the draft wins.)
    const all = boxes(f), hand = all.some((x) => x.checked !== chosen.includes(x.value)); const old = !hand && (!chosen.length || d._pros === chosen.join()) ? kept.current[trade] : null;
    const now = (Array.isArray(old) ? old : all.filter((x) => x.checked).map((x) => x.value)).filter((s) => people.some((x) => x.slug === s)).slice(0, 3);
    for (const x of all) x.checked = now.includes(x.value);
    list.current = now; setPicked(now); setStay([...new Set([...chosen, ...now])]); setFold(full(now)); setWords(text);
    if (!mine) { try { sessionStorage.removeItem(PICS); } catch { /* storage off */ } setOther(1); } // photos of another request: the picker begins anew
    if (field(f, 'city')!.value !== base.city || field(f, 'zip')!.value !== base.zip) look();
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { mark(); save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, picked, words, fold, upTo]);
  // A page the browser brings back: the ticks, the counter and the names beside the button always say the same.
  useEffect(() => {
    const see = () => { if (ref.current && live.current.ready) for (const x of boxes(ref.current)) x.checked = live.current.picked.includes(x.value); };
    window.addEventListener('pageshow', see); return () => window.removeEventListener('pageshow', see);
  }, []);
  useEffect(() => { if (state?.place) setSay(state.place); }, [state]);
  useEffect(() => onCameIn((x) => { owner.current = x; save(); }), []); // eslint-disable-line react-hooks/exhaustive-deps -- a guest who confirmed a code here

  const [photoErr, setPhotoErr] = useState(false); const [flushing, setFlushing] = useState(false); const lock = useRef(false);
  useEffect(() => { if (!pending) lock.current = false; }, [pending]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (lock.current) return; // one send at a time, also between fast taps
    // Photos still uploading, or waiting in the browser (a guest who just signed in), go up first; if they cannot,
    // nothing is sent without them unless the person removes them (they were silently left out before).
    const form = e.currentTarget as HTMLFormElement & { nfFlush?: () => Promise<void> };
    // photos that did not come back with the page: said once, also after a guest's code, before the request goes without them
    if (!told.current && form.querySelector('[data-lost]')) { told.current = true; setLostPics(true); return; }
    setLostPics(false); lock.current = true;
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
          onChange={(e) => pick(p.slug, e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--cu)' }} />
      </label>
      {p.note && picked.includes(p.slug) && <LicenseNote words={words} pro={p.note} />}
    </div>);
  const photos = (label: string) => <GuidePhotos key={other} name="photo_url" prefix="request" max={6} label={label} lazy={guest} tabKey={PICS} />;
  return (
    <form ref={ref} action={action} className="list" onSubmit={onSubmit} onInput={() => { mark(); save(); }} onChange={() => { mark(); save(); }} data-flush data-ask>
      <PageOf uid={uid} />
      {/* nothing is changed from the press on (inert: the photos go up first, and fields that are switched off would not be read) */}
      <fieldset className="bare" disabled={pending} inert={flushing}>
      {photoFirst && photos(t('Add a photo to your request'))}
      {ready && houseKey && serviceId && <GuideDraft svc={serviceId} houseKey={houseKey} field="text" limit={ASK_LETTERS} />}
      <label className="f">{t(unsure ? 'What is wrong? In your own words' : 'What needs doing?')}<textarea className="inp" name="text" required defaultValue={initial} onInput={(e) => setWords(e.currentTarget.value)} placeholder={t('E.g. water stain on the ceiling under the upstairs bathroom, appeared last week.')} /></label>
      {risk === 'gas' ? <GasAlert t={t} more /> : risk && <DangerNote t={t} kind={risk} compact />}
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
      {!fold && picked.length >= 3 && people.length > 3 && <span className="mu sm" role="status">{t('Three are chosen. To choose another one, untick one of them.')}</span>}
      {!fold && why?.map((x) => <span key={x} className="mu sm">{x}</span>)}
      {!fold && unsure && <span className="mu sm">{t('You can also ask in Questions: it is public and free, and pros answer when they see it.')} <Link href={`/questions?${new URLSearchParams({ ask: '1', ...(words.trim() ? { q: words.trim().slice(0, 140) } : {}) })}`}>{t('Ask in Questions')} →</Link></span>}
      <div className="list">
        {lines.map((l, i) => !drawn(l, i) ? null : !l.co ? person(l.team[0], false) : <div key={l.key} className="card" role="group" aria-label={l.co.name} style={{ padding: '16px 16px 8px' }}>
          <b>{l.co.name}</b> <span className="badge co">{t('Company')}</span><br /><span className="mu sm">{l.co.sub}</span>
          <div style={{ marginTop: 8 }}>{l.team.filter((p) => seen(p.slug)).map((p) => person(p, true))}</div>
        </div>)}
      </div>
      {more.length > 0 && <button type="button" className="btn ghost" onClick={() => { toBox(more[0].team[0].slug); setUpTo(upTo + FIRST); }}>{t('Show {n} more', { n: Math.min(FIRST, more.length) })}</button>}
      {fold && <button type="button" className="btn ghost" onClick={() => { toBox(picked[0] ?? fold[0]); setFold(null); }}>{t('Change')}</button>}
      {lostPics && <div className="err" role="alert">{t('Not sent yet: there were photos here that did not come back with the page. Add them again, or press the button once more to send without them.')}</div>}
      {photoErr && <div className="err" role="alert">{t('The photos did not upload. Check the connection and press Send again, or remove the photos and send without them.')}</div>}
      <Disclaimer style={{ margin: 0 }} />
      {askName && !guest && <label className="f">{t('Your name for the pros')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} /></label>}
      {guest && <GuestGate cta={t('Send to the chosen pros')} loginNext={next ?? '/ask'} />}
      </fieldset>
      <FormError error={state?.error} className="err" />
      {state?.place && state.place === say && <div className="note" role="alert" style={{ margin: 0 }}>{say} {t('If the place is right, press the button again.')}</div>}
      {state?.demo && <div className="note">{t('Demo mode: nothing was sent.')}</div>}
      {/* beside the button, a guest's or the form's own: who gets it, by name */}
      <div className="note ask-to" aria-live="polite" style={{ margin: 0 }}>{names.length ? <>{t(names.length > 1 ? 'Only these pros get it' : 'Goes only to')}: <b>{names.join(', ')}</b></> : t('Nobody chosen yet. We never send your request to anyone you did not choose.')}</div>
      <button className="btn" disabled={busy}>{busy ? t('Sending…') : t('Send to the chosen pros')}</button>
      <span className="mu xs">{t('Each pro gets it in a separate chat and can answer or send a quote. City or ZIP is enough for now.')}</span>
    </form>
  );
}
