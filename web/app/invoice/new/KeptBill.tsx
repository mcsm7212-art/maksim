'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useT } from '@/components/I18n';
import { drop, typedWords, waiting, type Held, type Made } from './kept';
import { Typed } from './TypedBefore';
import { JUST, OLD, OUT } from './words';

/** Under a bill in the list of a job's bills, and on its own page: what the pro typed for it and is not in it (after a press that got no
 *  answer, or never saved). It is still in this browser, and can be read here whatever has become of the bill: a draft opens with it (one
 *  that was changed since, beside it), a bill that went out needs a new one. */
export default function KeptBill({ uid, booking, bill, made }: { uid: string; booking: string; bill: Made; /** all the bills of the job, the newest first */ made: Pick<Made, 'id' | 'key'>[] }) {
  const t = useT(); const [all, setAll] = useState<Held[]>([]); const [just, setJust] = useState(false);
  const read = () => { let x: Held[] = []; try { x = waiting(uid, booking, bill, made); } catch { /* storage off */ } setAll(x); return x; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { read(); }, [bill.id, bill.rev, bill.status, made.length]);
  const x = all[0]; if (!x) return null;
  // Only what is read here is dropped: typed on in another tab since, it is shown again as it is now.
  const away = () => { const ok = drop(x); setJust(read().some((k) => k.place === x.place) && !ok); };
  return (
    <div className="note xs" role="status" style={{ marginBlock: 6 }}>
      {just && <><b>⚠ {t(JUST)}</b><br /></>}
      {t(bill.status === 'draft' ? (x.old ? OLD : 'What you typed is not in this invoice yet.') : bill.status === 'sent' ? OUT : 'This invoice is already paid or void, so it cannot be changed.')}
      <details open={just || undefined} style={{ marginTop: 6 }}><summary className="tap">{t('What you typed:')}</summary><Typed typed={typedWords(x)} site={bill.words} /></details>
      {/* (two buttons apart: a small text button takes 12 px around itself on a phone and would lie over the link above it) */}
      <div className="chips" style={{ marginTop: 8 }}>
        {bill.status === 'draft' && <Link className="btn sm" href={`/invoice/new?edit=${bill.id}`}>{t(x.old ? 'Open the draft and compare' : 'Open it with your changes')}</Link>}
        <button type="button" className="btn ghost sm" onClick={away}>{t('Drop these changes')}</button>
      </div>
    </div>
  );
}
