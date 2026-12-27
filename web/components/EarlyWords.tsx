'use client';
import { useEffect } from 'react';
import { oldWords } from '@/lib/drafts';
import { afterBack, byBack, isText, moved, tellAll, type Field } from '@/lib/fields';

let over = false;
/** On a slow line people type and tick before the script of the page is there. The browser keeps that, but the page does not know of it: the next letter in
 *  another field wiped it, or the page sent the field as it was empty. So right after the page has come alive, every field that says something else than
 *  the page wrote into it is told to the page, as if it were typed now. After "Back" the browser puts the words of before back in the same silent way (a
 *  moment later sometimes: lib/fields afterBack); ticks and lists do not count then: a switch that saves at once must not be pressed by the page. Fields with
 *  proposals look by themselves (components/AddressInput, SearchBox), and forms that only open an address (a day, a filter) stay as they are. Placed
 *  after the page in the layout: what the parts of the page put back themselves is there by then. */
export default function EarlyWords() {
  useEffect(() => {
    if (over) return; over = true; const back = byBack();
    void tellAll([...document.querySelectorAll<Field>('main input, main textarea, main select')]
      .filter((x) => moved(x) && (isText(x) || !back) && !x.matches(':disabled, [role=combobox]') && x.form?.getAttribute('method')?.toLowerCase() !== 'get'));
    if (back) afterBack(oldWords());
  }, []);
  return null;
}
