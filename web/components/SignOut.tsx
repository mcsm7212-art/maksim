'use client';
import { forgetDrafts } from '@/lib/drafts';

/** Sign-out button. On a shared computer it also forgets the unsent texts kept in this browser (chats, quotes, profile edits). */
export default function SignOut({ label, className }: { label: string; className?: string }) {
  return <form action="/auth/signout" method="post" onSubmit={forgetDrafts}><button className={className}>{label}</button></form>;
}
