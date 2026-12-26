'use client';
import { startTransition, useActionState, useState } from 'react';
import { useT } from '@/components/I18n';
import { careful, LOST, LOST_PRESS } from '@/lib/careful';
import { deleteAccount, sendDeleteCode } from './actions';

type S = { error?: string; ok?: string } | undefined;
/** Closing the account in two steps: a code to the email, then the code and a tick. Nothing is removed before step 2. `careful`: without
 *  a connection the page and the code stay, and the page after step 2 opens from its top ("Your account is deleted"). `uid`: whose account
 *  the page is about: when the answer to step 2 was lost, the next press finds nobody signed in any more, and still says what became of it. */
export default function DeleteAccount({ uid, email }: { uid: string; email: string }) {
  const t = useT();
  const [sent, send, sending] = useActionState<S, FormData>(careful(sendDeleteCode), undefined);
  const [done, del, deleting] = useActionState<S, FormData>(careful(deleteAccount), undefined);
  const [code, setCode] = useState('');
  // Sent by hand, not as the form's action: a form action clears the form afterwards, and after a wrong code the person
  // should only fix the code, not tick the box again.
  const [sure, setSure] = useState(false);
  // Once a code went out its form stays: a refused second send (too many codes) must not hide the code already sent. It opens with such a
  // refusal too (`have`): the page may have been loaded anew since the code came.
  const [wasSent, setWasSent] = useState(false);
  if (sent?.ok && !wasSent) setWasSent(true);
  // A new code went out: the one in the field no longer works, and what was said about it is over.
  const [fresh, setFresh] = useState<S>(undefined), [over, setOver] = useState<S>(undefined);
  if (sent?.ok === 'sent' && sent !== fresh) { setFresh(sent); setCode(''); setOver(done); }
  return (
    <div className="del-acct">
      <form action={send} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="as" value={uid} />
        <button className="btn ghost sm" disabled={sending}>{t(wasSent ? 'Send a new code' : 'Send me a code')}</button>
        <span className="mu xs">{t('to {email}', { email })}</span>
        {sent?.error && <span className="err xs" role="alert">{t(sent.error === LOST ? LOST_PRESS : sent.error)}</span>}
        {sent?.ok === 'sent' && <span className="okmsg xs" role="status">{t('We sent a 6-digit code. It works for 60 minutes.')}</span>}
      </form>
      {wasSent && <form className="del-step" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => del(fd)); }}><input type="hidden" name="as" value={uid} />
        <label className="sm" htmlFor="del-code">{t('Code from the email')}</label>
        <input id="del-code" className="inp" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ maxWidth: 160, fontSize: 18, letterSpacing: 4 }} />
        <label className="sm del-sure"><input type="checkbox" name="sure" value="1" required checked={sure} onChange={(e) => setSure(e.target.checked)} /> {t('I understand: the account is deleted for good and cannot be brought back.')}</label>
        <button className="btn danger" disabled={deleting || code.length !== 6}>{t('Delete my account')}</button>
        {done?.error && done !== over && <span className="err xs" role="alert">{t(done.error)}</span>}
      </form>}
    </div>
  );
}
