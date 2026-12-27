'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { notEnglish, READS_ENGLISH } from '@/lib/clean-words';
import { OPEN_SAY, openProblems, type OpenProblem } from '@/lib/open-text';
import { useT } from './I18n';

type Field = HTMLInputElement | HTMLTextAreaElement;
/** Stands in a form whose words other people will read, right under its fields. While the person types it says what to take
 *  out (rude words, a phone, an email, a street address), and the form does not go until it is out; the server and the
 *  database look by the same rules again (lib/open-text.ts, migration 0094). The short rules with a link stand here too: at
 *  once, or, in the one-line forms under every post (`quiet`), from the first touch. */
export default function OpenText({ names = 'body', say = 'Other people read this: be kind, no phones, emails or street addresses.', quiet, english }: { /** the fields to look at, with spaces between */ names?: string; say?: string; quiet?: boolean;
  /** a pro writes for all clients here: words in another language get a line about that (not when the form says "friends only") */ english?: boolean }) {
  // (the rules open in a tab of their own: what is typed here, and the picked photos, stay)
  const t = useT(); const id = useId(); const box = useRef<HTMLDivElement>(null);
  const [bad, setBad] = useState<OpenProblem | null>(null); const [seen, setSeen] = useState(!quiet), [other, setOther] = useState(false);
  useEffect(() => {
    const form = box.current?.closest('form'); if (!form) return;
    const fields = () => names.split(' ').map((n) => form.elements.namedItem(n)).filter((x): x is Field => x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement);
    let timer: ReturnType<typeof setTimeout> | undefined;
    // `later`: the line under the field waits a moment. Leaving a field is often the tap on the button: a line that comes or
    // goes right then moves the button from under the finger, and the tap is lost.
    const look = (later = 0) => {
      clearTimeout(timer); let first: OpenProblem | null = null;
      for (const el of fields()) {
        const p = openProblems(el.value)[0] ?? null; first ??= p;
        el.setCustomValidity(p ? t(OPEN_SAY[p]) : '');
        if (p) { el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', id); }
        else if (el.getAttribute('aria-describedby') === id) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
      }
      const own = english && new FormData(form).get('audience') !== 'friends' && fields().some((el) => notEnglish(el.value));
      const tell = () => { setBad(first); setOther(Boolean(own)); };
      if (later) timer = setTimeout(tell, later); else tell();
    };
    const mine = (e: Event) => fields().includes(e.target as Field) || (e.target as Field).name === 'audience';
    const typed = (e: Event) => { if (!mine(e)) return; (e.target as Field).setCustomValidity(''); clearTimeout(timer); timer = setTimeout(() => look(), 400); };
    const left = (e: Event) => { if (mine(e)) look(300); };
    const cleared = () => { clearTimeout(timer); timer = setTimeout(() => look(), 0); };
    const touched = (e: Event) => { if (mine(e)) setSeen(true); }; // (not at the press on the button: it would move away from under the finger)
    form.addEventListener('input', typed); form.addEventListener('focusout', left); form.addEventListener('reset', cleared); form.addEventListener('focusin', touched);
    look(); // words that came with the page (a question brought from the search, a kept draft)
    return () => { clearTimeout(timer); form.removeEventListener('input', typed); form.removeEventListener('focusout', left); form.removeEventListener('reset', cleared); form.removeEventListener('focusin', touched); };
  }, [names, t, id, english]);
  return (
    <div ref={box} className="open-say">
      <span id={id} role="status" className="err sm">{bad && t(OPEN_SAY[bad])}</span>
      {other && <span role="status" className="note sm">{t(READS_ENGLISH)}</span>}
      {seen && <span className="mu xs">{t(say)} <Link href="/rules#community" prefetch={false} target="_blank">{t('Short rules')} ↗</Link></span>}
    </div>
  );
}
