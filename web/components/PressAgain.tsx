'use client';
import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { AGAIN } from '@/lib/again';
import { useT } from './I18n';

/** After a sign-in in the middle of something (?again=save): a line that says to press once more, beside the button itself
 *  (it is brought into view and gets the focus). The word leaves the address, so a reload or a shared link does not say it again. */
export default function PressAgain() {
  const t = useT(); const path = usePathname(); const what = useSearchParams().get('again') ?? '';
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!Object.hasOwn(AGAIN, what)) return;
    setSaid(what);
    const u = new URL(location.href); u.searchParams.delete('again');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    const b = [...document.querySelectorAll<HTMLElement>(`[data-again="${what}"]`)].find((e) => e.offsetParent !== null);
    b?.scrollIntoView({ block: 'center' }); b?.focus({ preventScroll: true });
  }, [what]);
  useEffect(() => setSaid((s) => (what ? s : null)), [path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!said) return null;
  return <div className="again" role="status"><span>{t(AGAIN[said])}</span> <button type="button" onClick={() => setSaid(null)}>{t('Close')}</button></div>;
}
