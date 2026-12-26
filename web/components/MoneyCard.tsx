import Link from 'next/link';
import MoneyToggle from './MoneyToggle';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-core';
import { lateWords } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usdShort } from '@/lib/money';
import type { Today } from '@/lib/pro-today';

/**
 * Money on Today: what clients owe the pro (every sent invoice not marked paid), the overdue part in words with the
 * oldest one's days (never by colour alone), and what the pro marked paid in the last 7 days. Each figure opens the
 * invoices; "Hide amounts" hides the sums on this device. NovaFides takes no payments: these are the pro's own records.
 */
export default function MoneyCard({ d, tr, lang, hide }: { d: Today; tr: T; lang: Lang; hide: boolean }) {
  if (!d.owedCount && !d.paid7?.count) return null;
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usdShort(n));
  const late = d.overdue; const oldest = late[0];
  // counted in the database when it can (every unpaid invoice), else from the list
  const lateN = d.overdueCount ?? late.length;
  const lateSum = d.overdueSum ?? late.reduce((n, v) => n + v.total, 0);
  return (
    <section className="card money-card" aria-labelledby="money-h">
      <div className="money-top"><h2 id="money-h" className="do-h">{tr('Money')}</h2><MoneyToggle hidden={hide} tr={tr} /></div>
      <Link className="money-fig" href="/account/invoices">
        <span className="money-k">{tr('Owed to you')}</span>
        <b className="num">{amt(d.owed)}</b>
        <span className="mu sm">{d.owedCount ? nForm(d.owedCount, lang, FORMS.invoices) : tr('nothing unpaid')}</span>
      </Link>
      {/* overdue in words (not by colour alone): one invoice by its number, several with the oldest one's days; shown
          whenever the database counts one, also when none of them is among the invoices read for the page */}
      {lateN > 0 && <Link className="money-late" href={lateN === 1 && oldest ? `/invoice/${oldest.id}` : '/account/invoices'}>
        ⚠ {lateN === 1 && oldest
          ? <><b>{lateWords(oldest, oldest.late, lang)}</b>: {tr('Invoice')} {oldest.number} · {amt(lateSum)}</>
          : <><b>{tr('Past due')}</b>: {nForm(lateN, lang, FORMS.invoices)} · {amt(lateSum)}{oldest ? <> · {lateWords(oldest, oldest.late, lang, true)}</> : null}</>}
      </Link>}
      {d.paid7 && <Link className="money-fig" href="/account/invoices#paid">
        <span className="money-k">{tr('Paid in the last 7 days')}</span>
        <b className="num">{amt(d.paid7.total)}</b>
        <span className="mu sm">{d.paid7.count ? tr('marked paid by you: {n}', { n: d.paid7.count }) : tr('none marked paid')}</span>
      </Link>}
      <Link className="money-all" href="/account/invoices">{tr('All invoices')} →</Link>
    </section>
  );
}
