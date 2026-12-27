'use client';
import { useEffect, useState } from 'react';
import { carryPrint, dropForeign, keepInTab, picsKey } from '@/lib/drafts';
import { useT } from './I18n';

type Pics = { urls?: string[]; pics?: string[] };
const kept = <X,>(k: string): X | null => { const x = JSON.parse(sessionStorage.getItem(k) ?? 'null') as X | null; return x && typeof x === 'object' ? x : null; };
type Draft = Record<string, string>;
/** May the words of the booking go into this estimate? It is empty, or it still holds what came along earlier (`_came`), with nothing changed there since
 *  and nothing sent. */
const mayCome = (to: string): boolean => { const own = kept<Draft>(to); return !own || Boolean(own._came && !own._sent && own._came === carryPrint(own, kept<Pics>(picsKey(to)))); };
/** Stands above the form of an estimate request (its effect runs before the form's own ones). The client wrote a booking request to the same
 *  pro in this tab, and then asks for an estimate instead, or has to (the pro paused meanwhile): the job, the words, the quick
 *  answers and the photos come along when the estimate has no draft of its own yet. The booking keeps its own for the way back, and what is
 *  corrected there comes along the next time, as long as the estimate was not changed itself.
 *  An estimate opened for another job (from the pro's page) is another story: nothing comes along.
 *  `from`, `to`: the names of the two drafts (lib/drafts bookKey); `link`: the job this page's own link chose; `jobs`: the ones its list offers. */
export default function CarryDraft({ from, to, link, jobs }: { from: string; to: string; link: string; jobs: string[] }) {
  useEffect(() => {
    if (dropForeign(from) || dropForeign(to)) return;
    try {
      if (!mayCome(to)) return; const own = kept<Draft>(to);
      const d = kept<Draft>(from); if (!d || (link && link !== d.svc && link !== (d._link ?? ''))) return;
      const print = carryPrint(d, kept<Pics>(picsKey(from))); if (print && d._went === print) return; // (these went along before)
      const svc = jobs.includes(d.svc) ? d.svc : d.svc ? '' : link; // (the quick answers belong to the questions of their job)
      const keep = Object.fromEntries(['notes', 'qa', 'my_name', 'g_name', 'g_email'].filter((k) => typeof d[k] === 'string' && d[k] && (k !== 'qa' || svc === d.svc)).map((k) => [k, d[k]]));
      const pics = sessionStorage.getItem(picsKey(from)); if (!own && !Object.keys(keep).length && !pics && !d.svc) return;
      const rest = Object.fromEntries(Object.entries(own ?? {}).filter(([k]) => k !== 'notes' && k !== 'qa')); // (its city, phone and day)
      const next: Draft = { ...rest, ...keep, svc, _uid: d._uid ?? '', _link: link };
      keepInTab(to, JSON.stringify({ ...next, _came: carryPrint(next, pics ? kept<Pics>(picsKey(from)) : null) }));
      if (pics) { if (own || !sessionStorage.getItem(picsKey(to))) keepInTab(picsKey(to), pics); } else if (own) sessionStorage.removeItem(picsKey(to));
      // (once: after the estimate has gone, the next one starts empty; what is changed in the booking form later is new)
      keepInTab(from, JSON.stringify({ ...d, _went: print }));
    } catch { /* storage off or full */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Where the booking form was and is not any more (the pro paused): what was written in it is not lost. */
export function CarrySaid({ from, to }: { from: string; to: string }) {
  const t = useT(), [there, setThere] = useState(false);
  useEffect(() => {
    if (dropForeign(from) || dropForeign(to)) return;
    try {
      const d = kept<Draft>(from), p = kept<Pics>(picsKey(from)), went = Boolean(d?._went) && d!._went === carryPrint(d, p);
      // it goes along with the next step, or waits there already (not when the estimate request has words of its own, or was sent)
      setThere(Boolean(d?.notes?.trim() || p?.urls?.length || p?.pics?.length) && (went ? Boolean(sessionStorage.getItem(to)) : mayCome(to)));
    } catch { /* storage off */ }
  }, [from, to]);
  return there ? <span className="mu xs">{t('What you wrote here is kept: it opens with the estimate request.')}</span> : null;
}
