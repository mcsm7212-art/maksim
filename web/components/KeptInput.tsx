'use client';
import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n';
import { unsent } from '@/lib/drafts';

/**
 * A text field whose unsaved text survives a reload or leaving the page: kept in this browser under nf_draft_<draft>
 * (forgotten on sign-out with the other drafts) until the page shows it saved.
 */
export default function KeptInput({ draft, defaultValue = '', ...rest }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange'> & { draft: string; defaultValue?: string }) {
  const t = useT(); const key = `nf_draft_${draft}`;
  const [v, setV] = useState(defaultValue); const [back, setBack] = useState(false);
  const saved = useRef(defaultValue);
  useEffect(() => {
    try { const d = unsent.getItem(key); if (d != null && d !== defaultValue) { setV(d); setBack(true); } else if (d != null) unsent.removeItem(key); } catch { /* storage off */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // the page came back with the text saved: the draft is done
  useEffect(() => {
    if (defaultValue === saved.current) return;
    saved.current = defaultValue;
    if (v === defaultValue) { try { unsent.removeItem(key); } catch { /* storage off */ } setBack(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultValue]);
  const change = (x: string) => { setV(x); try { if (x === saved.current) unsent.removeItem(key); else unsent.setItem(key, x); } catch { /* storage off */ } };
  return <>
    <input {...rest} value={v} onChange={(e) => change(e.target.value)} />
    {back && <span className="mu xs kept-back" role="status">{t('Not saved yet: your unsaved text is back.')}</span>}
  </>;
}
