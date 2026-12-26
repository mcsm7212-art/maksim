'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formUid, onCameIn, otherHere, pageFor, signedOut } from '@/lib/drafts';
import { hasSignal } from '@/lib/signal';
import { signedInUid } from '@/lib/today-offline';
import { useT } from './I18n';

/** Somebody else has signed in in this browser, in another tab, since this page was made: its forms would send the words of the
 *  account of before under the new one, and those words are not for the next person's eyes. The whole page is covered until it is
 *  loaded again, or until that first account is back. The same page drawn again for the new account meanwhile stays covered: its
 *  forms still hold the old words (the server refuses them too: lib/signed-out otherNow). And after "Sign out" nobody reads the
 *  account's pages left open in other tabs, or brought back by "Back". `uid`: whose page the server made last (after
 *  components/DraftOwner). */
export default function OtherAccount({ uid }: { uid: string }) {
  const t = useT(), path = usePathname(), at = useSearchParams().toString(), router = useRouter();
  const [other, setOther] = useState(false), [mixed, setMixed] = useState(false), [out, setOut] = useState(false); const on = other || mixed || out;
  const made = useRef({ path, at, uid }), box = useRef<HTMLDialogElement>(null), asked = useRef(''); // who was in at the last press here, or came in since
  const see = useCallback(() => { asked.current ||= signedInUid(); setOther(otherHere()); setOut(signedOut()); }, []);
  useEffect(() => {
    const was = made.current, same = was.path === path; // (another page: the forms of the one before are gone)
    // "Your account is deleted" is nobody's page: the account it is about has just left here, and this is what its person has to read.
    // (That account's pages in other tabs are covered as after any sign-out: app/account/deleted/Forget takes its mark away.)
    if (path === '/account/deleted') { asked.current = ''; made.current = { path, at, uid: '' }; pageFor(''); see(); return; }
    if (uid) { if (same && was.uid && was.uid !== uid) setMixed(true); made.current = { path, at, uid }; see(); return; }
    // The header around the page was made for a guest. What stands on the page is an account's all the same when it is drawn again
    // after a sign-in ran out (the words in it are still that person's), or opened after somebody signed in, in another tab maybe
    // (the server made it for them): it is guarded like one, and the header is made again. A slow page is theirs also when they
    // have signed out before it came: it is of the account its form names, else of the one who was in when it was asked for.
    const now = signedInUid(), fresh = !same || was.at !== at, whose = (same && was.uid) || (fresh ? formUid() ?? (asked.current || now) : '');
    made.current = { path, at, uid: whose }; pageFor(whose); see();
    if (!fresh || !now) return; let gone = false;
    const id = setTimeout(() => { void hasSignal().then((ok) => { if (ok && !gone) router.refresh(); }); }, 1200);
    return () => { gone = true; clearTimeout(id); };
  }, [path, at, uid, router, see]);
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') see(); };
    // (the word of another tab comes with the press of "Sign out" there, some moments before the site has answered it)
    let ids: number[] = []; const said = () => { see(); ids.forEach(clearTimeout); ids = [1500, 6000].map((ms) => window.setTimeout(see, ms)); };
    const off = onCameIn((x) => { if (!made.current.uid) made.current = { ...made.current, uid: x }; }); // a guest confirmed a code on this page
    const ask = () => { asked.current = signedInUid(); };
    document.addEventListener('click', ask, true); window.addEventListener('popstate', ask);
    window.addEventListener('storage', said); window.addEventListener('pageshow', see); window.addEventListener('focus', see); document.addEventListener('visibilitychange', back);
    return () => { off(); ids.forEach(clearTimeout); document.removeEventListener('click', ask, true); window.removeEventListener('popstate', ask); window.removeEventListener('storage', said); window.removeEventListener('pageshow', see); window.removeEventListener('focus', see); document.removeEventListener('visibilitychange', back); };
  }, [see]);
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
