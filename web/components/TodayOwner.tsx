'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { signedInUid, TODAY_KEEP_MS, TODAY_KEY } from '@/lib/today-offline';

/** The visits kept on this phone for Today with no signal belong to the pro who saved them: they are forgotten as soon as
 *  the account signed in on this browser now (read from the sign-in cookie) is not that pro (nobody: signed out or the
 *  sign-in ended; a client; another pro), and once they are older than 3 days. Checked on every page and move inside the
 *  site, when the page is looked at again, and every hour; an old tab of another account changes nothing by being open. */
export default function TodayOwner() {
  const path = usePathname();
  useEffect(() => {
    const check = () => {
      try {
        const raw = localStorage.getItem(TODAY_KEY); if (!raw) return;
        let uid = '', at = 0;
        try { const v = JSON.parse(raw); uid = String(v?.uid ?? ''); at = Number(v?.at) || 0; } catch { /* unreadable: forgotten below */ }
        if (!uid || uid !== signedInUid() || !(at > Date.now() - TODAY_KEEP_MS)) localStorage.removeItem(TODAY_KEY);
      } catch { /* storage off */ }
    };
    check();
    const seen = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', seen);
    const hourly = window.setInterval(check, 3600e3);
    return () => { document.removeEventListener('visibilitychange', seen); window.clearInterval(hourly); };
  }, [path]);
  return null;
}
