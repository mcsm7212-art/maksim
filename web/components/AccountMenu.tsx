'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useHoverIntent } from './useHoverIntent';
import SignOut from './SignOut';
import SectionIcon from './SectionIcon';
import type { AccountItem } from '@/lib/sections';

/** "My account ▾" dropdown in the header. Closes on navigation and on a click outside. */
export default function AccountMenu({ label, links, signOut, alert, roleLabel }: { label: string; links: AccountItem[]; signOut: string; alert?: boolean; roleLabel: string }) {
  const ref = useRef<HTMLDetailsElement>(null); useHoverIntent(ref); const path = usePathname();
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('click', close); return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details name="nf-header" className={`acct account-switch${alert ? ' pulse-green' : ''}`} ref={ref}>
      {/* On a phone the name is a person icon (the name stays for screen readers), so the header with the language button
          fits a 320 px screen. */}
      <summary>{alert && <i className="dot-live" aria-hidden />}<SectionIcon name="me" size={18} className="acct-i" /><span className="acct-l">{label}</span><small className="acct-role">{roleLabel}</small> <SectionIcon name="down" size={13} /></summary>
      <div className="acct-menu">
        <div className="menu-role">{roleLabel}</div>
        {links.map((l) => <Link key={l.href} href={l.href} aria-current={path === l.href ? 'page' : undefined}
          onClick={() => { if (ref.current) ref.current.open = false; }}>
          <SectionIcon name={l.icon} /><span>{l.text}</span>{!!l.badge && <b className="badge cu">{l.badge}</b>}
        </Link>)}
        <SignOut label={signOut} icon={<SectionIcon name="exit" />} />
      </div>
    </details>
  );
}
