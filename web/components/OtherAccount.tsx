'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { otherHere, pageUid } from '@/lib/drafts';
import { useT } from './I18n';

/** Somebody else has signed in in this browser, in another tab, since this page was made: its forms would send the words of the
 *  account of before under the new one, and those words are not for the next person's eyes. The whole page is covered until it is
 *  loaded again, or until that first account is back. The same page drawn again for the new account meanwhile stays covered: its
 *  forms still hold the old words (the server refuses them too: lib/signed-out otherNow). And after "Sign out" in one tab nobody
 *  reads the account's pages left open in the others. `uid`: whose page the server made last (after components/DraftOwner). */
export default function OtherAccount({ uid }: { uid: string }) {
  const t = useT(), path = usePathname(); const [other, setOther] = useState(false), [mixed, setMixed] = useState(false), [out, setOut] = useState(false);
  const made = useRef({ path, uid }), box = useRef<HTMLDialogElement>(null); const on = other || mixed || out;
  useEffect(() => {
    const see = (e?: Event) => {
      setOther(otherHere()); if (!(e instanceof StorageEvent) || (e.key !== null && e.key !== 'nf_owner')) return;
      setOut(!e.newValue && Boolean(pageUid())); // (components/SignOut takes the mark away; a sign-in that only ran out leaves it)
    };
    const back = () => { if (document.visibilityState === 'visible') see(); }; see();
    window.addEventListener('storage', see); window.addEventListener('pageshow', see); window.addEventListener('focus', see); document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('storage', see); window.removeEventListener('pageshow', see); window.removeEventListener('focus', see); document.removeEventListener('visibilitychange', back); };
  }, []);
  useEffect(() => {
    const was = made.current;
    if (was.path !== path) made.current = { path, uid }; // another page: the forms of the one before are gone
    else if (uid && was.uid && uid !== was.uid) setMixed(true); else if (uid) made.current = { path, uid };
  }, [path, uid]);
  // Over everything, and nothing under it can be reached. (A browser without <dialog>: the styles alone cover the page.)
  const show = () => { try { if (box.current && !box.current.open) box.current.showModal(); } catch { box.current?.querySelector('button')?.focus(); } };
  useEffect(() => { if (on) show(); }, [on]);
  if (!on) return null;
  const left = out && !other && !mixed;
  return (
    <dialog ref={box} className="other-acct" aria-labelledby="other-acct-h" aria-describedby="other-acct-t" onCancel={(e) => e.preventDefault()} onClose={show}>
      <div className="card formcard">
        <h2 id="other-acct-h" className="h3" style={{ margin: 0 }}>{t(left ? 'You have signed out' : 'Another account is signed in now')}</h2>
        <p id="other-acct-t" style={{ margin: 0 }}>{t(left ? 'This page was opened before that. Load it again to go on.' : 'This page was opened under another account, so nothing goes out from it any more. Load it again to go on.')}</p>
        <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => location.reload()}>{t('Load the page again')}</button>
      </div>
    </dialog>
  );
}
