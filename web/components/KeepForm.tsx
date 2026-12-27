'use client';
import { useEffect, useRef, useState } from 'react';
import { onCameIn, unsent } from '@/lib/drafts';
import { byBack, EARLY, given, isPick, wrote, type Field } from '@/lib/fields';
import { bases, cameBack, drop, dropWords, firstOf, forgetKept, forgetPress, inTab, keepTab, keyOf, mine, ours, PRESSED_BEFORE, sends, settled, stillOpen, wentOut } from '@/lib/kept-words';
import { useT } from './I18n';

export { forgetKept } from '@/lib/kept-words';
/** (A box that must be ticked is a statement, "this pro really did this job for me": it is given anew.) */
const fields = (f: HTMLFormElement) => [...f.querySelectorAll<Field>('input[name], textarea[name], select[name]')].filter((x) => !['hidden', 'file', 'password'].includes(x.type) && !(x.type === 'checkbox' && x.required));
/** A box has a line of its own, also one that was unticked; of a group of buttons one is chosen. */
const nameOf = (x: Field) => (x.type === 'checkbox' ? `${x.name}=${x.value}` : x.name), valueOf = (x: Field) => (x.type === 'checkbox' ? ((x as HTMLInputElement).checked ? '1' : '') : x.value);

/** Keeps what is typed and picked in the form around it (a review, a report, an answer: words, stars, lists) in this browser until it is
 *  sent: a look at the chat, a reload or another language lost all of it. Forgotten on sign-out like every draft (lib/drafts); the form
 *  forgets it when it was sent (forgetKept). A press whose answer never came is told about here (lib/kept-words). The words of a form with photos stay with
 *  the photos of this tab: another tab with the same form does not change them. For the long profile forms: FormDraft. `say`: a form of settings, where words that come back
 *  could be taken for saved ones: a line says that they are not, and its fold stays as it is; and words that were saved do not come back (lib/kept-words stillOpen). */
