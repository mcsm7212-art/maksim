'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useT } from '@/components/I18n';

// Shown instead of a blank "Application error" screen when a page fails to load.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <section className="sec pad"><div className="in" style={{ textAlign: 'center', padding: '80px 0' }}>
      <div className="eyebrow">{t('Error')}</div>
      <h1 className="pt">{t('This page did not load.')}</h1>
      <p className="mu">{t('Check your connection and try again. Your data is safe.')}</p>
      <p style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 }}>
        <button type="button" className="btn" onClick={() => reset()}>{t('Try again')}</button>
        <Link href="/" className="btn ghost">{t('Home')}</Link>
      </p>
    </div></section>
  );
}
