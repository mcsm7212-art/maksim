'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useT } from './I18n';

/**
 * Top of a pro page (audit p11): coming from the search, go back to the same list with its scroll and filters
 * (history.back keeps both). Opened directly, offer other pros of this trade instead.
 */
export default function BackToResults({ fallback }: { fallback: string }) {
  const t = useT();
  const [fromSearch, setFromSearch] = useState(false);
  useEffect(() => {
    try { const r = new URL(document.referrer); setFromSearch(r.origin === location.origin && /^\/(search|compare|online|services|near)(\/|$)/.test(r.pathname) && history.length > 1); } catch { /* no referrer */ }
  }, []);
  return fromSearch
    ? <button type="button" className="backlink" onClick={() => history.back()}>← {t('Back to results')}</button>
    : <Link className="backlink" href={fallback}>{t('Find other pros')} →</Link>;
}
