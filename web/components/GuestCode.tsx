'use client';
import { useEffect, useRef, useState } from 'react';
import { CODE_WAIT } from '@/lib/code-msg';
import { useT } from './I18n';

/**
 * The 6-digit code step of a guest request (booking form, call back, question): a labelled field that checks the
 * code by itself once 6 digits are in, a new code after a minute, and the same help as the sign-in page.
 * The parent sends and checks the code; this only shows the step.
 */
export default function GuestCode({ email, sentAt, busy, msg, info, cta, onVerify, onResend, onChange }: {
  email: string; sentAt: number; busy: boolean; msg: string | null; info: string | null; cta: string;
  onVerify: (code: string) => void; onResend: () => void; onChange: () => void;
}) {
  const t = useT();
  const [code, setCode] = useState(''); const [now, setNow] = useState(() => Date.now());
  const tried = useRef(''); const box = useRef<HTMLInputElement>(null);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  // A new code was sent: the field starts empty and gets the focus again.
  useEffect(() => { setCode(''); tried.current = ''; box.current?.focus(); }, [sentAt]);
  const left = Math.max(0, CODE_WAIT - Math.floor((now - sentAt) / 1000));
  const go = (d: string) => { if (d.length === 6 && !busy) { tried.current = d; onVerify(d); } };
  return (
    <div className="card formcard code-step pulse-green">
      <span>{t('We sent a code to')} <b>{email}</b>. {t('Type it here and your request is sent.')}</span>
      <label className="f">{t('Code from the email')}
        <input ref={box} className="inp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" value={code} placeholder="123456"
          aria-describedby="gcode-help" style={{ fontSize: 22, letterSpacing: '.3em' }}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(d); if (d.length === 6 && d !== tried.current) go(d); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(code); } }} /></label>
      {info && <div className="okmsg sm" role="status">{info}</div>}
      {msg && <div className="err" role="alert">{msg}</div>}
      <button type="button" className="btn" disabled={busy || code.length !== 6} onClick={() => go(code)}>{busy ? t('Checking…') : cta}</button>
      <span className="mu xs" id="gcode-help">{t('The code works for 1 hour. No email after a minute? Check Spam or Promotions.')}</span>
      <div className="chips">
        <button type="button" className="btn ghost sm" disabled={busy || left > 0} onClick={onResend}>{left > 0 ? t('Send a new code in {s} s', { s: left }) : t('Send a new code')}</button>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={onChange}>{t('Use a different email')}</button>
      </div>
    </div>
  );
}
