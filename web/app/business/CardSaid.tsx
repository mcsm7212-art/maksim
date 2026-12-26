'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { seenAll } from '@/components/useAnswer';
import { dropWords } from '@/lib/clean-address';

/** What was done with a visit, and the way to it when its card stands on another page. */
export type Said = { text?: string | null; href?: string; link?: string };

/**
 * What a form of a visit did, said in the card of that visit. The page opens again with the visit in its address (?saved=…) and stands
 * where it stood, while the card may be in another place of the list or in a technician's column by now: it is brought into view, and
 * its form is folded again. The words leave the address at once; the line stays for a minute, also when the page looks for news.
 * Every card has one, empty as long as nothing was done with it. `at`: when the page was drawn (the same words may come twice).
 */
export default function CardSaid({ text, href, link, at }: Said & { at: number }) {
  const [said, setSaid] = useState<Said>({ text, href, link }); const line = useRef<HTMLParagraphElement>(null); const gone = useRef<ReturnType<typeof setTimeout>>(undefined);
  const news = text ? at : 0;
  useEffect(() => {
    if (!news) return;
    seenAll(); // (what an earlier press was refused for, at the foot of the screen)
    setSaid({ text, href, link }); clearTimeout(gone.current); gone.current = setTimeout(() => setSaid({}), 60000);
    return dropWords(['saved', 'did']);
  }, [news]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(gone.current), []);
  useEffect(() => {
    const p = line.current; if (!news || !p) return;
    const card = p.closest<HTMLElement>('[id^="job-"]') ?? p;
    card.querySelectorAll<HTMLDetailsElement>('details.bd-change[open]').forEach((d) => { d.open = false; });
    for (let d = card.parentElement?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; // ("Show more")
    const r = card.getBoundingClientRect(), low = innerHeight - 90; // (the header above, the bottom bar below)
    if (r.top < 80 || r.bottom > low) card.scrollIntoView({ block: r.height < low - 80 ? 'center' : 'start' });
    p.focus({ preventScroll: true });
  }, [news, said]);
  return said.text ? <p ref={line} tabIndex={-1} className="okmsg sm card-said" role="status">✓ {said.text}{said.href && <> <Link href={said.href}>{said.link}&nbsp;→</Link></>}</p> : null;
}
