/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-core';
import { invoiceStatus, invoiceWords } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usd } from '@/lib/money';
import { momentDayWords } from '@/lib/time';

/** A list of invoices, each line opening its invoice: number, who it is for, the day, the sum and its state (in the office's
 *  list also who wrote it: `by`). The pro's own list and the company office's list both use it. */
export default function InvList({ xs, tr, lang, today, hide }: { xs: any[]; tr: T; lang: Lang; today: string; hide: boolean }) {
  return (
    <ul className="inv-list">{xs.map((v) => {
      const st = invoiceStatus(v, today);
      const day = v.status === 'paid' ? v.paid_at : v.status === 'void' ? v.voided_at : v.issued_at ?? v.created_at;
      return <li key={v.id}><Link href={`/invoice/${v.id}`}>
        <span className="inv-l"><b>{v.number}</b>{v.who && <span> · {v.who}</span>}
          <span className="mu xs">{v.by ? ` · ${v.by}` : ''}{day ? ` · ${momentDayWords(day, lang)}` : ''}{v.status === 'sent' && v.auto_remind === false ? ` · 🔕 ${tr('reminders off')}` : v.status === 'sent' && v.reminders ? ` · ${nForm(v.reminders, lang, FORMS.reminders)}` : ''}</span></span>
        <b className="num">{hide ? HIDDEN_AMOUNT : usd(v.total)}</b>
        <span className={`badge ${st.tone}`}>{st.tone === 'e' && v.status === 'sent' ? '⚠ ' : ''}{invoiceWords(v, today, lang, tr)}</span>
      </Link></li>;
    })}</ul>
  );
}
