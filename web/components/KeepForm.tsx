'use client';
import { useEffect, useRef } from 'react';
import { unsent } from '@/lib/drafts';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const keyOf = (id: string) => `nf_draft_${id}`;
/** What this page wrote down last, or found there when it was opened, by its key. */
const mine = new Map<string, string>();
/** Forgets the words of this page. Those that the same form in another tab has written there since have not been sent: they stay. */
const drop = (key: string) => { try { if (mine.has(key) && unsent.getItem(key) === mine.get(key)) unsent.removeItem(key); } catch { /* storage off */ } mine.delete(key); };
/** What was kept is forgotten: the form was sent. */
export const forgetKept = (id: string) => drop(keyOf(id));
const fields = (f: HTMLFormElement) => [...f.querySelectorAll<Field>('input[name], textarea[name], select[name]')].filter((x) => !['hidden', 'file', 'password'].includes(x.type));
const isPick = (x: Field): x is HTMLInputElement => x.type === 'radio' || x.type === 'checkbox';
/** Does the field say something else than the page put there? */
const changed = (x: Field): boolean => (x instanceof HTMLSelectElement ? x.selectedIndex !== Math.max(0, [...x.options].findIndex((o) => o.defaultSelected))
  : isPick(x) ? x.checked && !x.defaultChecked : x.value !== x.defaultValue);

/** Keeps what is typed and picked in the form around it (a review, a report, an answer: words, stars, lists) in this browser until it is
 *  sent: a look at the chat, a reload or another language lost all of it. Forgotten on sign-out like every draft (lib/drafts); the form
 *  forgets it when it was sent (forgetKept). For the long profile forms: FormDraft. */
export default function KeepForm({ id }: { id: string }) {
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const f = at.current?.closest('form'); if (!f) return; const key = keyOf(id);
    let kept: Record<string, string> = {}; try { const raw = unsent.getItem(key); if (raw) mine.set(key, raw); kept = (JSON.parse(raw ?? '{}') as Record<string, string> | null) ?? {}; } catch { /* none */ }
    const said = () => Object.fromEntries(fields(f).filter(changed).map((x) => [x.name, x.value])), early = said(); // (typed before the page's script was there)
    for (const x of fields(f)) {
      const v = kept[x.name]; if (typeof v !== 'string' || changed(x)) continue; // (typed before the page's script was there: that stays)
      if (isPick(x)) { if (x.value !== v || x.checked) continue; x.click(); }
      else {
        if (x.value === v || (x instanceof HTMLSelectElement && ![...x.options].some((o) => o.value === v))) continue;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), 'value')?.set?.call(x, v); x.dispatchEvent(new Event(x instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      }
      for (let d = x.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; // its fold is open: the words are there to see
    }
    const write = (now: Record<string, string>) => { const text = JSON.stringify(now); try {
      if (text === mine.get(key) && unsent.getItem(key) !== null) return; // nothing new here (a press on the button takes the focus from the field, which says "changed"): another tab may have written since
      unsent.setItem(key, text); mine.set(key, text); } catch { /* storage off */ } };
    const save = () => { const now = said(); if (Object.keys(now).length) write(now); else drop(key); };
    if (Object.keys(early).length) write({ ...kept, ...early }); // kept from now on, not from the next letter on (a star that is put back just now is not seen in the form yet)
    f.addEventListener('input', save); f.addEventListener('change', save);
    return () => { f.removeEventListener('input', save); f.removeEventListener('change', save); };
  }, [id]);
  return <span ref={at} hidden />;
}
