'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { MOST, STEP } from '@/lib/more';
import { useT } from './I18n';

/** The foot of a list that grows by ten: "Show more" (a link: it works before the page's script and keeps the place in the
 *  address), then a line that says the list is over (a list shorter than ten ends by itself). `n`: how many records stand in the list with the id `list` now. After
 *  a tap the first new record takes the focus, so a keyboard or a screen reader goes on from there: so it stays on the page also when
 *  nothing more comes (`more` false). `end`: other words for the end of the list; `most`: how long it may grow. */
export default function MoreLink({ href, more, n, list = 'records', end, most = MOST }: { href: string; more: boolean; n: number; list?: string; end?: string | null; most?: number }) {
  const t = useT(); const asked = useRef(0);
  useEffect(() => {
    if (!asked.current || n <= asked.current) return;
    const el = document.getElementById(list)?.children[asked.current] as HTMLElement | undefined; asked.current = 0;
    if (el) { if (!el.matches('a[href],button')) el.tabIndex = -1; el.focus({ preventScroll: true }); }
  }, [n, list]);
  if (more && n < most) return <p className="more-row"><Link className="btn ghost" href={href} replace scroll={false} prefetch={false} onClick={() => { asked.current = n; }}>{t('Show more')}</Link></p>;
  return <p className="mu xs more-end">{more ? t('The newest {n} are shown.', { n }) : end || (n >= STEP ? t('That is all.') : null)}</p>;
}
