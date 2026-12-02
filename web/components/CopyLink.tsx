'use client';
import { useState } from 'react';
import { useT } from './I18n';

/** Copies a site link to the clipboard (or opens the phone's share sheet). */
export default function CopyLink({ url, label = 'Copy link' }: { url: string; label?: string }) {
  const t = useT(); const [done, setDone] = useState(false);
  const copy = async () => {
    const full = new URL(url, location.origin).toString();
    try { await navigator.clipboard.writeText(full); setDone(true); setTimeout(() => setDone(false), 2500); }
    catch { try { if (navigator.share) await navigator.share({ url: full }); } catch { /* cancelled */ } }
  };
  return <button type="button" className="btn ghost sm" onClick={copy}>{done ? `✓ ${t('Link copied')}` : `⧉ ${t(label)}`}</button>;
}
