'use client';
import { useEffect, useRef, useState } from 'react';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { supabaseBrowser } from '@/lib/supabase/client';
import { useLang, useT } from './I18n';
import { sendForm } from '@/lib/keep-form';
import { linkUsed, noAnswer, sendError, verifyError } from '@/lib/code-msg';
import { dropSent, keepCut, keepSent, keepTick, keptSent, sentJustNow, tooManyCodes, type SentCode } from '@/lib/code-kept';
import { keepFirstLang } from '@/lib/first-lang';
import { afterOut, cameIn, keepInTab } from '@/lib/drafts';
import { nameError } from '@/lib/first-name';
import GuestCode from './GuestCode';
import Phrase from './Phrase';

/** The name and the email of a guest who has not sent anything yet: they stay in this tab, for every form of this kind, like the words of the
 *  form itself (a reload, another language, a look at another page). Never the tick: that is given anew. Forgotten with the drafts (lib/drafts). */
const WHO = 'nf_book_guest';
const readWho = (): { name?: string; email?: string } => { afterOut(); try { return (JSON.parse(sessionStorage.getItem(WHO) ?? '{}') as object | null) ?? {}; } catch { return {}; } };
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
  const cut = useRef(''); // the code whose answer did not come
  const keepWho = (x: { name: string; email: string }) => { try { if (x.name || x.email) keepInTab(WHO, JSON.stringify(x)); else sessionStorage.removeItem(WHO); } catch { /* storage off */ } };
  // What is missing in this part is said by the page itself, beside its field, from the first press on: the browser's own bubble
  // speaks the language of the browser, not of the page.
  const [tried, setTried] = useState(false);
  const lack = {
    name: nameError(name),
    email: !email.trim() ? 'Please enter your email: the code and the answer of the pro come to it.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && 'This does not look like an email address. Check it and try again.',
    agree: !agree && 'Please agree to the Terms of Use and Privacy Policy.',
  };
  const quiet = (e: React.FormEvent) => e.preventDefault(); // no bubble (Enter in a field asks the browser to check the form)
  const say = (k: keyof typeof lack) => tried && (step === 'form' || k === 'agree') && lack[k] ? { note: <span className="err" id={`guest-${k}`}>{t(lack[k])}</span>, has: { 'aria-invalid': true, 'aria-describedby': `guest-${k}` } as const } : { note: null, has: {} };
  // The step of the code, as it is after a send. It is kept in this tab: the person goes to the mail program for the code, and the
  // phone may load the page again. The box "I agree" stays as it is: it was ticked before the code was sent, and may have been unticked since.
  const toCode = (x: Omit<SentCode, 'place'>) => { keepSent({ ...x, place: loginNext }); setEmail(x.email); setName(x.name ?? ''); setSends(x.n); setSentAt(x.at); setMany(false); setStep('code'); };
  useEffect(() => { if (step === 'code') keepTick(loginNext, agree); }, [agree, step, sentAt, loginNext]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const s = keptSent(loginNext), w = readWho(); if (s) { toCode(s); setAgree(!s.off); } else { if (w.name) setName((x) => x || String(w.name)); if (w.email) setEmail((x) => x || String(w.email)); } }, []);
  const form = () => box.current?.closest('form') ?? null;
  // Safari before 15.4 has no :has(): the open gate also marks its form, so the form's own send button is hidden there too.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const f = form(); if (!f || signed) return; f.setAttribute('data-guest-wait', ''); return () => f.removeAttribute('data-guest-wait'); }, [signed]);
  const send = async () => {
    const f = form(); if (!f) return; setMsg(null);
    // the rest of the form first: the person sees what is missing before any email is sent
    const bad = [...f.elements].find((el) => !box.current?.contains(el) && 'checkValidity' in el && !(el as HTMLInputElement).checkValidity()) as HTMLInputElement | undefined;
    if (bad) { bad.reportValidity(); return; }
    setTried(true); const first = (['name', 'email', 'agree'] as const).find((k) => lack[k]);
    if (first) { box.current?.querySelector<HTMLElement>(`[data-guest="${first}"]`)?.focus(); return; }
    await sendCode(false);
  };
  const sendCode = async (again: boolean) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMsg(null); setInfo(null); setMany(false);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email: email.trim(), options: { data: { full_name: name, terms_version: LEGAL_VERSION } } });
    lock.current = false; setBusy(false);
    // Asked again within a minute, the mail server sends nothing, but the code on its way works: its field opens as after a send.
    const before = error && !again ? sentJustNow(error.message) : null;
    if (error && before === null) { setMany(!again && tooManyCodes(error.message)); setMsg(sendError(error, t)); return; }
    toCode({ email: email.trim(), name, at: before ?? Date.now(), n: Math.max(1, sends + (error ? 0 : 1)) });
    if (again) setInfo(t('We sent a new code. Use the code from the newest email: the old one no longer works.'));
  };
  const verify = async (code: string) => {
    if (lock.current) return;
    // The box can be unticked while the code is on its way: nothing is sent then, and its line says why (the code stays good for the next press).
    if (!agree) { setTried(true); setInfo(null); setMsg(null); box.current?.querySelector<HTMLElement>('[data-guest="agree"]')?.focus(); return; }
    lock.current = true; setBusy(true); setMsg(null); setInfo(null); const sb = supabaseBrowser(), out = keepCut(loginNext, code), before = out.again || cut.current === code;
    const { data, error } = await sb.auth.verifyOtp({ email: email.trim(), token: code, type: 'email' }), user = error ? await linkUsed(sb, email) : data.user;
    if (error && !user) { lock.current = false; setBusy(false); setMsg(verifyError(error, sentAt, sends, t, before)); if (noAnswer(error)) cut.current = code; else out.undo(); return; }
    dropSent(); try { sessionStorage.removeItem(WHO); } catch { /* storage off */ } if (user) cameIn(user.id); // the form, its draft and its photos are this account's from now on
    await sb.rpc('accept_terms', { v: LEGAL_VERSION });
    await keepFirstLang(sb, user, lang);
    lock.current = false; setSigned(true); setBusy(false);
    setTimeout(() => sendForm(form()), 150);
  };
  // Signed in: the name typed here goes with the form (kept if the account had no name yet).
  if (signed) return <div ref={box} hidden><input type="hidden" name="g_name" value={name} /></div>;
  const lacks = { name: say('name'), email: say('email'), agree: say('agree') };
  return (
    <div ref={box} className="card step guest-step guest-wait">
      <h2><i>✉</i>{t('How to reach you')}</h2>
      <span className="mu sm">{t('No password and no separate sign-up page: we email you a 6-digit code, you type it here and the request is sent. When the pro answers, a link to the answer comes to this email.')}</span>
      <div className="row2">
        <div className="guest-f"><label className="f">{t('Your name')}<input className="inp" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} value={name} onChange={(e) => { setName(e.target.value); keepWho({ name: e.target.value, email }); }} onInvalid={quiet} {...lacks.name.has} data-guest="name" /></label>{lacks.name.note}</div>
        <div className="guest-f"><label className="f">{t('Email')}<input className="inp" type="email" required autoComplete="email" placeholder="you@example.com" value={email} readOnly={step === 'code'} onChange={(e) => { setEmail(e.target.value); keepWho({ name, email: e.target.value }); setMany(false); }} onInvalid={quiet} {...lacks.email.has} data-guest="email" /></label>{lacks.email.note}</div>
      </div>
      <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} {...lacks.agree.has} data-guest="agree" />
        <span><Phrase text={t('I am 18 or older and agree to the {terms} and the {privacy}.')} parts={{ terms: <a href="/terms" target="_blank">{t('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{t('Privacy Policy')}</a> }} /></span></label>
      {lacks.agree.note}
      {/* holds the form back until the email is confirmed; Enter in any field is a press on the button of this part (then: to the code) */}
      <input className="ghost-req" tabIndex={-1} aria-hidden required defaultValue="" onInvalid={(e) => { quiet(e); if (step === 'code') box.current?.querySelector<HTMLElement>('.code-step input')?.focus(); else if (!busy) void send(); }} />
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
