'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useT } from './I18n';

const LIST = /^\/(search|compare|online|services|near)(\/|$|\?)/;

/**
 * Top of a pro page (audit p11, navigation check 19/23): coming from a list of pros, go back to the same list with
 * its filters and scroll (history.back keeps both). Links inside the site do not change document.referrer, so the
 * previous page comes from RouteMemory. Opened directly, offer other pros of this trade instead.
 */
export default function BackToResults({ fallback }: { fallback: string }) {
  const t = useT();
  const [list, setList] = useState('');
  useEffect(() => {
    let prev = '';
    try {
      // RouteMemory may record this page before or after this effect runs: if it has not yet, nf_cur is the page before.
      const here = location.pathname + location.search; const cur = sessionStorage.getItem('nf_cur') ?? '';
      prev = cur === here ? (sessionStorage.getItem('nf_prev') ?? '') : cur;
    } catch { /* storage blocked */ }
    if (!LIST.test(prev)) {
      try { const r = new URL(document.referrer); if (r.origin === location.origin) prev = r.pathname + r.search; } catch { /* no referrer */ }
    }
    if (LIST.test(prev) && history.length > 1) setList(prev);
  }, []);
  return list
    ? <a className="backlink" href={list} onClick={(e) => { e.preventDefault(); history.back(); }}>← {t('Back to results')}</a>
    : <Link className="backlink" href={fallback}>{t('Find other pros')} →</Link>;
}
