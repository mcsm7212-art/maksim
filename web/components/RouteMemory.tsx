'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Remembers the previous page of this tab (sessionStorage nf_prev / nf_cur) so "Back to results" on a pro page can
 * tell that the visitor came from a list of pros: links inside the site do not change document.referrer.
 */
export default function RouteMemory() {
  const path = usePathname(); const sp = useSearchParams();
  useEffect(() => {
    const now = path + (sp.size ? `?${sp}` : '');
    try {
      const cur = sessionStorage.getItem('nf_cur');
      if (cur === now) return;
      if (cur) sessionStorage.setItem('nf_prev', cur);
      sessionStorage.setItem('nf_cur', now);
    } catch { /* storage blocked: the back link falls back to "Find other pros" */ }
  }, [path, sp]);
  return null;
}