export default function KeepForm({ id, say }: { id: string; say?: boolean }) {
  const at = useRef<HTMLSpanElement>(null); const t = useT(); const [back, setBack] = useState(false), [before, setBefore] = useState(false);
  // The default of a field that React holds (an address with its suggestions) follows every letter: such a field was changed when it was
  // touched here and says something else than at first.
  const first = useRef(new Map<Field, string>()), hand = useRef(new Set<Field>()), was = useRef('');
  useEffect(() => {
    const f = at.current?.closest('form'); if (!f) return; const key = keyOf(id);
    // (the same form is about another visit now: the words go along, and the form of before does not show them again after they were sent)
    if (was.current && was.current !== id) dropWords(was.current); was.current = id;
    const from = () => { hand.current.clear(); first.current = new Map(fields(f).map((x) => [x, x.value])); };
    if (!first.current.size) from();
    // Sent (forgetKept). By the press of an earlier page of this form, whose answer comes only now: the words that came back here are those that went out, and
    // only what was changed since is still to be sent.
    let pressed = false, typed = false; const waits = !say && Boolean(firstOf(id)); setBefore(waits);
    const sent = () => { setBefore(false); if (waits && !pressed) { if (typed) { save(); return; } f.reset(); } from(); setBack(false); }; bases.set(key, sent);
    const other = (x: Field) => hand.current.has(x) && x.value !== first.current.get(x);
    /** Does the field say something else than the page put there? */
    const changed = (x: Field): boolean => {
      if (isPick(x)) return x.type === 'radio' ? x.checked && !x.defaultChecked : x.checked !== x.defaultChecked;
      if (!(x instanceof HTMLSelectElement)) return x.value !== given(x) || other(x);
      const page = [...x.options].findIndex((o) => o.defaultSelected); return page >= 0 ? x.selectedIndex !== page : other(x) || (!first.current.has(x) && x.selectedIndex > 0);
    };
    /** What the page itself had put there. */
    const paged = (x: Field): string => (isPick(x) || (x instanceof HTMLSelectElement && [...x.options].some((o) => o.defaultSelected)) ? wrote(x)
      : x instanceof HTMLSelectElement || (hand.current.has(x) && x.value === given(x)) ? first.current.get(x) ?? '' : given(x));
    const withPics = Boolean(f.querySelector('input[type=file]')), tab = withPics ? inTab(id) : null;
    // `apart`: the words that the browser keeps are another tab's. Those of this tab stay with its photos, and nothing goes over the other ones until somebody types here again.
    let apart = false, kept: Record<string, string> = {}; try { const raw = unsent.getItem(key); apart = Boolean(raw && !ours(raw, tab)); if (raw && !apart) mine.set(key, raw); kept = tab?.w ?? (JSON.parse(raw ?? '{}') as Record<string, string> | null) ?? {}; } catch { /* none */ }
    const said = () => Object.fromEntries(fields(f).filter(changed).map((x) => [nameOf(x), valueOf(x)])), early = said(); // (typed before the page's script was there, or put back by the browser)
    const show = (x: Field) => { if (!say) for (let d = x.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; }; // its fold is open: the words are there to see
    const write = (now: Record<string, string>) => { const text = JSON.stringify(now); try {
      if (text === mine.get(key) && unsent.getItem(key) !== null) return; // nothing new here (a press on the button takes the focus from the field, which says "changed"): another tab may have written since
      unsent.setItem(key, text); mine.set(key, text); } catch { /* storage off */ } };
    const page = new Map(fields(f).map((x) => [nameOf(x), paged(x)])), out = say ? wentOut(key) : null, open = stillOpen(kept, (k) => page.get(k), out);
    if (Object.keys(open).length < Object.keys(kept).length) { kept = open; if (!apart) { if (Object.keys(kept).length) write(kept); else drop(key); } }
    if (out && settled((k) => page.get(k), out)) cameBack(key);
    fields(f).filter(changed).forEach(show);
    for (const x of fields(f)) {
      const v = kept[nameOf(x)]; if (typeof v !== 'string' || changed(x)) continue; // (typed before the page's script was there: that stays)
      if (isPick(x)) { if (x.type === 'radio' ? x.value !== v || x.checked : x.checked === (v === '1')) continue; x.click(); }
      else {
        if (x.value === v || (x instanceof HTMLSelectElement && ![...x.options].some((o) => o.value === v))) continue; hand.current.add(x);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), 'value')?.set?.call(x, v); x.dispatchEvent(new Event(x instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      }
      setBack(true); show(x);
    }
    const save = () => { const now = said(); if (!apart) { if (Object.keys(now).length) write(now); else drop(key); } if (withPics) keepTab(id, now); };
    if (Object.keys(early).length && byBack()) setBack(true); else if (Object.keys(early).length) apart = false; // (typed before the page's script was there: now)
    if (Object.keys(early).length && !apart) write({ ...kept, ...early }); // kept from now on, not from the next letter on (a star that is put back just now is not seen in the form yet)
    // (`EARLY`: not typed now. The browser has put it back after "Back", or it was typed before the page's script was there: components/EarlyWords)
    const touched = (e: Event) => { const x = e.target as Field; if ((e as CustomEvent).detail !== EARLY) { typed = true; apart = false; } else { show(x); if (byBack()) setBack(true); } hand.current.add(x); save(); };
    const went = () => { pressed = true; setBefore(false); if (say) sends(key, { f: Object.fromEntries(fields(f).filter(changed).map((x) => [nameOf(x), [paged(x), valueOf(x)]])) }); };
    // (what came back now is told to the fields one after another, and what the form says stands in it only then)
    const soon = withPics ? setTimeout(() => keepTab(id, said()), 0) : undefined, off = withPics ? onCameIn(() => keepTab(id, said())) : undefined;
    f.addEventListener('input', touched); f.addEventListener('change', touched); f.addEventListener('submit', went);
    return () => { clearTimeout(soon); off?.(); f.removeEventListener('input', touched); f.removeEventListener('change', touched); f.removeEventListener('submit', went); if (bases.get(key) === sent) bases.delete(key); };
  }, [id, say]);
  const over = () => { at.current?.closest('form')?.reset(); forgetPress(id); forgetKept(id); };
  return <><span ref={at} hidden />
    {before && <div className="note xs draft-note kept-back" role="status">↺ {t(PRESSED_BEFORE)} <button type="button" className="linkbtn xs" onClick={over}>{t('Start over')}</button></div>}
    {say && back && <span className="mu xs kept-back" role="status">{t('Not saved yet: your unsaved text is back.')}</span>}</>;
}
