'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import FootLine from './FootLine';
import FormError from './FormError';
import { useLang, useT } from './I18n';
import { UNSEEN } from '@/lib/drafts';
import { OLD_PAGE } from '@/lib/keep-page';
import { sentAt } from '@/lib/time';

type Said = { error: string; /** the visit it is about */ to?: string; /** it is not theirs any more: there is nothing to open */ gone?: boolean };

/** The answer to a press whose form is no longer on the page (components/useAnswer.ts), or that the browser keeps nothing of what is typed
 *  (lib/drafts.ts), in a line at the foot of the screen until it is closed or another page is opened. A step of a visit that did not go
 *  through (components/Pressed.tsx) has a line of its own for that visit, which stays until it is closed or the visit is opened. And a page
 *  that has not been renewed for a while (lib/keep-page.ts) says from when it is, until it is renewed. */
export default function Unseen() {
  const t = useT(), lang = useLang(); const path = usePathname(); const [said, setSaid] = useState<Said[]>([]);
  const [old, setOld] = useState<number | null>(null), shut = useRef(false); // (closed: not once more until the page has been renewed)
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault(); // (heard: lib/drafts put)
      const d = (e as CustomEvent).detail, x: Said = d && typeof d === 'object' ? (d as Said) : { error: String(d ?? '') };
      setSaid((was) => {
        const old = x.to ? was.find((y) => y.to === x.to)?.error : undefined; // two steps of one visit: both in its line, one after the other
        const rest = was.filter((y) => y.to !== x.to), error = old && x.error && !old.includes(x.error) ? `${old} ${x.error}` : old && x.error ? old : x.error;
        return error ? [...rest, { ...x, error }] : rest;
      });
    };
    const stands = (e: Event) => { const since = (e as CustomEvent<number | null>).detail; if (since === null) shut.current = false; setOld(shut.current ? null : since); };
    window.addEventListener(UNSEEN, on); window.addEventListener(OLD_PAGE, stands);
    return () => { window.removeEventListener(UNSEEN, on); window.removeEventListener(OLD_PAGE, stands); };
  }, []);
  useEffect(() => setSaid((s) => s.filter((x) => x.to && x.to !== path)), [path]);
  if (!said.length && old === null) return null;
  return <FootLine className={said.length > (old === null ? 1 : 0) ? 'again many' : 'again'}>{said.map((x) => <div key={x.to ?? ''} className="again-one">
    <FormError error={x.error} className="" /> {x.to && !x.gone && <Link href={x.to}>{t('Open the visit')}</Link>} <button type="button" onClick={() => setSaid((s) => s.filter((y) => y !== x))}>{t('Close')}</button></div>)}
    {old !== null && <div className="again-one"><span role="status">{old ? t('The site does not answer now. This page is from {time}, and something may have changed since.', { time: sentAt(new Date(old).toISOString(), lang) }) : t('The site does not answer now. Something on this page may have changed.')}</span>
      <button type="button" onClick={() => { shut.current = true; setOld(null); }}>{t('Close')}</button></div>}</FootLine>;
}
