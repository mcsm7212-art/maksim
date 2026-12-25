'use client';
import { useState } from 'react';
import { useT } from './I18n';

/** Send an invite link by text message, email, the phone's share sheet, or copy it. `text`: the words that go with it. */
export default function InviteShare({ url, title, text: words }: { url: string; title: string; text: string }) {
  const t = useT(); const [said, setSaid] = useState<'copied' | 'blocked' | null>(null);
  const text = `${words} ${url}`;
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title, text: words, url }); else { await navigator.clipboard.writeText(url); setSaid('copied'); } }
    catch (e) { if ((e as Error)?.name !== 'AbortError') setSaid('blocked'); } // (closing the share sheet is no error; a browser inside another app often blocks copying)
  };
  return (
    <span className="chips">
      <a className="btn ghost sm" href={`sms:?&body=${encodeURIComponent(text)}`}>💬 {t('SMS')}</a>
      <a className="btn ghost sm" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`}>✉ {t('Email')}</a>
      <button type="button" className="btn ghost sm" onClick={share}>{said === 'copied' ? `✓ ${t('Link copied')}` : `🔗 ${t('Copy link')}`}</button>
      <span className={said === 'blocked' ? 'mu xs' : 'sr-only'} role="status" style={said === 'blocked' ? { flexBasis: '100%', overflowWrap: 'anywhere' } : undefined}>{said === 'copied' ? t('Link copied') : said === 'blocked' ? `${t('This browser does not let the site copy. Press and hold the link:')} ${url}` : ''}</span>
    </span>
  );
}
