'use client';
import { forgetDrafts } from '@/lib/drafts';
import { forgetToday } from '@/lib/today-offline';

/** Sign-out button. On a shared computer it also forgets the unsent texts kept in this browser (chats, quotes, profile edits)
 *  and the pro's visits kept on this phone for Today with no signal. Only this device is signed out; `all`: every device. */
export default function SignOut({ label, className, all }: { label: string; className?: string; all?: boolean }) {
  return <form action="/auth/signout" method="post" onSubmit={() => { forgetDrafts(); forgetToday(); }}>{all && <input type="hidden" name="all" value="1" />}<button className={className}>{label}</button></form>;
}
