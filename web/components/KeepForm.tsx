'use client';
import { useEffect, useRef, useState } from 'react';
import { formPics, unsent } from '@/lib/drafts';
import { useT } from './I18n';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const keyOf = (id: string) => `nf_draft_${id}`;
/** What this page wrote down last, or found there when it was opened, by its key. */
const mine = new Map<string, string>();
/** Forgets the words of this page. Those that the same form in another tab has written there since have not been sent: they stay. */
const drop = (key: string) => { try { if (mine.has(key) && unsent.getItem(key) === mine.get(key)) unsent.removeItem(key); } catch { /* storage off */ } mine.delete(key); };
/** The forms on this page, by their key: what stands in one now is what was sent, and only what is typed after it is new. */
const bases = new Map<string, () => void>();
/** What was kept is forgotten: the form was sent. */
export const forgetKept = (id: string) => { drop(keyOf(id)); bases.get(keyOf(id))?.(); try { sessionStorage.removeItem(formPics(id)); } catch { /* storage off */ } };
/** (A box that must be ticked is a statement, "this pro really did this job for me": it is given anew.) */
const fields = (f: HTMLFormElement) => [...f.querySelectorAll<Field>('input[name], textarea[name], select[name]')].filter((x) => !['hidden', 'file', 'password'].includes(x.type) && !(x.type === 'checkbox' && x.required));
const isPick = (x: Field): x is HTMLInputElement => x.type === 'radio' || x.type === 'checkbox';
/** A box has a line of its own, also one that was unticked; of a group of buttons one is chosen. */
const nameOf = (x: Field) => (x.type === 'checkbox' ? `${x.name}=${x.value}` : x.name), valueOf = (x: Field) => (x.type === 'checkbox' ? ((x as HTMLInputElement).checked ? '1' : '') : x.value);

/** Keeps what is typed and picked in the form around it (a review, a report, an answer: words, stars, lists) in this browser until it is
 *  sent: a look at the chat, a reload or another language lost all of it. Forgotten on sign-out like every draft (lib/drafts); the form
 *  forgets it when it was sent (forgetKept). For the long profile forms: FormDraft. `say`: a form of settings, where words that come back
 *  could be taken for saved ones: a line says that they are not, and its fold stays as it is. */
export default function KeepForm({ id, say }: { id: string; say?: boolean }) {
  const at = useRef<HTMLSpanElement>(null); const t = useT(); const [back, setBack] = useState(false);
  // The default of a field that React holds (an address with its suggestions) follows every letter: such a field was changed when it was
  // touched here and says something else than at first.
  const first = useRef(new Map<Field, string>()), hand = useRef(new Set<Field>()), was = useRef('');
  useEffect(() => {
    const f = at.current?.closest('form'); if (!f) return; const key = keyOf(id);
    // (the same form is about another visit now: the words go along, and the form of before does not show them again after they were sent)
    if (was.current && was.current !== key) drop(was.current); was.current = key;
    const from = () => { hand.current.clear(); first.current = new Map(fields(f).map((x) => [x, x.value])); setBack(false); };
    if (!first.current.size) from(); bases.set(key, from);
    const other = (x: Field) => hand.current.has(x) && x.value !== first.current.get(x);
    /** Does the field say something else than the page put there? */
    const changed = (x: Field): boolean => {
      if (isPick(x)) return x.type === 'radio' ? x.checked && !x.defaultChecked : x.checked !== x.defaultChecked;
      if (!(x instanceof HTMLSelectElement)) return x.value !== x.defaultValue || other(x);
      const page = [...x.options].findIndex((o) => o.defaultSelected); return page >= 0 ? x.selectedIndex !== page : other(x) || (!first.current.has(x) && x.selectedIndex > 0);
    };
    let kept: Record<string, string> = {}; try { const raw = unsent.getItem(key); if (raw) mine.set(key, raw); kept = (JSON.parse(raw ?? '{}') as Record<string, string> | null) ?? {}; } catch { /* none */ }
    const said = () => Object.fromEntries(fields(f).filter(changed).map((x) => [nameOf(x), valueOf(x)])), early = said(); // (typed before the page's script was there)
    for (const x of fields(f)) {
      const v = kept[nameOf(x)]; if (typeof v !== 'string' || changed(x)) continue; // (typed before the page's script was there: that stays)
      if (isPick(x)) { if (x.type === 'radio' ? x.value !== v || x.checked : x.checked === (v === '1')) continue; x.click(); }
      else {
        if (x.value === v || (x instanceof HTMLSelectElement && ![...x.options].some((o) => o.value === v))) continue; hand.current.add(x);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), 'value')?.set?.call(x, v); x.dispatchEvent(new Event(x instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      }
      setBack(true); if (!say) for (let d = x.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; // its fold is open: the words are there to see
    }
    const write = (now: Record<string, string>) => { const text = JSON.stringify(now); try {
      if (text === mine.get(key) && unsent.getItem(key) !== null) return; // nothing new here (a press on the button takes the focus from the field, which says "changed"): another tab may have written since
      unsent.setItem(key, text); mine.set(key, text); } catch { /* storage off */ } };
    const save = () => { const now = said(); if (Object.keys(now).length) write(now); else drop(key); };
    if (Object.keys(early).length) write({ ...kept, ...early }); // kept from now on, not from the next letter on (a star that is put back just now is not seen in the form yet)
    const touched = (e: Event) => { hand.current.add(e.target as Field); save(); };
    f.addEventListener('input', touched); f.addEventListener('change', touched);
    return () => { f.removeEventListener('input', touched); f.removeEventListener('change', touched); if (bases.get(key) === from) bases.delete(key); };
  }, [id, say]);
  return <><span ref={at} hidden />{say && back && <span className="mu xs kept-back" role="status">{t('Not saved yet: your unsaved text is back.')}</span>}</>;
}
