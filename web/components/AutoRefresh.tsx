'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { hasSignal } from '@/lib/signal';
/** Asks for the page's data again every `seconds` while the tab is in sight, and at once when somebody comes back to it later.
 *  Without a connection the page stays as it is (lib/signal). */
export default function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let here = true, asking = false, last = Date.now();
    const look = async () => {
      if (asking || document.visibilityState !== 'visible') return;
      asking = true; const ok = await hasSignal(); asking = false;
      if (here && ok) { last = Date.now(); router.refresh(); }
    };
    const back = () => { if (Date.now() - last > seconds * 1000) look(); };
    const t = setInterval(look, seconds * 1000); document.addEventListener('visibilitychange', back);
    return () => { here = false; clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [router, seconds]);
  return null;
}
