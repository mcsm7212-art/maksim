'use client';
import { useT } from '@/components/I18n';
import { KIND_LABEL, type BillWords } from '@/lib/invoices';
import { usd } from '@/lib/money';
import { apart, typedWords, type Held } from './kept';
import { ALSO, JUST, OLD } from './words';
import Spoken from '@/components/Spoken';

const SAY = { items: 'Lines', tax_rate: 'Sales tax on materials, %', due_days: 'When is it due?', payment_instructions: 'How the client can pay', notes: 'Notes for the client' } as const;
/** What was typed for a bill, only the parts that `site` says in another way. */
export function Typed({ typed, site }: { typed: BillWords; site: BillWords }) {
  const t = useT();
  const words = (k: keyof BillWords) => (k === 'items' ? typed.items.map((l) => `${t(KIND_LABEL[l.kind])}: ${l.description || '—'} · ${Number.isNaN(l.qty) ? '—' : l.qty} × ${Number.isNaN(l.price) ? '—' : usd(Math.abs(l.price))}`).join('\n')
    : k === 'due_days' ? (typed.due_days ? t('{n} days after it is sent', { n: typed.due_days }) : t('When the client gets it')) : String(typed[k] ?? '')) || '—';
  return <dl className="inv-facts">{apart(typed, site).map((k) => <div key={k}><dt>{t(SAY[k])}</dt><dd className="user-text" style={{ whiteSpace: 'pre-wrap' }}><Spoken text={words(k)} /></dd></div>)}</dl>;
}

/** Beside the form of a bill: what the pro typed for it before somebody changed the draft, or in another tab, and the two ways to go on.
 *  Nothing of it is put into the form, and nothing is dropped, unasked. */
export default function TypedBefore({ kept, now, asOpened, just, use, drop }: {
  kept: Held; /** what the form says now */ now: BillWords; /** and is that still what the page opened with? */ asOpened: boolean;
  /** it was typed on in another tab a moment ago */ just: boolean; use: () => void; drop: () => void;
}) {
  const t = useT();
  return (
    <div className="card formcard typed-before" role="status">
      {just && <b className="sm">⚠ {t(JUST)}</b>}
      <span className="sm">{t(kept.old ? OLD : ALSO)}{kept.old && asOpened && <>{' '}{t('The form shows the draft as it is now.')}</>}</span>
      <b className="sm">{t('What you typed:')}</b>
      <Typed typed={typedWords(kept)} site={now} />
      <span className="mu xs">{t('If you put it into the form, it takes the place of the lines and the words that stand there now.')}</span>
      <div className="chips">
        <button type="button" className="btn ghost sm wrapbtn" onClick={use}>{t('Put what I typed into the form')}</button>
        <button type="button" className="btn ghost sm" onClick={drop}>{t('Drop these changes')}</button>
      </div>
    </div>
  );
}
