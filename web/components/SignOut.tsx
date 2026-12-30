'use client';
import { useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
import { askSite } from '@/lib/ask-site';
import { forgetDrafts, LEFT, UNSEEN } from '@/lib/drafts';
import { forgetToday, leaveHere, signedInUid } from '@/lib/today-offline';

/** What somebody typed here, whose texts they were (components/DraftOwner) and the visits kept for Today with no signal. */
const forget = () => { try { localStorage.removeItem('nf_owner'); sessionStorage.setItem(LEFT, '1'); } catch { /* storage off */ } forgetDrafts(); forgetToday(); };
/** (An address that differs from this one by its hash alone would not be loaded.) */
const open = (to: string) => { const u = new URL(to, location.href); if (u.pathname + u.search !== location.pathname + location.search) location.assign(u); else { history.replaceState(history.state, '', u); location.reload(); } };

/** Sign-out button. On a shared computer it also forgets the unsent texts kept in this browser (chats, quotes, profile edits)
 *  and the pro's visits kept on this phone for Today with no signal, and whose texts they were (components/DraftOwner): what
 *  a guest writes here after that is the guest's own, and is still there after the sign-in. Only this device is signed out;
 *  `all`: every device. `back`: the sign-in opens, and leads to this very page (a link that belongs to another account of the same
 *  person). (LEFT: the page that answers this press does the same once more, components/DraftOwner.)
 *  Without a line the browser's own error page used to come up instead of the answer, with the sign-in still in the browser: now this device forgets the sign-in by itself. The other devices only
 *  the site can sign out: without its answer nothing is said to be done, and nothing is forgotten. The page closed while the answer is on its way: this device forgets the sign-in too, or the next person
 *  here would find it; and once more whose texts these are, for a page that another tab has opened since the press has written that down again, and would go on showing what is this person's. (A press before the page's script is there: the form goes as it is, app/auth/signout.) */
export default function SignOut({ label, className, all, back, icon }: { label: string; icon?: React.ReactNode; className?: string; all?: boolean; back?: boolean }) {
  const path = usePathname(), next = back && path ? path : ''; const [busy, setBusy] = useState(false);
  const press = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (busy) return; setBusy(true); const who = signedInUid(), closed = () => { const now = signedInUid(); if (!now || now === who) { leaveHere(); forget(); } };
    if (!all) { forget(); addEventListener('pagehide', closed); } // (the request went out before, with its cookies)
    const r = await askSite<{ to: string; out: boolean }>('/auth/signout', new URLSearchParams({ ...(all ? { all: '1' } : {}), ...(next ? { next } : {}) }), all ? 15000 : 8000); removeEventListener('pagehide', closed);
    if (r) { if (all && r.out) forget(); open(r.to); return; }
    if (!all) { closed(); open(next ? `/login?next=${encodeURIComponent(next)}` : '/'); return; }
    window.dispatchEvent(new CustomEvent(UNSEEN, { detail: 'We could not sign you out on the other devices. Check the connection and try again.', cancelable: true })); setBusy(false);
  };
  return <form action="/auth/signout" method="post" onSubmit={press}>{all && <input type="hidden" name="all" value="1" />}{next && <input type="hidden" name="next" value={next} />}<button className={className} aria-busy={busy || undefined}>{icon}{label}</button></form>;
}
