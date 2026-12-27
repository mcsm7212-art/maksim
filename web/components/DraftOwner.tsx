'use client';
import { useEffect } from 'react';
import { dropSent } from '@/lib/code-kept';
import { afterOut, cameIn, forgetDrafts, LEFT, pageFor } from '@/lib/drafts';
import { forgetToday, hasSignIn, signedInUid } from '@/lib/today-offline';
/** Unsent texts belong to the account that wrote them: when another account signs in on this browser,
 *  the previous account's drafts are forgotten before any form reads them (placed before the page in the layout,
 *  so this runs first). Signing out alone keeps them for the same person, who sees them again after signing in.
 *  The previous account's mode "Hiring" is forgotten too (it also goes at sign-out, app/auth/signout), and so is a sign-in
 *  code that was on its way: the person is in. Photos go up only for the account named here (lib/upload).
 *  A page that was long on its way while its account signed out in another tab, or somebody else signed in there, takes nothing
 *  over: it is the old account's still, and components/OtherAccount covers it. One that came between the press on "Sign out" and
 *  the site's answer has put the mark of its account back; the page of that answer takes it away once more. What a tab keeps by
 *  itself (a guest's request, name and email) goes when somebody has signed out in another tab meanwhile (lib/drafts afterOut). */
export default function DraftOwner({ uid }: { uid: string }) {
  useEffect(() => {
    afterOut();
    try {
      const left = sessionStorage.getItem(LEFT); if (left) sessionStorage.removeItem(LEFT);
      if (left && !uid && !hasSignIn()) { localStorage.removeItem('nf_owner'); forgetDrafts(); forgetToday(); }
    } catch { /* storage off */ }
    const now = signedInUid(); if (!uid || (now ? now !== uid : !hasSignIn())) { pageFor(uid); return; }
    dropSent(); cameIn(uid);
  }, [uid]);
  return null;
}
