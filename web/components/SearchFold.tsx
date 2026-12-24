'use client';
import { useState } from 'react';
import { useT } from './I18n';

/**
 * Phones, after a search: the search box folds into one word, "Change", beside the page heading (which already says what
 * and where), so the first pros show on the first screen; a tap opens the full box with the words and place kept. Wide
 * screens always show the box (the fold is phone-only CSS), and danger warnings (`between`) stay outside it, on the page.
 */
export default function SearchFold({ summary, folded, head, between, children }: { summary: string; folded: boolean; head: React.ReactNode; between?: React.ReactNode; children: React.ReactNode }) {
  const t = useT(); const [open, setOpen] = useState(!folded);
  const unfold = () => { setOpen(true); setTimeout(() => document.querySelector<HTMLInputElement>('.sfold .sbox input[name="q"]')?.focus(), 0); };
  return (
    <div className={`sfold${open ? '' : ' fold'}`}>
      <div className="sfold-head">{head}{!open && <button type="button" className="sfold-bar" onClick={unfold} aria-label={`${t('Change')}: ${summary}`}>{t('Change')}</button>}</div>
      {between}
      <div className="sfold-box">{children}</div>
    </div>
  );
}
