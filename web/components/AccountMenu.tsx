'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useHoverIntent } from './useHoverIntent';

const forgetDrafts = () => {
  try { for (const k of Object.keys(localStorage)) if (/^nf_(draft|msg|quote)_/.test(k)) localStorage.removeItem(k); } catch { /* storage off */ }
};

/** "My account ▾" dropdown in the header. Closes on navigation and on a click outside. */
export default function AccountMenu({ label, links, signOut, alert, mode }: { label: string; links: { href: string; text: string }[]; signOut: string; alert?: boolean; mode?: { now: string; to: 'hire' | 'work'; text: string } }) {
  const ref = useRef<HTMLDetailsElement>(null); useHoverIntent(ref); const path = usePathname();
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('click', close); return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details className={`acct${alert ? ' pulse-green' : ''}`} ref={ref}>
      <summary>{alert && <i className="dot-live" aria-hidden />}{label}{mode && <small className="acct-role">{mode.now}</small>} <span aria-hidden>▾</span></summary>
      <div className="acct-menu">
        {/* Current role and the switch (audit p9): one account can hire and work. POST so a prefetch never flips it. */}
        {mode && <form action="/mode" method="post" className="acct-mode"><span className="mu xs">{mode.now}</span><input type="hidden" name="to" value={mode.to} /><button>⇄ {mode.text}</button></form>}
        {links.map((l) => <Link key={l.href} href={l.href}>{l.text}</Link>)}
        {/* Signing out on a shared computer also forgets the unsent texts kept in this browser (chats, quotes, profile edits). */}
        <form action="/auth/signout" method="post" onSubmit={forgetDrafts}><button>{signOut}</button></form>
      </div>
    </details>
  );
}
