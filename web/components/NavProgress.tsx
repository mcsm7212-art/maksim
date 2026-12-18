'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/** Thin copper bar at the top while the next page loads, so every click feels answered. */
export default function NavProgress() {
  const path = usePathname(); const sp = useSearchParams();
  const [state, setState] = useState<'idle' | 'run' | 'done'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setState('run'); clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 12000);
    };
    // Only a form that opens another page starts the bar (a search, the role switch, sign out): a form that saves on the
    // same page (a message, a setting) shows its own "saving" state, and the bar would run on for 12 s after it was done.
    // React renders a form whose action is a function with action="javascript:…" (or "" and POST for a server action).
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement; const by = e.submitter as HTMLButtonElement | null;
      const act = by?.getAttribute('formaction') ?? f.getAttribute('action') ?? '';
      const get = (by?.getAttribute('formmethod') ?? f.getAttribute('method') ?? 'get').toLowerCase() === 'get';
      if (e.defaultPrevented || act.startsWith('javascript:') || (!get && !act) || f.target === '_blank') return;
      setState('run'); clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 12000);
    };
    document.addEventListener('click', onClick, true); document.addEventListener('submit', onSubmit, true);
    return () => { document.removeEventListener('click', onClick, true); document.removeEventListener('submit', onSubmit, true); };
  }, []);
  useEffect(() => {
    setState((s) => (s === 'run' ? 'done' : s));
    clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 450);
  }, [path, sp]);
  return <div className={`navbar-progress ${state}`} aria-hidden />;
}
