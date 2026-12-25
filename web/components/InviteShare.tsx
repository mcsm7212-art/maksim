'use client';
import { useState } from 'react';
import { useT } from './I18n';

/** Send an invite link by text message, email, the phone's share sheet, or copy it. `text`: the words that go with it. */
export default function InviteShare({ url, title, text: words }: { url: string; title: string; text: string }) {
  const t = useT(); const [copied, setCopied] = useState(false);
  const text = `${words} ${url}`;
  return (
    <span className="chips">
      <a className="btn ghost sm" href={`sms:?&body=${encodeURIComponent(text)}`}>💬 {t('SMS')}</a>
      <a className="btn ghost sm" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`}>✉ {t('Email')}</a>
      <button type="button" className="btn ghost sm" onClick={async () => { try { if (navigator.share) await navigator.share({ title, text: words, url }); else { await navigator.clipboard.writeText(url); setCopied(true); } } catch { /* cancelled */ } }}>
        {copied ? `✓ ${t('Link copied')}` : `🔗 ${t('Copy link')}`}</button>
      <span className="sr-only" role="status">{copied ? t('Link copied') : ''}</span>
    </span>
  );
}
