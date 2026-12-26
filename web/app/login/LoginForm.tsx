'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { useLang, useT } from '@/components/I18n';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { dropSent, keepSent, keptSent, sentJustNow, tooManyCodes } from '@/lib/code-kept';
import { keepFirstLang } from '@/lib/first-lang';
import { pageUid } from '@/lib/drafts';
import Phrase from '@/components/Phrase';

const LAST = 'nf_last_email'; // this device remembers who signed in last, for "Continue as …"
const WAIT = 60;              // seconds before a new code can be sent (the mail server allows one a minute)
const LIFE = 60;              // minutes a code works (as the email says)
const mask = (e: string) => { const [u, d] = e.split('@'); return d ? `${u.slice(0, 1)}•••@${d}` : e; };

// Email sign-in with a 6-digit code (the link in the email works too). No passwords, no other fields:
// a name is asked later, only where it is needed (a request to a pro, a pro profile).
export default function LoginForm({ next, live }: { next: string; live: boolean }) {
  const [email, setEmail] = useState('');
  const [last, setLast] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [sends, setSends] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [many, setMany] = useState(false); // too many codes were asked for: the last one can still be typed
  const router = useRouter(); const t = useT(); const lang = useLang();
  const codeRef = useRef<HTMLInputElement>(null);
  const tried = useRef('');
  const lock = useRef(false); // one send or check at a time, also between fast taps
  const offline = (m: string) => /failed to fetch|load failed|network|fetch/i.test(m);

  useEffect(() => { try { const e = localStorage.getItem(LAST); if (e && e.includes('@')) setLast(e); } catch { /* private mode */ } }, []);
  // A code is on its way already (the phone loaded the page again while the person was in the mail program): its field comes back.
  useEffect(() => { const s = keptSent('login'); if (s) { setEmail(s.email); setSentAt(s.at); setSends(s.n); setNow(Date.now()); setStep('code'); } }, []);
  // The "Send a new code" countdown.
  useEffect(() => {
    if (step !== 'code') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  async function sendTo(addr: string, again = false) {
    setMsg(null); setInfo(null); setMany(false);
    if (!live) { setMsg(t('Demo mode: sign-in turns on when the database is connected.')); return; }
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email: addr, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}`, data: { terms_version: LEGAL_VERSION } },
    });
    lock.current = false; setBusy(false);
    // The mail server allows one code a minute and a few an hour for each email address. Asked again within the minute, it sends
    // nothing, but the code on its way works: its field opens as after a send.
    const before = error && !again ? sentJustNow(error.message) : null;
    if (error && before === null) {
      setMany(tooManyCodes(error.message));
      setMsg(sentJustNow(error.message) !== null ? t('A code was sent less than a minute ago. Wait a minute, then send a new one.')
        : tooManyCodes(error.message) ? t('Too many codes were sent to this email. Please wait an hour and try again, or use the last code you got.')
        : offline(error.message) ? t('No connection. Check the internet and try again.')
        : /invalid/i.test(error.message) ? t('This does not look like an email address. Check it and try again.') : t('The code was not sent. Check the connection and try again.'));
      return;
    }
    // Count the codes sent to this address only (another address starts again).
    const n = Math.max(1, (addr === email ? sends : 0) + (error ? 0 : 1)), at = before ?? Date.now();
    keepSent({ place: 'login', email: addr, at, n });
    setSends(n); setEmail(addr); setSentAt(at); setNow(Date.now()); setStep('code'); tried.current = '';
    if (again) { setCode(''); setInfo(t('We sent a new code. Use the code from the newest email: the old one no longer works.')); }
  }
  async function verify(token: string) {
    if (lock.current || token.length !== 6) return;
    lock.current = true; tried.current = token; setBusy(true); setMsg(null);
    const sb = supabaseBrowser();
    const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) {
      lock.current = false; setBusy(false);
      // The server says only "expired or invalid", so tell the two apart by the time the code was sent.
      setMsg(offline(error.message) ? t('No connection. Check the internet and try again.')
        : Date.now() - sentAt > LIFE * 60_000 ? t('This code has expired. Send a new code below.')
        : /too many|rate/i.test(error.message) ? t('Too many tries. Wait a few minutes, then try again or send a new code.')
        : sends > 1 ? t('That code is not right. Use the code from the newest email.')
        : t('That code is not right. Check the 6 digits and try again.'));
      return;
    }
    // Signed in: the form stays locked until the next page opens.
    try { localStorage.setItem(LAST, email); } catch { /* private mode */ }
    dropSent();
    await sb.rpc('accept_terms', { v: LEGAL_VERSION });
    await keepFirstLang(sb, data.user, lang);
    // This tab was another account's until now (its sign-in had ended): a new load, and nothing of its pages is left here.
    if (pageUid() && pageUid() !== data.user?.id) { location.replace(next); return; }
    router.replace(next); router.refresh();
  }
  const left = Math.max(0, WAIT - Math.floor((now - sentAt) / 1000));
  // No more codes this hour, but the last one may still be good (it came to another phone, or this page was closed): its field.
  const haveCode = () => {
    const x = { place: 'login', email: email.trim() || (last ?? ''), at: Date.now() - WAIT * 1000, n: 2 };
    keepSent(x); setEmail(x.email); setSentAt(x.at); setSends(x.n); setNow(Date.now()); setMsg(null); setMany(false); setStep('code');
  };

  if (step === 'email') return (
    <form className="card formcard login-card" onSubmit={(e) => { e.preventDefault(); sendTo(email.trim()); }}>
      {last && !email && <div className="login-last">
        <button type="button" className="btn" disabled={busy} onClick={() => sendTo(last)}>{t('Continue as {email}', { email: mask(last) })}</button>
        <button type="button" className="btn ghost sm" onClick={() => { setLast(null); try { localStorage.removeItem(LAST); } catch { /* */ } }}>{t('Use another email')}</button>
      </div>}
      {!(last && !email) && <>
        <label className="f">{t('Email')}<input className="inp login-inp" type="email" inputMode="email" required value={email} onChange={(e) => { setEmail(e.target.value); setMany(false); }} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus placeholder="you@example.com" /></label>
        {msg && <div className="err" role="alert">{msg}</div>}
        <button className="btn" disabled={busy}>{busy ? t('Sending…') : t('Send code')}</button>
      </>}
      {last && !email && msg && <div className="err" role="alert">{msg}</div>}
      {many && <button type="button" className="btn ghost" onClick={haveCode}>{t('I have a code')}</button>}
      <span className="mu xs">{t('We email you a 6-digit code. No password. New here? This creates your account.')}</span>
      <span className="mu xs"><Phrase text={t('By continuing you confirm you are 18 or older and agree to the {terms} and the {privacy}.')} parts={{ terms: <a href="/terms" target="_blank">{t('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{t('Privacy Policy')}</a> }} /> {t('NovaFides is an information platform: prices, payment and the work are agreed between the client and the pro.')}</span>
    </form>
  );
  return (
    <form className="card formcard login-card" onSubmit={(e) => { e.preventDefault(); verify(code); }}>
      <p style={{ margin: 0 }}>{t('We sent a 6-digit code to')} <b className="login-addr">{email}</b>.</p>
      <label className="f">{t('Code from the email')}<input ref={codeRef} className="inp login-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" required value={code}
        onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(d); if (d.length === 6 && d !== tried.current) verify(d); }} placeholder="123456" aria-describedby="code-help" /></label>
      {info && <div className="okmsg sm" role="status">{info}</div>}
      {msg && <div className="err" role="alert">{msg}</div>}
      <button className="btn" disabled={busy || code.length !== 6}>{busy ? t('Checking…') : t('Sign in')}</button>
      <span className="mu xs" id="code-help">{t('The code works for 1 hour. No email after a minute? Check Spam or Promotions.')}</span>
      <div className="chips login-again">
        <button type="button" className="btn ghost sm" disabled={busy || left > 0} onClick={() => sendTo(email, true)}>{left > 0 ? t('Send a new code in {s} s', { s: left }) : t('Send a new code')}</button>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { dropSent(); setStep('email'); setMsg(null); setInfo(null); setCode(''); setSends(0); }}>{t('Change email')}</button>
      </div>
    </form>
  );
}
