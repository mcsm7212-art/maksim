'use client';
import { useT } from '@/components/I18n';
import { KIND_LABEL, type BillWords } from '@/lib/invoices';
import { usd } from '@/lib/money';
import { apart } from './kept';
import { OLD } from './words';

/** Beside a draft that somebody changed after the pro had typed here: what the pro typed and the form does not say, and the two ways
 *  to go on. Nothing of it is put into the form, and nothing is dropped, unasked. */
export default function TypedBefore({ typed, site, use, drop }: { typed: BillWords; /** what the form says now */ site: BillWords; use: () => void; drop: () => void }) {
  const t = useT(); const parts = apart(typed, site); if (!parts.length) return null; // (all of it is in the form by now)
  const say = { items: 'Lines', tax_rate: 'Sales tax on materials, %', due_days: 'When is it due?', payment_instructions: 'How the client can pay', notes: 'Notes for the client' } as const;
  const words = (k: keyof BillWords) => (k === 'items' ? typed.items.map((l) => `${t(KIND_LABEL[l.kind])}: ${l.description || '—'} · ${Number.isNaN(l.qty) ? '—' : l.qty} × ${Number.isNaN(l.price) ? '—' : usd(Math.abs(l.price))}`).join('\n')
    : k === 'due_days' ? (typed.due_days ? t('{n} days after it is sent', { n: typed.due_days }) : t('When the client gets it')) : String(typed[k] ?? '')) || '—';
  return (
    <div className="card formcard typed-before" role="status">
      <span className="sm">{t(OLD)}{' '}{t('The form shows the draft as it is now.')}</span>
      <b className="sm">{t('What you typed:')}</b>
      <dl className="inv-facts">{parts.map((k) => <div key={k}><dt>{t(say[k])}</dt><dd className="user-text" style={{ whiteSpace: 'pre-wrap' }}>{words(k)}</dd></div>)}</dl>
      <span className="mu xs">{t('If you put it into the form, it takes the place of the lines and the words that stand there now.')}</span>
      <div className="chips">
        <button type="button" className="btn ghost sm wrapbtn" onClick={use}>{t('Put what I typed into the form')}</button>
        <button type="button" className="btn ghost sm" onClick={drop}>{t('Drop these changes')}</button>
      </div>
    </div>
  );
}
