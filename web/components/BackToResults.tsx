'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useT } from './I18n';
import { HIST_CAP, LIST_RE, readHist } from './RouteMemory';

/** The pages between a list and this one that the way back passes over: a pro's page and a company's page. */
const PASS = /^\/(pro|company)\//;

/**
 * The list of pros this page (a pro's or a company's) was opened from, counting back through such pages only (list → pro
 * → a similar pro, list → company → its technician): its page and how many history entries back it is. `exact` = the
 * current entry is known, so the browser's own Back (history.go) lands on that list with its filters and scroll.
 */
function fromList(): { url: string; steps: number; exact: boolean } | null {
  // Browsers with the Navigation API list this tab's entries of the site, #part links included: exact in every case.
  const nav = (window as unknown as { navigation?: { entries?: () => { url: string | null }[]; currentEntry?: { index: number } | null } }).navigation;
  if (nav?.entries && nav.currentEntry && nav.currentEntry.index >= 0) {
    const es = nav.entries(); const i = nav.currentEntry.index;
    for (let j = i - 1; j >= 0 && i - j <= 8; j--) {
      let u: URL; try { u = new URL(es[j].url ?? ''); } catch { break; }
      if (u.origin !== location.origin) break;
      const here = u.pathname + u.search;
      if (LIST_RE.test(here)) return { url: here, steps: i - j, exact: true };
      if (!PASS.test(u.pathname)) break;
    }
    return null;
  }
  // Other browsers: the pages of this tab as RouteMemory recorded them. The way back is exact only when both the current
  // entry and the list have a known place in the tab's history (entries without a key in between, such as a #part link
  // followed on a pro or company page, are counted by the difference); otherwise the link opens the list again.
  const m = readHist(); const k = (history.state as { nfk?: string } | null)?.nfk;
  let key: string | null | undefined = k; let steps = 0; let capped = history.length >= HIST_CAP;
  try { capped ||= sessionStorage.getItem('nf_hcap') === '1'; } catch { capped = true; }
  if (!key) { try { key = sessionStorage.getItem('nf_curk'); } catch { key = null; } }
  const here = k ? m[k] : undefined;
  for (let e = key ? m[key] : undefined; e && steps < 6; e = e.p ? m[e.p] : undefined, steps++) {
    if (steps > 0 && LIST_RE.test(e.u)) {
      const exact = !capped && typeof here?.i === 'number' && typeof e.i === 'number' && here.i > e.i && here.i < history.length;
      return { url: e.u, steps: exact ? here!.i! - e.i! : steps, exact };
    }
    if (steps > 0 && !PASS.test(e.u)) break;
  }
  return null;
}

/**
 * Top of a pro page and of a company page (audit p11, navigation checks 19/23): coming from a list of pros, go back to
 * the same list with its filters and scroll. Opened from elsewhere, offer other pros of this trade instead.
 */
export default function BackToResults({ fallback }: { fallback: string }) {
  const t = useT(); const router = useRouter();
  const [list, setList] = useState('');
  useEffect(() => {
    // RouteMemory gives this page its key in the same commit; read after it.
    const id = setTimeout(() => setList(fromList()?.url ?? ''), 0);
    return () => clearTimeout(id);
  }, []);
  return list
    ? <a className="backlink" href={list} onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab or window: follow the link
        e.preventDefault();
        const f = fromList();
        if (f?.exact) history.go(-f.steps); else router.push(f?.url ?? list);
      }}>← {t('Back to results')}</a>
    : <Link className="backlink" href={fallback}>← {t('Find other pros')}</Link>;
}
