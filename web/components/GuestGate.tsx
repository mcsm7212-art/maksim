'use client';
import { useEffect, useRef, useState } from 'react';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { supabaseBrowser } from '@/lib/supabase/client';
import { useLang, useT } from './I18n';
import { sendForm } from '@/lib/keep-form';
import { sendError, verifyError } from '@/lib/code-msg';
import { dropSent, keepSent, keptSent, sentJustNow, tooManyCodes, type SentCode } from '@/lib/code-kept';
import { keepFirstLang } from '@/lib/first-lang';
import { cameIn } from '@/lib/drafts';
import GuestCode from './GuestCode';
import Phrase from './Phrase';

type NfForm = HTMLFormElement & { nfFlush?: () => Promise<void> };
/**
 * Put inside any request form. A visitor who is not signed in fills the form as usual, then gives a name and an
 * email here, types the 6-digit code from the email, and the same form is sent. Nothing typed is lost and there is
 * no separate sign-in page. While the gate is open it holds the form back and shows its own button instead.
 */
export default function GuestGate({ cta, loginNext }: { cta: string; loginNext: string }) {
  const t = useT(); const lang = useLang(); const box = useRef<HTMLDivElement>(null);
  const [signed, setSigned] = useState(false); const [step, setStep] = useState<'form' | 'code'>('form');
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null); const [sentAt, setSentAt] = useState(0); const [sends, setSends] = useState(0);
  const [many, setMany] = useState(false); // too many codes were asked for: the last one can still be typed
  const lock = useRef(false); // one send or check at a time, also between fast taps
  // The step of the code, as it is after a send. It is kept in this tab: the person goes to the mail program for the code, and the
  // phone may load the page again. (The box "I agree" was ticked before the code was sent.)
  const toCode = (x: Omit<SentCode, 'place'>) => { keepSent({ ...x, place: loginNext }); setEmail(x.email); setName(x.name ?? ''); setSends(x.n); setSentAt(x.at); setAgree(true); setMany(false); setStep('code'); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const s = keptSent(loginNext); if (s) toCode(s); }, []);
  const form = () => box.current?.closest('form') as NfForm | null;
  // Safari before 15.4 has no :has(): the open gate also marks its form, so the form's own send button is hidden there too.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const f = form(); if (!f || signed) return; f.setAttribute('data-guest-wait', ''); return () => f.removeAttribute('data-guest-wait'); }, [signed]);
  const send = async () => {
    const f = form(); if (!f) return; setMsg(null);
    // the rest of the form first: the person sees what is missing before any email is sent
    const bad = [...f.elements].find((el) => !(el as HTMLInputElement).classList?.contains('ghost-req') && 'checkValidity' in el && !(el as HTMLInputElement).checkValidity()) as HTMLInputElement | undefined;
    if (bad) { bad.reportValidity(); return; }
    if ((name.match(/\p{L}/gu) ?? []).length < 2) { setMsg(t('Please write your name: the pro sees it.')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMsg(t('Please enter your email: the code and the answer of the pro come to it.')); return; }
    if (!agree) { setMsg(t('Please agree to the Terms of Use and Privacy Policy.')); return; }
    await sendCode(false);
  };
  const sendCode = async (again: boolean) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMsg(null); setInfo(null); setMany(false);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email: email.trim(), options: { data: { full_name: name, terms_version: LEGAL_VERSION } } });
    lock.current = false; setBusy(false);
    // Asked again within a minute, the mail server sends nothing, but the code on its way works: its field opens as after a send.
    const before = error && !again ? sentJustNow(error.message) : null;
    if (error && before === null) { setMany(!again && tooManyCodes(error.message)); setMsg(sendError(error.message, t)); return; }
    toCode({ email: email.trim(), name, at: before ?? Date.now(), n: Math.max(1, sends + (error ? 0 : 1)) });
    if (again) setInfo(t('We sent a new code. Use the code from the newest email: the old one no longer works.'));
  };
  const verify = async (code: string) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMsg(null); setInfo(null); const sb = supabaseBrowser();
    const { data, error } = await sb.auth.verifyOtp({ email: email.trim(), token: code, type: 'email' });
    if (error) { lock.current = false; setBusy(false); setMsg(verifyError(error.message, sentAt, sends, t)); return; }
    dropSent(); if (data.user) cameIn(data.user.id); // the form, its draft and its photos are this account's from now on
    await sb.rpc('accept_terms', { v: LEGAL_VERSION });
    await keepFirstLang(sb, data.user, lang);
    try { await form()?.nfFlush?.(); } catch { /* photos can be added later in the chat */ }
    lock.current = false; setSigned(true); setBusy(false);
    setTimeout(() => sendForm(form()), 150);
  };
  // Signed in: the name typed here goes with the form (kept if the account had no name yet).
  if (signed) return <div ref={box} hidden><input type="hidden" name="g_name" value={name} /></div>;
  return (
    <div ref={box} className="card step guest-step guest-wait">
      <h3><i>✉</i>{t('How to reach you')}</h3>
      <span className="mu sm">{t('No password and no separate sign-up page: we email you a 6-digit code, you type it here and the request is sent. When the pro answers, a link to the answer comes to this email.')}</span>
      <div className="row2">
        <label className="f">{t('Your name')}<input className="inp" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} value={name} onChange={(e) => setName(e.target.value)} data-guest="name" /></label>
        <label className="f">{t('Email')}<input className="inp" type="email" required autoComplete="email" placeholder="you@example.com" value={email} readOnly={step === 'code'} onChange={(e) => { setEmail(e.target.value); setMany(false); }} data-guest="email" /></label>
      </div>
      <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-guest="agree" />
        <span><Phrase text={t('I am 18 or older and agree to the {terms} and the {privacy}.')} parts={{ terms: <a href="/terms" target="_blank">{t('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{t('Privacy Policy')}</a> }} /></span></label>
      {/* holds the form back until the email is confirmed */}
      <input className="ghost-req" tabIndex={-1} aria-hidden required defaultValue="" />
      {msg && step !== 'code' && <div className="err" role="alert">{msg}</div>}
      {step === 'code'
        ? <GuestCode email={email.trim()} sentAt={sentAt} busy={busy} msg={msg} info={info} cta={t('Confirm and send')}
            onVerify={verify} onResend={() => sendCode(true)} onChange={() => { dropSent(); setStep('form'); setMsg(null); setInfo(null); setSends(0); }} />
        : <><button type="button" className="btn guest-go" disabled={busy} onClick={send}>{busy ? t('Sending…') : cta}</button>
            {many && <button type="button" className="btn ghost" onClick={() => { setMsg(null); toCode({ email: email.trim(), name, at: Date.now() - 60_000, n: 2 }); }}>{t('I have a code')}</button>}</>}
      <a className="xs" href={`/login?next=${encodeURIComponent(loginNext)}`}>{t('Already have an account? Sign in')} →</a>
    </div>
  );
}
