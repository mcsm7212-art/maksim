'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { switchToCopies } from '@/app/account/actions';
import { addCopies } from '@/lib/upload';

/** The pro's work photos saved before the small and screen-size copies existed get them, once, quietly in the
 *  background while the account page is open (the photos themselves do not change). A photo that can't be done
 *  now is simply tried again on the next visit. */
export default function PhotoCopies({ photos }: { photos: { id: string; url: string }[] }) {
  const router = useRouter();
  // Each photo done refreshes the page, so the list shrinks while this runs: one pass reads the latest list and does
  // each photo once (a new list does not start the work over).
  const latest = useRef(photos); latest.current = photos;
  useEffect(() => {
    let alive = true; const seen = new Set<string>();
    const next = () => latest.current.find((x) => !seen.has(x.id));
    (async () => {
      let done = 0;
      for (let p = next(); p && alive; p = next()) {
        seen.add(p.id);
        try {
          const to = await addCopies(p.url);
          if (to && alive && !(await switchToCopies(p.id, p.url, to)).error) done++;
        } catch { /* tried again next time */ }
      }
      if (done && alive) router.refresh();
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
