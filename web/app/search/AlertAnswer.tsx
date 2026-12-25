'use client';
import { useEffect } from 'react';

/** After a press on the alert button the list opens again with the answer in it (?alert=on). A form's redirect loses its
 *  "#alert", so the page would stand at its top: the answer is brought into view. The word leaves the address, as after a
 *  sign-in (components/PressAgain.tsx): a reload, a shared link or the Back button does not say it again. */
export default function AlertAnswer({ say }: { say: string }) {
  useEffect(() => {
    document.getElementById('alert')?.scrollIntoView({ block: 'center' });
    const u = new URL(location.href); if (!u.searchParams.has('alert')) return;
    u.searchParams.delete('alert'); history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  }, [say]);
  return null;
}
