'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { askQuestion } from '@/app/community/actions';
import AskTitle from '@/components/AskTitle';
import DangerWatch from '@/components/DangerWatch';
import FormError from '@/components/FormError';
import { useT } from '@/components/I18n';
import OpenText from '@/components/OpenText';
import PageOf from '@/components/PageOf';
import PhotoPicker from '@/components/PhotoPicker';
import { useAnswer } from '@/components/useAnswer';
import { unsent } from '@/lib/drafts';
import { fingerprint } from '@/lib/fingerprint';
import { sendKeeping } from '@/lib/keep-form';
import { firstOf, forgetKept, forgetPress, inTab, keepTab, keyOf, mine, ours, PRESSED_BEFORE } from '@/lib/kept-words';
import TradePick from './TradePick';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
/** `trade`: only one picked by hand (else it follows the list, TradePick); `_q`: the words the page's link had filled in. */
type Draft = { title?: string; body?: string; city?: string; trade?: string; photos?: string[]; _q?: string };
const NAME = 'question', KEY = keyOf(NAME);
/** A value put into a field as if it was typed: what listens to the form (similar questions, the danger note, the rules) hears it. */
const put = (el: Field, v: string) => {
  if (el instanceof HTMLSelectElement) { if (![...el.options].some((o) => o.value === v)) return; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); return; }
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
};

/** The form of a new question. What is not posted yet stays in this browser, all of it together, as in the other forms (lib/drafts):
 *  the way to a private request, Back, a reload or another language bring it back. A new link's words (`start`) win over an older
 *  draft. Refused before the page's script is there, the words come back with the answer (`keep`), which then stands above them. */
