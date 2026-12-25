'use client';
import { useState } from 'react';
import { useT } from './I18n';

/** Share a pro with a neighbor: the phone's share sheet, or copy the link. */
export default function ShareLink({ url, title }: { url: string; title: string }) {
  const t = useT(); const [done, setDone] = useState(false); const [blocked, setBlocked] = useState('');
  const share = async () => {
    const full = new URL(url, location.origin).toString();
    try { if (navigator.share) await navigator.share({ title, url: full }); else { await navigator.clipboard.writeText(full); setDone(true); } }
    catch (e) { if ((e as Error)?.name !== 'AbortError') setBlocked(full); } // (closing the share sheet is no error; a browser inside another app often blocks copying)
  };
  return <><button type="button" className="btn ghost sm" onClick={share}>{done ? `✓ ${t('Link copied')}` : `↗ ${t('Share this pro')}`}</button>
    <span className={blocked ? 'mu xs' : 'sr-only'} role="status" style={blocked ? { overflowWrap: 'anywhere' } : undefined}>{done ? t('Link copied') : blocked && `${t('This browser does not let the site copy. Press and hold the link:')} ${blocked}`}</span></>;
}
