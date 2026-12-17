'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { useT } from '@/components/I18n';
import { LEGAL_VERSION } from '@/lib/legal-short';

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
  const router = useRouter(); const t = useT();
  const codeRef = useRef<HTMLInputElement>(null);
  const tried = useRef('');
  const lock = useRef(false); // one send or check at a time, also between fast taps
  const offline = (m: string) => /failed to fetch|load failed|network|fetch/i.test(m);

  useEffect(() => { try { const e = localStorage.getItem(LAST); if (e && e.includes('@')) setLast(e); } catch { /* private mode */ } }, []);
  // The "Send a new code" countdown.
  useEffect(() => {
    if (step !== 'code') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  async function sendTo(addr: string, again = false) {
    setMsg(null); setInfo(null);
    if (!live) { setMsg(t('Demo mode: sign-in turns on when the database is connected.')); return; }
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email: addr, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}`, data: { terms_version: LEGAL_VERSION } },
    });
    lock.current = false; setBusy(false);
    if (error) {
      // The mail server allows one code a minute and a few an hour for each email address.
      setMsg(/security purposes|after \d+ seconds/i.test(error.message) ? t('A code was sent less than a minute ago. Wait a minute, then send a new one.')
        : /rate limit/i.test(error.message) ? t('Too many codes were sent to this email. Please wait an hour and try again, or use the last code you got.')
        : offline(error.message) ? t('No connection. Check the internet and try again.') : error.message);
      return;
    }
    // Count the codes sent to this address only (another address starts again).
    setSends((n) => (addr === email ? n + 1 : 1));
    setEmail(addr); setSentAt(Date.now()); setNow(Date.now()); setStep('code'); tried.current = '';
    if (again) { setCode(''); setInfo(t('We sent a new code. Use the code from the newest email: the old one no longer works.')); }
  }
  async function verify(token: string) {
    if (lock.current || token.length !== 6) return;
    lock.current = true; tried.current = token; setBusy(true); setMsg(null);
    const { error } = await supabaseBrowser().auth.verifyOtp({ email, token, type: 'email' });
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
    await supabaseBrowser().rpc('accept_terms', { v: LEGAL_VERSION });
    router.replace(next); router.refresh();
  }
  const left = Math.max(0, WAIT - Math.floor((now - sentAt) / 1000));

  if (step === 'email') return (
    <form className="card formcard login-card" onSubmit={(e) => { e.preventDefault(); sendTo(email.trim()); }}>
      {last && !email && <div className="login-last">
        <button type="button" className="btn" disabled={busy} onClick={() => sendTo(last)}>{t('Continue as {email}', { email: mask(last) })}</button>
        <button type="button" className="btn ghost sm" onClick={() => { setLast(null); try { localStorage.removeItem(LAST); } catch { /* */ } }}>{t('Use another email')}</button>
      </div>}
      {!(last && !email) && <>
        <label className="f">{t('Email')}<input className="inp login-inp" type="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus placeholder="you@example.com" /></label>
        {msg && <div className="err" role="alert">{msg}</div>}
        <button className="btn" disabled={busy}>{busy ? t('Sending…') : t('Send code')}</button>
      </>}
      {last && !email && msg && <div className="err" role="alert">{msg}</div>}
      <span className="mu xs">{t('We email you a 6-digit code. No password. New here? This creates your account.')}</span>
      <span className="mu xs">{t('By continuing you confirm you are 18 or older and agree to the')} <a href="/terms" target="_blank">{t('Terms of Use')}</a> {t('and the')} <a href="/privacy" target="_blank">{t('Privacy Policy')}</a>. {t('NovaFides is an information platform: prices, payment and the work are agreed between the client and the pro.')}</span>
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
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { setStep('email'); setMsg(null); setInfo(null); setCode(''); setSends(0); }}>{t('Change email')}</button>
      </div>
    </form>
  );
}
