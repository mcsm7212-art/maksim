'use client';
import { useEffect } from 'react';
import { signedInUid, TODAY_KEY, type OfflineToday } from '@/lib/today-offline';

/** Keeps today's and tomorrow's visits on this phone each time Today is drawn, so the "No connection" page can list them
 *  when there is no signal (lib/today-offline.ts). Nothing is shown. Not when this browser is signed in to another
 *  account by now (a page that finished loading after someone else signed in, in another tab), and never over a list
 *  made later (this page brought back from the browser's memory, after Today was drawn again elsewhere). */
export default function KeepToday({ snap }: { snap: OfflineToday }) {
  useEffect(() => {
    if (signedInUid() !== snap.uid) return;
    try {
      let kept = 0;
      try { const v = JSON.parse(localStorage.getItem(TODAY_KEY) || 'null'); if (v?.uid === snap.uid) kept = Number(v.at) || 0; } catch { /* unreadable: replaced */ }
      if (kept > snap.at) return;
      localStorage.setItem(TODAY_KEY, JSON.stringify(snap));
    } catch { /* storage full or off: the page keeps its usual words */ }
  }, [snap]);
  return null;
}
