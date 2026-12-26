'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useT } from '@/components/I18n';
import { forget, waiting, type Made } from './kept';
import { OUT } from './words';

/** Under a bill in the list of a job's bills: what the pro typed for it and is not in it (after a press that got no answer, or never
 *  saved). It is still in this browser: a draft opens with it, a bill that went out needs a new one. */
export default function KeptBill({ uid, booking, bill }: { uid: string; booking: string; bill: Made }) {
  const t = useT(); const [at, setAt] = useState('');
  useEffect(() => {
    try { setAt(waiting(uid, booking, bill)?.at ?? ''); } catch { /* storage off */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!at) return null;
  return (
    <div className="note xs" role="status" style={{ marginBlock: 6 }}>
      {t(bill.status === 'draft' ? 'What you typed is not in this invoice yet.' : bill.status === 'sent' ? OUT : 'This invoice is already paid or void, so it cannot be changed.')}
      {/* (two buttons apart: a small text button takes 12 px around itself on a phone and would lie over the link above it) */}
      <div className="chips" style={{ marginTop: 8 }}>
        {bill.status === 'draft' && <Link className="btn sm" href={`/invoice/new?edit=${bill.id}`}>{t('Open it with your changes')}</Link>}
        <button type="button" className="btn ghost sm" onClick={() => { forget(at); setAt(''); }}>{t('Drop these changes')}</button>
      </div>
    </div>
  );
}
