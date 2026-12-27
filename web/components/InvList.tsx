/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-core';
import { invoiceStatus, invoiceWords } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usd } from '@/lib/money';
import { BILLS, howMany, moreHref } from '@/lib/more';
import { momentDayWords } from '@/lib/time';
import MoreLink from './MoreLink';

/** How many drafts, paid and void bills the address of a page asks for. */
export type BillsShown = { d?: string; p?: string; v?: string };

/** A list of invoices, each line opening its invoice: number, who it is for, the day, the sum and its state (in the office's
 *  list also who wrote it: `by`). The pro's own list and the company office's list both use it. */
export default function InvList({ xs, tr, lang, today, hide, id }: { xs: any[]; tr: T; lang: Lang; today: string; hide: boolean; /** what InvMore below it looks for */ id?: string }) {
  return (
    <ul className="inv-list" id={id}>{xs.map((v) => {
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

/** The foot of a list of bills that holds only the newest: `n` of `total` stand in the list with the id "bills-" and `k`, its name in the address. A list that is short from the start has none. */
export function InvMore({ path, sp, k, n, total }: { path: string; sp: BillsShown; k: keyof BillsShown; n: number; total: number | null }) {
  const many = howMany(sp[k], BILLS), more = total != null ? total > n : n >= many; if (!more && n <= BILLS.step) return null;
  return <MoreLink href={moreHref(path, { d: sp.d, p: sp.p, v: sp.v }, many, k, BILLS)} more={more} n={n} most={BILLS.most} list={`bills-${k}`} />;
}
