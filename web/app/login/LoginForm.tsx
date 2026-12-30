'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { useLang, useT } from '@/components/I18n';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { dropSent, keepCut, keepSent, keptSent, sentJustNow, tooManyCodes } from '@/lib/code-kept';
import { CODE_WAIT as WAIT, linkUsed, noAnswer, sendError, verifyError } from '@/lib/code-msg';
import { keepFirstLang } from '@/lib/first-lang';
import { pageUid } from '@/lib/drafts';
import Phrase from '@/components/Phrase';
import { entryMode, entryQuery, type Entry } from './entry';

const LAST = 'nf_last_email'; // this device remembers who signed in last, for "Continue as …"
/** Where to go after the sign-in, with the place on that page which the link named ("#review"): the server that sent the person here
 *  does not see it, the browser keeps it in the address of this page. */
const place = (next: string) => (next.includes('#') || !/^#[\w-]{1,80}$/.test(location.hash) ? next : next + location.hash);
const mask = (e: string) => { const [u, d] = e.split('@'); return d ? `${u.slice(0, 1)}•••@${d}` : e; };

// Email sign-in with a 6-digit code (the link in the email works too). No passwords, no other fields:
// a name is asked later, only where it is needed (a request to a pro, a pro profile).
export default function LoginForm({ next, live, entry, existingOnly }: { next: string; live: boolean; entry?: Entry; existingOnly: boolean }) {
  const sentKey = entry ? `login:${entry}` : existingOnly ? 'login' : 'login:invite';
  const [email, setEmail] = useState('');
  const [last, setLast] = useState<string | null>(null);
  const [hid, setHid] = useState(false); // the code went to `last`, which this page shows with its first letter only (somebody else may be here now)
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
  const existingHint = lang === 'ru' ? 'Введите почту своего аккаунта. Для регистрации выберите роль выше.' : lang === 'es' ? 'Use el correo de su cuenta. Para registrarse elija un rol arriba.' : 'Use your account email. To register, choose a role above.';
  const codeRef = useRef<HTMLInputElement>(null);
  const tried = useRef(''), cut = useRef(''); // the code sent last by itself; the one whose answer did not come
  const lock = useRef(false); // one send or check at a time, also between fast taps

  useEffect(() => { try { const e = localStorage.getItem(LAST); if (e && e.includes('@')) setLast(e); } catch { /* private mode */ } }, []);
  // A code is on its way already (the phone loaded the page again while the person was in the mail program): its field comes back.
  useEffect(() => { const s = keptSent(sentKey); if (s) { setEmail(s.email); setHid(Boolean(s.hid)); setSentAt(s.at); setSends(s.n); setNow(Date.now()); setStep('code'); } }, [sentKey]);
  // The "Send a new code" countdown.
  useEffect(() => {
    if (step !== 'code') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  async function sendTo(addr: string, again = false, covered = again && hid) {
    setMsg(null); setInfo(null); setMany(false);
    if (!live) { setMsg(t('Demo mode: sign-in turns on when the database is connected.')); return; }
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email: addr, options: { shouldCreateUser: !existingOnly, emailRedirectTo: `${location.origin}/auth/callback?${entryQuery(place(next), entry)}`, data: { terms_version: LEGAL_VERSION } },
    });
    lock.current = false; setBusy(false);
    // The mail server allows one code a minute and a few an hour for each email address. Asked again within the minute, it sends
    // nothing, but the code on its way works: its field opens as after a send.
    const before = error && !again ? sentJustNow(error.message) : null;
    if (error && before === null) {
      setMany(tooManyCodes(error.message));
      setMsg(existingOnly && (error.code === 'otp_disabled' || error.code === 'signup_disabled') ? existingHint : sendError(error, t));
      return;
    }
    // Count the codes sent to this address only (another address starts again).
    const n = Math.max(1, (addr === email ? sends : 0) + (error ? 0 : 1)), at = before ?? Date.now();
    keepSent({ place: sentKey, email: addr, at, n, ...(covered ? { hid: true } : {}) });
    setSends(n); setEmail(addr); setHid(covered); setSentAt(at); setNow(Date.now()); setStep('code'); tried.current = '';
    if (again) { setCode(''); setInfo(t('We sent a new code. Use the code from the newest email: the old one no longer works.')); }
  }
  async function verify(token: string) {
    if (lock.current || token.length !== 6) return;
    lock.current = true; tried.current = token; setBusy(true); setMsg(null);
    const sb = supabaseBrowser(), out = keepCut(sentKey, token), before = out.again || cut.current === token;
    const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' }), user = error ? await linkUsed(sb, email) : data.user;
    if (error && !user) {
      lock.current = false; setBusy(false);
      setMsg(verifyError(error, sentAt, sends, t, before)); if (noAnswer(error)) cut.current = token; else out.undo();
      return;
    }
    // Signed in: the form stays locked until the next page opens.
    try { localStorage.setItem(LAST, email); } catch { /* private mode */ }
    dropSent();
    await sb.rpc('accept_terms', { v: LEGAL_VERSION });
    await keepFirstLang(sb, user, lang);
    if (entry) document.cookie = `nf_mode=${entryMode(entry)}; path=/; max-age=31536000; SameSite=Lax`;
    // This tab was another account's until now (its sign-in had ended): a new load, and nothing of its pages is left here.
    if (pageUid() && pageUid() !== user?.id) { location.replace(place(next)); return; }
    router.replace(place(next)); router.refresh();
  }
  const left = Math.max(0, WAIT - Math.floor((now - sentAt) / 1000));
  // No more codes this hour, but the last one may still be good (it came to another phone, or this page was closed): its field.
  const haveCode = () => {
    const x = { place: sentKey, email: email.trim() || (last ?? ''), at: Date.now() - WAIT * 1000, n: 2, ...(email.trim() ? {} : { hid: true }) };
    keepSent(x); setEmail(x.email); setHid(Boolean(x.hid)); setSentAt(x.at); setSends(x.n); setNow(Date.now()); setMsg(null); setMany(false); setStep('code');
  };

  // (`action`: a press that came before the page's script was there, which React hands on as soon as it is)
  const early = (f: FormData) => { const a = String(f.get('email') ?? '').trim(); if (a) setTimeout(() => { void sendTo(a); }, 0); };
  if (step === 'email') return (
    <form className="card formcard login-card" action={early} onSubmit={(e) => { e.preventDefault(); sendTo(email.trim()); }}>
      {last && !email && <div className="login-last">
        <button type="button" className="btn" disabled={busy} onClick={() => sendTo(last, false, true)}>{t('Continue as {email}', { email: mask(last) })}</button>
        <button type="button" className="btn ghost sm" onClick={() => { setLast(null); try { localStorage.removeItem(LAST); } catch { /* */ } }}>{t('Use another email')}</button>
      </div>}
      {!(last && !email) && <>
        <label className="f">{t('Email')}<input className="inp login-inp" name="email" type="email" inputMode="email" required value={email} onChange={(e) => { setEmail(e.target.value); setMany(false); }} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus={!existingOnly} placeholder="you@example.com" /></label>
        {msg && <div className="err" role="alert">{msg}</div>}
        <button className="btn" disabled={busy}>{busy ? t('Sending…') : t('Send code')}</button>
      </>}
      {last && !email && msg && <div className="err" role="alert">{msg}</div>}
      {many && <button type="button" className="btn ghost" onClick={haveCode}>{t('I have a code')}</button>}
      <span className="mu xs">{existingOnly
        ? existingHint
        : t('We email you a 6-digit code. No password. New here? This creates your account.')}</span>
      <span className="mu xs"><Phrase text={t('By continuing you confirm you are 18 or older and agree to the {terms} and the {privacy}.')} parts={{ terms: <a href="/terms" target="_blank">{t('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{t('Privacy Policy')}</a> }} /> {t('NovaFides is an information platform: prices, payment and the work are agreed between the client and the pro.')}</span>
    </form>
  );
  return (
    <form className="card formcard login-card" onSubmit={(e) => { e.preventDefault(); verify(code); }}>
      <p style={{ margin: 0 }}>{t('We sent a 6-digit code to')} <b className="login-addr">{hid ? mask(email) : email}</b>.</p>
      <label className="f">{t('Code from the email')}<input ref={codeRef} className="inp login-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" required value={code}
        onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(d); if (d.length === 6 && d !== tried.current) verify(d); }} placeholder="123456" aria-describedby="code-help" /></label>
      {info && <div className="okmsg sm" role="status">{info}</div>}
      {msg && <div className="err" role="alert">{msg}</div>}
      <button className="btn" disabled={busy || code.length !== 6}>{busy ? t('Checking…') : t('Sign in')}</button>
      <span className="mu xs" id="code-help">{t('The code works for 1 hour. No email after a minute? Check Spam or Promotions.')}</span>
      <div className="chips login-again">
        <button type="button" className="btn ghost sm" disabled={busy || left > 0} onClick={() => sendTo(email, true)}>{left > 0 ? t('Send a new code in {s} s', { s: left }) : t('Send a new code')}</button>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { dropSent(); setStep('email'); if (hid) setEmail(''); setHid(false); setMsg(null); setInfo(null); setCode(''); setSends(0); }}>{t('Change email')}</button>
      </div>
    </form>
  );
}
