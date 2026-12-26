'use client';
import { useEffect } from 'react';
import { dropSent } from '@/lib/code-kept';
import { cameIn, pageFor } from '@/lib/drafts';

/** Unsent texts belong to the account that wrote them: when another account signs in on this browser,
 *  the previous account's drafts are forgotten before any form reads them (placed before the page in the layout,
 *  so this runs first). Signing out alone keeps them for the same person, who sees them again after signing in.
 *  The previous account's mode "Hiring" is forgotten too (it also goes at sign-out, app/auth/signout), and so is a sign-in
 *  code that was on its way: the person is in. Photos go up only for the account named here (lib/upload). */
export default function DraftOwner({ uid }: { uid: string }) {
  useEffect(() => {
    if (!uid) { pageFor(''); return; }
    dropSent(); cameIn(uid);
  }, [uid]);
  return null;
}