export default function QuestionForm({ uid, start, trade, at, trades, cities }: { uid: string; start: string; /** the trade of the list, '' for all */ trade: string; at: string; trades: [string, string][]; cities: string[] }) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const live = useRef(false), hand = useRef(false), photos = useRef<string[]>([]); // `live`: the draft has been put back, now it is written
  // Forgotten once it was sent: the words of this tab. Another tab's own question that was written down there since has not been sent, and stays.
  const text = useRef<string | null>(null), shots = `${NAME}${start && `_${fingerprint(start)}`}`; // (`shots`: the photos of this tab; a new link's words never come with the photos of an older question)
  const forget = () => { live.current = false; try { if (unsent.getItem(KEY) === text.current) unsent.removeItem(KEY); } catch { /* storage off */ } forgetKept(shots); };
  const [state, run, pending] = useAnswer(askQuestion, at, forget, NAME);
  const [sent] = useState(state?.keep), early = Boolean(sent) && state?.keep === sent; const first = sent?.title ?? start, firstTrade = sent?.trade ?? trade;
  const [title, setTitle] = useState(first), [picked, setPicked] = useState<string | null>(null), [back, setBack] = useState(false), [before, setBefore] = useState(false), [pics, setPics] = useState<string[]>([]);
  const el = (k: string) => ref.current?.elements.namedItem(k) as Field | null, val = (k: string) => el(k)?.value ?? '';
  const save = () => {
    if (!live.current) return;
    const d: Draft = { title: val('title'), body: val('body'), city: val('city'), ...(hand.current && { trade: val('trade') }), photos: photos.current, _q: start };
    setTitle(d.title!); setPicked(d.trade ?? null);
    const any = d.title !== start || Boolean(d.body || d.city || d.trade || photos.current.length);
    try { if (any) unsent.setItem(KEY, text.current = JSON.stringify(d)); else unsent.removeItem(KEY); } catch { /* storage full or off */ }
    // beside the photos of this tab: a question written in another tab meanwhile does not come to stand beside them
    mine.set(keyOf(shots), (any && text.current) || ''); const { photos: up, ...words } = d; void up; keepTab(shots, any ? (words as Record<string, string>) : {});
    // the address says from now on that the form is open: so it is after Back, a reload or a change of the language
    const u = new URL(location.href); if (any && u.searchParams.get('ask') !== '1') { u.searchParams.set('ask', '1'); history.replaceState(null, '', u); }
  };
  useEffect(() => {
    // Typed before this script was there (or brought by the answer): that is newer than any draft.
    const was: Record<string, string> = { title: first, body: sent?.body ?? '', city: sent?.city ?? '', trade: firstTrade }, typed = Object.keys(was).filter((k) => val(k) !== was[k]);
    if (typed.includes('trade')) hand.current = true;
    const tab = inTab(shots); let d: Draft = tab?.w ?? {}; try { const raw = unsent.getItem(KEY); if (raw && ours(raw, tab)) text.current = raw; if (!tab) d = JSON.parse(raw ?? '{}') ?? {}; } catch { /* none, or storage off */ }
    if (!sent && typeof d.title === 'string' && (!start || d._q === start)) {
      for (const k of ['title', 'body', 'city', 'trade'] as const) { const v = d[k], f = el(k); if (typeof v === 'string' && f && f.value !== v && !typed.includes(k)) put(f, v); }
      if (typeof d.trade === 'string') hand.current = true;
      if (!photos.current.length) { photos.current = Array.isArray(d.photos) ? d.photos : []; setPics(photos.current); } // (the picker has this tab's own list by now, with those that are not up yet)
      setBack(true); setBefore(Boolean(firstOf(NAME)));
      // (after Back the router may show its stored copy of the page, with the form still folded)
      const fold = ref.current?.closest('details'); if (fold && new URLSearchParams(location.search).get('ask') === '1') fold.open = true;
    }
    live.current = true; if (sent || typed.length || typeof d.title === 'string') { setTitle(val('title')); setPicked(hand.current ? val('trade') : null); } if (sent || typed.length) save();
    return () => { live.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const priv = String(new URLSearchParams({ ...((picked ?? firstTrade) && { trade: picked ?? firstTrade }), ...(title.trim() && { q: title.trim() }) }));
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} onChange={(e) => { if ((e.target as unknown as Field).name === 'trade') hand.current = true; save(); }} data-flush className="card formcard" aria-busy={pending}>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
        <PageOf uid={uid} />{early && <FormError error={state?.error} />}
        {back && <div className="note xs draft-note" role="status">↺ {t(before ? PRESSED_BEFORE : 'We kept what you typed before. It is not on the site yet: press “Post the question”.')} <button type="button" className="linkbtn xs" onClick={() => { forget(); forgetPress(NAME); ref.current?.reset(); location.reload(); }}>{t('Start over')}</button></div>}
        <AskTitle start={first} />
        <textarea className="inp eg" name="body" maxLength={2000} defaultValue={sent?.body} placeholder={t('Details: what happens, since when, how old is the house or the appliance.')} aria-label={t('Details')} />
        <DangerWatch names="title body" />
        <OpenText names="title body" say="Do not post your address, phone or other private details. Up to 5 questions a day." />
        <div className="chips">
          <TradePick start={firstTrade} label={t('Trade')}><option value="">{t('Any trade')}</option>{trades.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</TradePick>
          <select className="inp" name="city" defaultValue={sent?.city ?? ''} style={{ width: 'auto' }} aria-label={t('City')}><option value="">{t('City (optional)')}</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </div>
        <PhotoPicker name="q_photo" prefix="question" max={4} label={t('Add photos')} draft={shots} restore={pics} onChange={(_, urls) => { photos.current = urls; save(); }} />
        {/* Public vs private (audit p8): say who reads this, and offer the private way; the question goes along. */}
        <p className="mu xs" style={{ margin: 0 }}>👁 {t('Everyone on NovaFides can read this question and the answers.')} <Link href={`/ask${priv && `?${priv}`}`} prefetch={false}>{t('Need a private answer? Send a request to pros you choose')} →</Link></p>
        <button className="btn" style={{ alignSelf: 'flex-start' }}>{t('Post the question')}</button>
      </fieldset>
      {!early && <FormError error={state?.error} />}
    </form>
  );
}
