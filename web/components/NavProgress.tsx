'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { keepPage, OLD_PAGE } from '@/lib/keep-page';

/** Thin copper bar at the top while the next page loads, so every click feels answered. (Also: the open page stays when it cannot
 *  draw itself again, lib/keep-page, and says so at the foot of the screen, components/Unseen.) */
export default function NavProgress() {
  const path = usePathname(); const sp = useSearchParams(); const router = useRouter();
  const page = useRef<ReturnType<typeof keepPage>>(undefined);
  useEffect(() => { const k = keepPage(() => router.refresh(), (since) => window.dispatchEvent(new CustomEvent(OLD_PAGE, { detail: since }))); page.current = k; return k.stop; }, [router]);
  const [state, setState] = useState<'idle' | 'run' | 'done'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest('a');
      // (data-inpage: a link the page answers itself, such as a room of the house picture)
      if (!a || a.target === '_blank' || a.hasAttribute('download') || a.closest('[data-inpage]')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setState('run'); clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 12000);
    };
    // Only a form that opens another page starts the bar (a search, the role switch, sign out): a form that saves on the
    // same page (a message, a setting) shows its own "saving" state, and the bar would run on for 12 s after it was done.
    // React renders a form whose action is a function with action="javascript:…" (or "" and POST for a server action).
    // A server-action form that opens another page when it is done (start a chat, accept a quote) is marked data-nav.
    // Heard on the window after the page's own handlers, so a form they stopped (a sign-in code checked in the page,
    // a form that saves in place) does not start it.
    const start = () => { setState('run'); clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 12000); };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement; const by = e.submitter as HTMLButtonElement | null;
      if (f.target === '_blank') return;
      if (f.hasAttribute('data-nav')) { start(); return; }
      const act = by?.getAttribute('formaction') ?? f.getAttribute('action') ?? '';
      const get = (by?.getAttribute('formmethod') ?? f.getAttribute('method') ?? 'get').toLowerCase() === 'get';
      if (e.defaultPrevented || act.startsWith('javascript:') || (!get && !act)) return;
      start();
    };
    // A page opened by the page's own code (a search suggestion) announces itself with this event. A step that opens another page and was
    // refused says so with the other one (components/Press): the page stays.
    const stay = () => { clearTimeout(timer.current); setState('idle'); };
    document.addEventListener('click', onClick, true); window.addEventListener('submit', onSubmit); window.addEventListener('nf-nav', start); window.addEventListener('nf-stay', stay);
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('submit', onSubmit); window.removeEventListener('nf-nav', start); window.removeEventListener('nf-stay', stay); };
  }, []);
  useEffect(() => {
    page.current?.opened();
    setState((s) => (s === 'run' ? 'done' : s));
    clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 450);
  }, [path, sp]);
  return <div className={`navbar-progress ${state}`} aria-hidden />;
}
