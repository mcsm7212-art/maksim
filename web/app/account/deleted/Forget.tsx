'use client';
import { useEffect, useState } from 'react';
import { useT } from '@/components/I18n';
import { forgetDrafts } from '@/lib/drafts';

/** After the account is deleted (and only then), this browser forgets the unsent drafts it kept for it. The deletion
 *  leaves a mark for ten minutes ("nf_bye", read here in the browser): an old tab or the browser's history forgets
 *  nothing. The mark also says when some photos could not be removed. */
export default function Forget() {
  const t = useT();
  const [left, setLeft] = useState(false);
  useEffect(() => {
    const bye = document.cookie.split('; ').find((c) => c.startsWith('nf_bye='))?.slice(7);
    if (!bye) return;
    try { localStorage.removeItem('nf_owner'); } catch { /* storage off */ } forgetDrafts();
    if (bye === 'left') setLeft(true);
    // the mark is used once
    document.cookie = 'nf_bye=; Max-Age=0; path=/; SameSite=Lax';
  }, []);
  return left ? <p className="note">{t('Some of your photos could not be removed right away. Write to support@novafides.pro and we will remove them.')}</p> : null;
}
