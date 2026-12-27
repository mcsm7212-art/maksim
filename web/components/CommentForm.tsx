'use client';
import { useEffect, useRef } from 'react';
import { addComment } from '@/app/social/actions';
import { afterOut, keepInTab } from '@/lib/drafts';
import ActionForm from './ActionForm';
import { useT } from './I18n';
import OpenText from './OpenText';

/** One line under a post. A guest writes too: "Send" opens the sign-in, and the words wait in this tab, so they stand here
 *  again when the person is back (lib/again.ts says to send them once more). */
export default function CommentForm({ post, path, guest }: { post: string; path: string; guest?: boolean }) {
  const t = useT(); const key = `nf_say_${post}`; const line = useRef<HTMLInputElement>(null);
  useEffect(() => {
    afterOut();
    try {
      const was = sessionStorage.getItem(key); if (!guest) sessionStorage.removeItem(key);
      if (was && line.current && !line.current.value) { line.current.value = was; line.current.dispatchEvent(new Event('input', { bubbles: true })); }
    } catch { /* storage off */ }
  }, [key, guest]);
  const keep = (v: string) => { try { if (v) keepInTab(key, v); else sessionStorage.removeItem(key); } catch { /* storage off */ } };
  return (
    // (signed in in another tab meanwhile: the page is drawn anew with a form of the account, and what has just gone out is not in it)
    <ActionForm key={guest ? 'guest' : 'own'} action={addComment} draft={guest ? undefined : `say_${post}`} onSent={() => keep('')} className="cmt-form">
      <input type="hidden" name="post" value={post} /><input type="hidden" name="path" value={path} />{guest && <input type="hidden" name="guest" value="1" />}
      <input ref={line} className="inp" name="body" maxLength={500} placeholder={t('Your comment…')} aria-label={t('Write a comment…')} required data-again="comment" onChange={guest ? (e) => keep(e.target.value) : undefined} />
      <button className="btn ghost sm">{t('Send')}</button><OpenText quiet />
      {guest && <span className="mu xs cmt-in">{t('You sign in when you send it. What you wrote is not lost.')}</span>}
    </ActionForm>
  );
}
