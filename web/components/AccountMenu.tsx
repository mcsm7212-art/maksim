'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useHoverIntent } from './useHoverIntent';
import SignOut from './SignOut';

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
      {/* On a phone the name is a person icon (the name stays for screen readers), so the header with the language button
          fits a 320 px screen. */}
      <summary>{alert && <i className="dot-live" aria-hidden />}<svg className="acct-i" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg><span className="acct-l">{label}</span>{mode && <small className="acct-role">{mode.now}</small>} <span aria-hidden>▾</span></summary>
      <div className="acct-menu">
        {/* Current role and the switch (audit p9): one account can hire and work. POST so a prefetch never flips it. */}
        {mode && <form action="/mode" method="post" className="acct-mode"><span className="mu xs">{mode.now}</span><input type="hidden" name="to" value={mode.to} /><button>⇄ {mode.text}</button></form>}
        {links.map((l) => <Link key={l.href} href={l.href}>{l.text}</Link>)}
        <SignOut label={signOut} />
      </div>
    </details>
  );
}
