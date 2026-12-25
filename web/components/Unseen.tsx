'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import FormError from './FormError';
import { useT } from './I18n';
import { UNSEEN } from './useAnswer';

/** The answer to a press whose form is no longer on the page (components/useAnswer.ts), in a line at the foot of the screen until
 *  it is closed or another page is opened. */
export default function Unseen() {
  const t = useT(); const path = usePathname(); const [error, setError] = useState('');
  useEffect(() => { const on = (e: Event) => setError(String((e as CustomEvent).detail ?? '')); window.addEventListener(UNSEEN, on); return () => window.removeEventListener(UNSEEN, on); }, []);
  useEffect(() => setError(''), [path]);
  if (!error) return null;
  return <div className="again"><FormError error={error} className="" /> <button type="button" onClick={() => setError('')}>{t('Close')}</button></div>;
}
