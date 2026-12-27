'use client';
import { useEffect, useRef } from 'react';
import { dropSent } from '@/lib/code-kept';
import { afterOut, cameIn, dropOutMark, forgetDrafts, lastOut, leaves, LEFT, oldWords, onCameIn, outMark, pageFor, pageUid } from '@/lib/drafts';
import { asWritten, byBack, putTyped } from '@/lib/fields';
import { forgetToday, hasSignIn, signedInUid } from '@/lib/today-offline';
/** Unsent texts belong to the account that wrote them: when another account signs in on this browser,
 *  the previous account's drafts are forgotten before any form reads them (placed before the page in the layout,
 *  so this runs first). Signing out alone keeps them for the same person, who sees them again after signing in.
 *  The previous account's mode "Hiring" is forgotten too (it also goes at sign-out, app/auth/signout), and so is a sign-in
 *  code that was on its way: the person is in. Photos go up only for the account named here (lib/upload).
 *  A page that was long on its way while its account signed out in another tab, or somebody else signed in there, takes nothing
 *  over: it is the old account's still, and components/OtherAccount covers it. One that came between the press on "Sign out" and
 *  the site's answer has put the mark of its account back; the page of that answer takes it away once more (it also does all of it for a
 *  press that came before the script: lib/drafts outMark). What a tab keeps by itself (a guest's request, name and email) goes when somebody
 *  has signed out in another tab meanwhile (lib/drafts afterOut). And what the browser itself fills in after "Back", the words of
 *  somebody who has left, is taken out of the fields before any form sees it. */
export default function DraftOwner({ uid }: { uid: string }) {
  const first = useRef(true), out = useRef('');
  useEffect(() => {
    const old = oldWords(); afterOut();
    try {
      const left = sessionStorage.getItem(LEFT) || outMark(); if (left) { sessionStorage.removeItem(LEFT); dropOutMark(); }
      if (left && !uid && !hasSignIn()) { localStorage.removeItem('nf_owner'); forgetDrafts(); forgetToday(); }
    } catch { /* storage off */ }
    // (After "Back" the ticks and lists say what the page wrote, also for the same person: the parts of the page hear nothing of what the browser puts
    // there, and what was chosen comes back with the draft of its form.)
    if (first.current && (old || byBack())) asWritten(old); if (first.current) putTyped(); first.current = false; out.current = lastOut();
    const now = signedInUid(); if (!uid || (now ? now !== uid : !hasSignIn())) { pageFor(uid); return; }
    dropSent(); cameIn(uid); out.current = lastOut();
  }, [uid]);
  // A guest's page that the browser had kept as a whole, and somebody has signed out here since: it is loaded anew, without the words of before.
  // (The page of an account is covered: components/OtherAccount.)
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted && !pageUid() && lastOut() !== out.current) location.reload(); };
    // (what stands in the fields when a page is left belongs to who was here since the last "Sign out" it knew of; also somebody who signs in in the middle of it)
    const left = () => leaves(out.current), off = onCameIn(() => { out.current = lastOut(); });
    window.addEventListener('pageshow', back); window.addEventListener('pagehide', left);
    return () => { off(); window.removeEventListener('pageshow', back); window.removeEventListener('pagehide', left); };
  }, []);
  return null;
}
