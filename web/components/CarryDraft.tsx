'use client';
import { useEffect, useState } from 'react';
import { dropForeign, keepInTab, picsKey } from '@/lib/drafts';
import { useT } from './I18n';

/** Stands above the form of an estimate request (its effect runs before the form's own ones). The client wrote a booking request to the same
 *  pro in this tab, and then asks for an estimate instead, or has to (the pro paused meanwhile): the job, the words, the quick
 *  answers and the photos come along when the estimate has no draft of its own yet. The booking keeps its own for the way back.
 *  `from`, `to`: the names of the two drafts (lib/drafts bookKey); `link`: the job this page's own link chose; `jobs`: the ones its list offers. */
export default function CarryDraft({ from, to, link, jobs }: { from: string; to: string; link: string; jobs: string[] }) {
  useEffect(() => {
    if (dropForeign(from) || dropForeign(to)) return;
    try {
      if (sessionStorage.getItem(to)) return;
      const d = JSON.parse(sessionStorage.getItem(from) ?? 'null') as Record<string, string> | null; if (!d || typeof d !== 'object' || d._went) return;
      const keep = Object.fromEntries(['notes', 'qa', 'my_name', 'g_name', 'g_email'].filter((k) => typeof d[k] === 'string' && d[k]).map((k) => [k, d[k]]));
      const pics = sessionStorage.getItem(picsKey(from)); if (!Object.keys(keep).length && !pics && !d.svc) return;
      keepInTab(to, JSON.stringify({ ...keep, svc: jobs.includes(d.svc) ? d.svc : d.svc ? '' : link, _uid: d._uid ?? '', _link: link }));
      if (pics && !sessionStorage.getItem(picsKey(to))) keepInTab(picsKey(to), pics);
      // (once: after the estimate has gone, the next one starts empty; what is changed in the booking form later makes it a new one)
      keepInTab(from, JSON.stringify({ ...d, _went: '1' }));
    } catch { /* storage off or full */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Where the booking form was and is not any more (the pro paused): what was written in it is not lost. */
export function CarrySaid({ from }: { from: string }) {
  const t = useT(), [kept, setKept] = useState(false);
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(from) ?? 'null') as Record<string, string> | null, p = JSON.parse(sessionStorage.getItem(picsKey(from)) ?? 'null') as { urls?: string[]; pics?: string[] } | null;
      setKept(!d?._went && Boolean(d?.notes?.trim() || p?.urls?.length || p?.pics?.length));
    } catch { /* storage off */ }
  }, [from]);
  return kept ? <span className="mu xs">{t('What you wrote here is kept: it opens with the estimate request.')}</span> : null;
}
