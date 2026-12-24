'use client';
import { useState } from 'react';
import { useT } from './I18n';

/**
 * Phones, after a search: the search box folds into one word, "Change", beside the page heading (which already says what
 * and where), so the first pros show on the first screen; a tap opens the full box with the words and place kept. Wide
 * screens always show the box (the fold is phone-only CSS), and danger warnings (`between`) stay outside it, on the page.
 * `href`: the same page with the box open, for a tap before this script has loaded.
 */
export default function SearchFold({ summary, folded, href, head, between, children }: { summary: string; folded: boolean; href: string; head: React.ReactNode; between?: React.ReactNode; children: React.ReactNode }) {
  const t = useT(); const [open, setOpen] = useState(!folded);
  const unfold = (e: React.MouseEvent) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); setOpen(true); setTimeout(() => document.querySelector<HTMLInputElement>('.sfold .sbox input[name="q"]')?.focus(), 0); };
  return (
    <div className={`sfold${open ? '' : ' fold'}`}>
      <div className="sfold-head">{head}{!open && <a className="sfold-bar" href={href} onClick={unfold} aria-label={`${t('Change')}: ${summary}`}>{t('Change')}</a>}</div>
      {between}
      <div className="sfold-box">{children}</div>
    </div>
  );
}
