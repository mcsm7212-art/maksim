'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLang, useT } from './I18n';
import { UNSEEN } from '@/lib/drafts';
import { sendLeft, WAKE } from '@/lib/pressed';
import { sentAt } from '@/lib/time';

const STEP: Record<string, string> = { on_the_way: 'On my way', in_progress: 'Start work', done: 'Job done' };

/** Sends what was pressed as an earlier page was being closed and got no answer (lib/pressed.ts): on every page, on coming back to it, with
 *  the connection back, and every half a minute while there is no answer. The page is then drawn again; a step that cannot be done any more
 *  is said at the foot of the screen, for each visit in a line of its own with the way there. */
export default function Pressed() {
  const t = useT(), lang = useLang(), router = useRouter(), path = usePathname();
  useEffect(() => {
    let id = 0, here = true, busy = false;
    const go = async () => {
      if (document.visibilityState !== 'visible') return; if (busy) { void sendLeft(); return; }
      busy = true; clearTimeout(id);
      const r = await sendLeft(); busy = false;
      if (r.went) router.refresh();
      for (const x of r.told) window.dispatchEvent(new CustomEvent(UNSEEN, { detail: { to: `/orders/${x.id}`, gone: x.gone, error:
        `${t('“{step}” ({time}) did not go through.', { step: t(STEP[x.to] ?? 'On my way'), time: sentAt(new Date(x.at).toISOString(), lang) })} ${t(x.error)}` } }));
      if (r.wait && here) id = window.setTimeout(go, 30e3);
    };
    const soon = () => { void go(); };
    id = window.setTimeout(go, 400);
    window.addEventListener('online', soon); window.addEventListener('pageshow', soon); window.addEventListener(WAKE, soon); document.addEventListener('visibilitychange', soon);
    return () => { here = false; clearTimeout(id); window.removeEventListener('online', soon); window.removeEventListener('pageshow', soon); window.removeEventListener(WAKE, soon); document.removeEventListener('visibilitychange', soon); };
  }, [path, router, t, lang]);
  return null;
}
