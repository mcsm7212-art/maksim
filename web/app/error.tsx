'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useT } from '@/components/I18n';

// Shown instead of a blank "Application error" screen when a page fails to load.
export default function PageError({ error }: { error: Error & { digest?: string } }) {
  const t = useT();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <section className="sec pad"><div className="in" style={{ textAlign: 'center', padding: '80px 0' }}>
      <div className="eyebrow">{t('Error')}</div>
      <h1 className="pt">{t('This page did not load.')}</h1>
      <p className="mu">{t('Check your connection and try again. Your data is safe.')}</p>
      <p style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 }}>
        {/* the page is asked for again: Next.js' own reset() draws the same failed answer once more */}
        <button type="button" className="btn" onClick={() => location.reload()}>{t('Try again')}</button>
        <Link href="/" className="btn ghost">{t('Home')}</Link>
      </p>
    </div></section>
  );
}
