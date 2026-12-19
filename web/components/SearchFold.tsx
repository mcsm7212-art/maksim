'use client';
import { useState } from 'react';
import Icon from './Icon';
import { useT } from './I18n';

/**
 * Phones, after a search: the search box folds into one line ("Water heater repair · 95112 · Change"), so the first
 * pros show on the first screen; a tap opens the full box with the words and place kept. Wide screens always show the
 * box (the fold is phone-only CSS), and danger warnings stay outside it, on the page.
 */
export default function SearchFold({ summary, folded, children }: { summary: string; folded: boolean; children: React.ReactNode }) {
  const t = useT(); const [open, setOpen] = useState(!folded);
  const unfold = () => { setOpen(true); setTimeout(() => document.querySelector<HTMLInputElement>('.sfold .sbox input[name="q"]')?.focus(), 0); };
  return (
    <div className={`sfold${open ? '' : ' fold'}`}>
      {!open && <button type="button" className="sfold-bar" onClick={unfold} aria-label={`${t('Change')}: ${summary}`}>
        <Icon name="search" size={18} /><span className="sfold-q">{summary}</span><span className="sfold-edit" aria-hidden>{t('Change')}</span>
      </button>}
      <div className="sfold-box">{children}</div>
    </div>
  );
}
