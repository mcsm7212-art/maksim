'use client';
import { forgetDrafts } from '@/lib/drafts';
import { forgetToday } from '@/lib/today-offline';

/** Sign-out button. On a shared computer it also forgets the unsent texts kept in this browser (chats, quotes, profile edits)
 *  and the pro's visits kept on this phone for Today with no signal. */
export default function SignOut({ label, className }: { label: string; className?: string }) {
  return <form action="/auth/signout" method="post" onSubmit={() => { forgetDrafts(); forgetToday(); }}><button className={className}>{label}</button></form>;
}
