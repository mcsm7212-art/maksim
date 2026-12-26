'use client';
import { usePathname } from 'next/navigation';
import { forgetDrafts, LEFT } from '@/lib/drafts';
import { forgetToday } from '@/lib/today-offline';

/** Sign-out button. On a shared computer it also forgets the unsent texts kept in this browser (chats, quotes, profile edits)
 *  and the pro's visits kept on this phone for Today with no signal, and whose texts they were (components/DraftOwner): what
 *  a guest writes here after that is the guest's own, and is still there after the sign-in. Only this device is signed out;
 *  `all`: every device. `back`: the sign-in opens, and leads to this very page (a link that belongs to another account of the same
 *  person). (LEFT: the page that answers this press does the same once more, components/DraftOwner.) */
export default function SignOut({ label, className, all, back }: { label: string; className?: string; all?: boolean; back?: boolean }) {
  const path = usePathname();
  return <form action="/auth/signout" method="post" onSubmit={() => { try { localStorage.removeItem('nf_owner'); sessionStorage.setItem(LEFT, '1'); } catch { /* storage off */ } forgetDrafts(); forgetToday(); }}>{all && <input type="hidden" name="all" value="1" />}{back && path && <input type="hidden" name="next" value={path} />}<button className={className}>{label}</button></form>;
}
