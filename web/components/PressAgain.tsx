'use client';
import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { AGAIN } from '@/lib/again';
import { dropWords } from '@/lib/clean-address';
import FootLine from './FootLine';
import { useT } from './I18n';

/** After a sign-in in the middle of something (?again=save): a line that says to press once more, beside the button itself
 *  (it is brought into view and gets the focus). The word leaves the address, so a reload or a shared link does not say it again; and
 *  the line goes when the button is pressed: whoever obeyed it a second time would take the press back. */
export default function PressAgain() {
  const t = useT(); const path = usePathname(); const what = useSearchParams().get('again') ?? '';
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!Object.prototype.hasOwnProperty.call(AGAIN, what)) return;
    setSaid(what);
    const b = [...document.querySelectorAll<HTMLElement>(`[data-again="${what}"]`)].find((e) => e.offsetParent !== null);
    b?.scrollIntoView({ block: 'center' }); b?.focus({ preventScroll: true });
    return dropWords(['again']);
  }, [what]);
  useEffect(() => setSaid((s) => (what ? s : null)), [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!said) return; const it = `[data-again="${said}"]`;
    const pressed = (e: Event) => { const x = e.target as Element; if (e.type === 'submit' ? x.matches(it) || x.querySelector(it) : x.closest(`button${it}`)) setSaid(null); };
    document.addEventListener('click', pressed, true); document.addEventListener('submit', pressed, true);
    return () => { document.removeEventListener('click', pressed, true); document.removeEventListener('submit', pressed, true); };
  }, [said]);
  if (!said) return null;
  return <FootLine role="status"><span>{t(AGAIN[said])}</span> <button type="button" onClick={() => setSaid(null)}>{t('Close')}</button></FootLine>;
}
