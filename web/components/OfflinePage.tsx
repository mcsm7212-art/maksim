'use client';
import { useEffect } from 'react';

/** Registers /sw.js, which shows a clear "No connection" page when a page cannot load for lack of signal. */
export default function OfflinePage() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const go = () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* not supported here: the browser error stays */ }); };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  }, []);
  return null;
}
