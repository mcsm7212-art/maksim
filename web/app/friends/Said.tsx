'use client';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';

/** What a button of this page answered, said where the button was. The page opens again with the word in its address
 *  (?say=sent&who=…), and a form's redirect loses its "#": the line is brought into view, and the word leaves the address,
 *  so a reload or the Back button does not say it again. */
export default function Said({ ok, text, drop = 'say who' }: { ok: boolean; text: string; /** the words of the address that go, with spaces between */ drop?: string }) {
  const box = useRef<HTMLSpanElement>(null); const q = useSearchParams(); const fresh = drop.split(' ').some((k) => q.has(k));
  useEffect(() => {
    if (!fresh) return;
    const r = box.current?.getBoundingClientRect();
    if (r && (r.top < 80 || r.bottom > window.innerHeight - 90)) box.current!.scrollIntoView({ block: 'center' });
    const u = new URL(location.href); for (const k of drop.split(' ')) u.searchParams.delete(k);
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  }, [fresh, drop]);
  return <span ref={box} className={`fr-said ${ok ? 'okmsg' : 'err'} sm`} role={ok ? 'status' : 'alert'}>{ok && '✓ '}{text}</span>;
}
