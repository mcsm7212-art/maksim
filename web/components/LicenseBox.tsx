'use client';
import { useActionState, useEffect, useRef } from 'react';
import { sendLicense } from '@/app/account/actions';
import { useT } from './I18n';
import CslbMark, { type CslbAuto } from './CslbMark';
import { sendKeeping } from '@/lib/keep-form';
import { careful } from '@/lib/careful';
import { BY_HAND } from '@/lib/pro-start';

/** In the pro's account: the license and its check. Send or correct the number; NovaFides checks it with CSLB by hand. */
export default function LicenseBox({ number, status, cslb, auto, proName, own }: { number: string | null; status: string; cslb: string; auto?: CslbAuto; proName?: string; /** of a company's technician: for the jobs that are not the company's */ own?: boolean }) {
  const t = useT();
  const [st, action, pending] = useActionState(careful(sendLicense), undefined);
  const field = useRef<HTMLInputElement>(null), send = useRef<HTMLButtonElement>(null), sent = useRef<HTMLSpanElement>(null);
  // the button, locked meanwhile, has let go of the focus: it goes to the words that the number is on its way, to the number that is refused, or back
  useEffect(() => { if (st?.ok) sent.current?.focus({ preventScroll: true }); else if (st && document.activeElement === document.body) (st.wrong ? field : send).current?.focus({ preventScroll: true }); }, [st]);
  const state = st?.ok && status !== 'verified' ? 'pending' : ['verified', 'pending', 'expired'].includes(status) ? status : 'none';
  return (
    <div className={`card formcard lic-box ${state}`} style={{ marginBottom: 12 }}>
      <b>{t(own ? 'Your own CSLB license' : 'CSLB license')}{number && state !== 'none' ? ` #${number}` : ''}</b>
      {state === 'verified' && <span className="sm">✅ {t('Checked by NovaFides. Jobs that need a license are open to you.')}</span>}
      {state === 'verified' && <span className="mu xs">{t('A new number needs a new check: write to support@novafides.pro.')}</span>}
      {state === 'pending' && auto && auto.result !== 'no_list' && <CslbMark a={auto} proName={proName} />}
      {state === 'pending' && auto && ['not_found', 'inactive', 'class'].includes(auto.result) && <span className="xs">{t('The admin will look at it by hand. If the number is wrong, correct it below.')}</span>}
      {state === 'pending' && <span ref={sent} className="sm" tabIndex={st?.ok ? -1 : undefined} role={st?.ok ? 'status' : undefined}>⏳ {t('Sent for the check.')} {t(BY_HAND)} {t('Until then: jobs under $1,000 total (labor and materials), with no permit, working alone.')}</span>}
      {state === 'expired' && <span className="sm">⚠ {t('This license is not active in the official CSLB list. Renew it with CSLB, then press “Check again”.')} {t('Until then: jobs under $1,000 total (labor and materials), with no permit, working alone.')}</span>}
      {state === 'none' && <span className="sm">{t('No checked license yet: you take jobs under $1,000 (with materials) that need no permit. Add your number to open the bigger jobs.')}</span>}
      {state !== 'verified' && <form action={action} onSubmit={(e) => sendKeeping(e, action)} className="chips" style={{ marginTop: 8 }}>
        <input ref={field} className="inp" name="license" inputMode="numeric" maxLength={8} placeholder="1234567" defaultValue={state === 'none' ? '' : number ?? ''} aria-label={t('CSLB license number')} aria-invalid={st?.wrong || undefined} aria-describedby={st?.error ? 'lic-err' : undefined} style={{ width: 160 }} />
        <button ref={send} className="btn sm" disabled={pending}>{t(pending ? 'Sending…' : state === 'pending' ? 'Correct the number' : state === 'expired' ? 'Check again' : 'Send for the check')}</button>
      </form>}
      {st?.error && <span id="lic-err" className="err xs" role="alert">{t(st.error, st.errorVars)}</span>}
      {state !== 'verified' && <span className="mu xs">{t('The name on the license must match your ID.')} <a href={cslb} target="_blank" rel="noreferrer">{t('Find your number on the CSLB site')}</a></span>}
    </div>
  );
}
