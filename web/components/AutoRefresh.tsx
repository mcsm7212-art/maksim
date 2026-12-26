'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { MISSED } from '@/lib/keep-page';
import { hasSignal } from '@/lib/signal';

const BACK_MS = 5000, CALM_MS = 120e3;
/** Asks for the page's data again every `seconds` while the tab is in sight (0: not by itself), and at once when somebody comes back to
 *  it. Without a connection the page stays as it is (lib/signal; lib/keep-page asks again and says so), and not while something that was pressed is on its way: Next.js does one
 *  after the other, and a refresh that waited behind a press fails with it, which takes the whole page away. `calm`: not while something is
 *  being typed or picked there: a form that has nothing to do any more would go from under the fingers. */
export default function AutoRefresh({ seconds = 30, calm }: { seconds?: number; calm?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let here = true, asking = false, last = Date.now(), typed = 0;
    const busy = () => (calm && Date.now() - typed < CALM_MS) || Boolean(document.querySelector('[aria-busy="true"]'));
    const look = async () => {
      if (asking || document.visibilityState !== 'visible' || busy()) return;
      asking = true; const ok = await hasSignal(); asking = false;
      if (here && !ok) window.dispatchEvent(new Event(MISSED)); else if (here && !busy()) { last = Date.now(); router.refresh(); }
    };
    const back = () => { if (Date.now() - last > BACK_MS) void look(); };
    const shown = (e: PageTransitionEvent) => { if (e.persisted) back(); }, input = () => { typed = Date.now(); };
    const t = seconds ? setInterval(look, seconds * 1000) : undefined;
    document.addEventListener('visibilitychange', back); window.addEventListener('pageshow', shown); document.addEventListener('input', input, true);
    return () => { here = false; clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', shown); document.removeEventListener('input', input, true); };
  }, [router, seconds, calm]);
  return null;
}
