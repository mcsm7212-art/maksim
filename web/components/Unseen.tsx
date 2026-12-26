'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import FormError from './FormError';
import { useT } from './I18n';
import { UNSEEN } from '@/lib/drafts';

type Said = { error: string; /** the visit it is about */ to?: string };

/** The answer to a press whose form is no longer on the page (components/useAnswer.ts), or that the browser keeps nothing of what is typed
 *  (lib/drafts.ts), in a line at the foot of the screen until it is closed or another page is opened. A step of a visit that did not go
 *  through (components/Pressed.tsx) has a line of its own for that visit, which stays until it is closed or the visit is opened. */
export default function Unseen() {
  const t = useT(); const path = usePathname(); const [said, setSaid] = useState<Said[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail, x: Said = d && typeof d === 'object' ? (d as Said) : { error: String(d ?? '') };
      setSaid((was) => {
        const old = x.to ? was.find((y) => y.to === x.to)?.error : undefined; // two steps of one visit: both in its line, one after the other
        const rest = was.filter((y) => y.to !== x.to), error = old && x.error && !old.includes(x.error) ? `${old} ${x.error}` : old && x.error ? old : x.error;
        return error ? [...rest, { ...x, error }] : rest;
      });
    };
    window.addEventListener(UNSEEN, on); return () => window.removeEventListener(UNSEEN, on);
  }, []);
  useEffect(() => setSaid((s) => s.filter((x) => x.to && x.to !== path)), [path]);
  if (!said.length) return null;
  return <div className={said.length > 1 ? 'again many' : 'again'}>{said.map((x) => <div key={x.to ?? ''} className="again-one">
    <FormError error={x.error} className="" /> {x.to && <Link href={x.to}>{t('Open the visit')}</Link>} <button type="button" onClick={() => setSaid((s) => s.filter((y) => y !== x))}>{t('Close')}</button></div>)}</div>;
}
