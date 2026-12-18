'use client';
import { useEffect } from 'react';
import { forgetDrafts } from '@/lib/drafts';

/** Unsent texts belong to the account that wrote them: when another account signs in on this browser,
 *  the previous account's drafts are forgotten before any form reads them (placed before the page in the layout,
 *  so this runs first). Signing out alone keeps them for the same person, who sees them again after signing in. */
export default function DraftOwner({ uid }: { uid: string }) {
  useEffect(() => {
    if (!uid) return;
    try {
      const prev = localStorage.getItem('nf_owner');
      if (prev && prev !== uid) forgetDrafts();
      if (prev !== uid) localStorage.setItem('nf_owner', uid);
    } catch { /* storage off */ }
  }, [uid]);
  return null;
}
