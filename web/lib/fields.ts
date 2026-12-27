/** The fields of a page as the browser holds them: what the page itself wrote into them, and what has come to stand there since (components/DraftOwner,
 *  EarlyWords, KeepForm, FormDraft, app/book/BookForm). */
export type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Text = HTMLInputElement | HTMLTextAreaElement;
export const isPick = (x: Field): x is HTMLInputElement => x.type === 'radio' || x.type === 'checkbox';
export const isText = (x: Field): x is Text => !(x instanceof HTMLSelectElement) && !isPick(x) && !['hidden', 'file', 'submit', 'button', 'reset', 'image', 'range', 'color'].includes(x.type);

const opened = () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? '';
/** The whole page came by the browser's Back or Forward: the browser itself puts into its fields what stood there when the page was left. */
export const byBack = () => opened() === 'back_forward';
/** (Or it was loaded again: some browsers put words back then as well.) */
export const reopened = () => byBack() || opened() === 'reload';

/** What the page wrote into a text field, the way the field says it back: a line break is one sign in a box, and none in a line; a colour is in small letters. */
export const given = (x: Text) => (x instanceof HTMLTextAreaElement ? x.defaultValue.replace(/\r\n?/g, '\n') : x.type === 'color' ? x.defaultValue.toLowerCase() : x.defaultValue.replace(/[\r\n]/g, ''));
const choice = (x: HTMLSelectElement) => { const all = [...x.options], n = all.findIndex((o) => o.defaultSelected); return n >= 0 ? n : all.findIndex((o) => !o.disabled); };
/** Does a field say something else than the page wrote into it? (Of a group of buttons: the one that is chosen instead.) */
export const moved = (x: Field): boolean => (x instanceof HTMLSelectElement ? !x.multiple && x.selectedIndex !== choice(x)
  : isPick(x) ? (x.type === 'radio' ? x.checked && !x.defaultChecked : x.checked !== x.defaultChecked) : isText(x) && x.value !== given(x));

/** What the page wrote into a field, said the way a draft keeps it (components/KeepForm): a tick "1" or "", of a group of buttons the chosen one. */
export function wrote(x: Field): string {
  if (x instanceof HTMLSelectElement) return x.options[choice(x)]?.value ?? '';
  if (x.type === 'radio') return [...(x.form?.elements ?? [x])].find((y): y is HTMLInputElement => y instanceof HTMLInputElement && y.type === 'radio' && y.name === x.name && y.defaultChecked)?.value ?? '';
  return isPick(x) ? (x.defaultChecked ? '1' : '') : given(x);
}

/** The ticks and the lists of the page say again what the page wrote; with `words`, all its fields do. */
export function asWritten(words: boolean) {
  for (const x of document.querySelectorAll<Field>('input, textarea, select')) {
    if (x instanceof HTMLSelectElement) { if (moved(x)) x.selectedIndex = choice(x); }
    else if (isPick(x)) { if (x.checked !== x.defaultChecked) x.checked = x.defaultChecked; }
    else if (words && x.type === 'file') { if (x.value) x.value = ''; }
    else if (words && isText(x) && moved(x)) x.value = given(x);
  }
}

// React writes down beside each field what it last knew of it, and hears only of a field that says something else than that.
type Tracked = Field & { _valueTracker?: { getValue(): string; setValue(v: string): void } | null };
/** What React last knew of a field, when the browser has changed it since without a word. Else null. */
const lost = (x: Field): string | null => { const k = (x as Tracked)._valueTracker, now = k?.getValue(); return now === undefined || now === (isPick(x) ? String(x.checked) : x.value) ? null : now; };
/** Past React, which hears of it by `tell`. */
const write = (x: Field, v: string | boolean) => {
  const proto = x instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : x instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, typeof v === 'boolean' ? 'checked' : 'value')?.set?.call(x, v);
};
/** What was typed into the boxes of the page before its script was there (the head of app/layout.tsx listens from the first moment on). React writes the page's own text into a filled
 *  box once more when it takes the page over: the intro of a profile with a sentence added on a slow line stood there as before. The words are put back, past React, before any form
 *  looks at its fields (components/DraftOwner); then they are words typed early like those of every other field (components/EarlyWords). */
export function putTyped() {
  const w = window as { __nfT?: Map<HTMLTextAreaElement, string> | false }, all = w.__nfT; w.__nfT = false;
  if (all) for (const [x, v] of all) if (x.isConnected && x.value !== v && x.value === given(x)) write(x, v);
}
/** Stands in the events of `tell`: what they are about was typed, or put back, before (`detail`). */
export const EARLY = 'early';
/** React, and the form around the field, hear of what stands in it as if it were typed now. */
function tell(x: Field) {
  const k = (x as Tracked)._valueTracker, say = (name: string) => x.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: EARLY }));
  if (x instanceof HTMLSelectElement) say('change'); else if (isPick(x)) { k?.setValue(String(!x.checked)); say('click'); } else { k?.setValue(given(x)); say('input'); }
}
/** One after the other, each with the page drawn anew in between: a part of the page that has not heard yet may write its own words over the field meanwhile. */
export async function tellAll(list: Field[]) {
  for (const [x, v] of list.map((x) => [x, isPick(x) ? x.checked : x.value] as const)) {
    if (!x.isConnected) continue;
    if (!moved(x)) write(x, v); else if ((isPick(x) ? x.checked : x.value) !== v) continue; // (typed on meanwhile)
    tell(x); await new Promise((ok) => { setTimeout(ok, 0); });
  }
}
/** What the browser changes in the fields after Back when the page has come alive already (Chromium puts the words of before back a moment after the
 *  document was read to its end, without a word to the page). The words count, as if they were typed now; a tick and a list do not: what was chosen
 *  comes back with the draft of its form; nor does what the page itself keeps out of sight (the price it named, the key of a send). `old`: they are the words of somebody who has left (lib/drafts oldWords): nothing of it stays. */
export function afterBack(old: boolean) {
  const lists = new Map([...document.querySelectorAll('select')].map((x) => [x, x.selectedIndex])), chose = (e: Event) => { lists.delete(e.target as HTMLSelectElement); };
  const look = () => {
    const words: Field[] = [];
    for (const x of document.querySelectorAll<Field>('input, textarea')) {
      const was = lost(x); if (was === null) continue;
      if (isPick(x)) x.checked = was === 'true'; else if (old || x.type === 'hidden') x.value = was; else if (isText(x) && x.getAttribute('role') !== 'combobox') words.push(x);
    }
    if (old) for (const [x, n] of lists) if (x.isConnected && x.selectedIndex !== n) x.selectedIndex = n;
    void tellAll(words);
  };
  const soon = () => setTimeout(look, 0); document.addEventListener('change', chose, true); soon();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', soon, { once: true });
  if (document.readyState === 'complete') { setTimeout(() => document.removeEventListener('change', chose, true), 50); return; }
  window.addEventListener('load', () => { soon(); setTimeout(() => document.removeEventListener('change', chose, true), 50); }, { once: true });
}
