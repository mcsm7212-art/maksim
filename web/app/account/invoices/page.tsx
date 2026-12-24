/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, makeT, nForm, type Lang, type T } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { invoiceStatus, invoiceWords, overdueDays } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usd, usdShort } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { momentDayWords, pacificToday } from '@/lib/time';
import MoneyToggle from '@/components/MoneyToggle';

export async function generateMetadata() { return { title: makeT(await getLang())('My invoices') }; }

/**
 * The pro's own invoices in one list (a company's invoices are its office's, on the company board): what clients owe,
 * overdue first and the oldest first, then drafts not sent, then what was marked paid (newest first), then void ones.
 * Each line opens its invoice. "Hide amounts" hides the sums on this device.
 */
export default async function InvoicesPage() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr('My invoices')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/account/invoices');
  // a client's own bills have their own page (My bills)
  if (!me.pro) redirect(me.role === 'client' ? '/account/bills' : '/account');
  const sb = await supabaseServer();
  // The unpaid invoices oldest first (an old debt never drops off the list), the drafts and the latest paid or voided
  // ones on their own; what is owed and paid lately is summed in the database, whatever the lists show (Codex Part 7
  // review 2: a list stops at 1,000 rows).
  const cols = 'id, number, total, status, issued_at, due_days, client_paid_at, paid_at, voided_at, created_at, reminders, reminded_at, auto_remind, sent_as, client:profiles!invoices_client_id_fkey(full_name)';
  const mine = () => sb.from('invoices').select(cols).eq('pro_id', me.id).is('company_id', null);
  const [{ data: sent }, { data: draft }, { data: closed }, { data: totals }] = await Promise.all([
    mine().eq('status', 'sent').order('issued_at', { ascending: true }).limit(1000),
    mine().eq('status', 'draft').order('created_at', { ascending: false }).limit(200),
    mine().in('status', ['paid', 'void']).order('created_at', { ascending: false }).limit(500),
    sb.rpc('my_invoice_totals'),
  ]);
  const data = [...(sent ?? []), ...(draft ?? []), ...(closed ?? [])];
  const tot = totals && typeof totals === 'object' ? (totals as { owed: number | string; owed_n: number; late?: number | string; late_n?: number; paid7: number | string; paid30: number | string }) : null;
  const hide = await moneyHidden();
  const today = pacificToday();
  const all = ((data ?? []) as any[]).map((v) => ({ ...v, total: Number(v.total), late: overdueDays(v, today),
    who: (v.sent_as && typeof v.sent_as === 'object' ? v.sent_as.bill : null) ?? v.client?.full_name ?? null }));
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  // what clients owe: overdue first (the longest overdue first), then the oldest first
  const unpaid = all.filter((v) => v.status === 'sent').sort((a, b) => b.late - a.late || at(a.issued_at) - at(b.issued_at));
  const drafts = all.filter((v) => v.status === 'draft');
  const paid = all.filter((v) => v.status === 'paid').sort((a, b) => at(b.paid_at) - at(a.paid_at));
  const voided = all.filter((v) => v.status === 'void');
  const sum = (xs: any[]) => xs.reduce((n, v) => n + v.total, 0);
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usdShort(n));
  const since = (days: number) => paid.filter((v) => at(v.paid_at) >= Date.now() - days * 864e5);
  const owed = tot ? Number(tot.owed) : sum(unpaid); const owedN = tot ? Number(tot.owed_n) : unpaid.length;
  const paid7 = tot ? Number(tot.paid7) : sum(since(7)); const paid30 = tot ? Number(tot.paid30) : sum(since(30));
  const late = unpaid.filter((v) => v.late > 0 && !v.client_paid_at);
  const lateSum = tot?.late != null ? Number(tot.late) : sum(late); const lateN = tot?.late_n != null ? Number(tot.late_n) : late.length;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow"><Link href="/account">{tr('Today')}</Link> · {tr('My invoices')}</div>
      <div className="inv-head"><h1 style={{ margin: 0 }}>{tr('My invoices')}</h1><MoneyToggle hidden={hide} tr={tr} /></div>
      <p className="mu sm">{tr('Your own records: NovaFides takes no payments. Mark an invoice paid when the money arrives.')}</p>

      <div className="money-sum">
        <div className="money-fig"><span className="money-k">{tr('Owed to you')}</span><b className="num">{amt(owed)}</b><span className="mu sm">{owedN ? nForm(owedN, lang, FORMS.invoices) : tr('nothing unpaid')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Overdue')}</span><b className="num">{amt(lateSum)}</b><span className="mu sm">{lateN ? nForm(lateN, lang, FORMS.invoices) : tr('none')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Paid in the last 7 days')}</span><b className="num">{amt(paid7)}</b><span className="mu sm">{tr('30 days')}: {amt(paid30)}</span></div>
      </div>

      <h2 className="inv-h">{tr('Waiting for payment')} <span className="mu sm">({owedN})</span></h2>
      {unpaid.length ? <InvList xs={unpaid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No unpaid invoices.')}</p>}
      {/* the list shows the oldest 1,000; the sums above count them all */}
      {owedN > unpaid.length && unpaid.length > 0 && <p className="mu xs">{tr('Shown: the {n} oldest. Mark the paid ones paid to see the rest here.', { n: unpaid.length })}</p>}

      {drafts.length > 0 && <><h2 className="inv-h">{tr('Drafts, not sent')} <span className="mu sm">({drafts.length})</span></h2>
        <InvList xs={drafts} tr={tr} lang={lang} today={today} hide={hide} /></>}

      <h2 className="inv-h" id="paid">{tr('Paid')} <span className="mu sm">({paid.length})</span></h2>
      {paid.length ? <InvList xs={paid.slice(0, 100)} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No paid invoices yet.')}</p>}

      {voided.length > 0 && <details className="inv-void"><summary>{tr('Void')} ({voided.length})</summary>
        <InvList xs={voided} tr={tr} lang={lang} today={today} hide={hide} /></details>}
    </div></section>
  );
}

function InvList({ xs, tr, lang, today, hide }: { xs: any[]; tr: T; lang: Lang; today: string; hide: boolean }) {
  return (
    <ul className="inv-list">{xs.map((v) => {
      const st = invoiceStatus(v, today);
      const day = v.status === 'paid' ? v.paid_at : v.status === 'void' ? v.voided_at : v.issued_at ?? v.created_at;
      return <li key={v.id}><Link href={`/invoice/${v.id}`}>
        <span className="inv-l"><b>{v.number}</b>{v.who && <span> · {v.who}</span>}
          <span className="mu xs">{day ? ` · ${momentDayWords(day, lang)}` : ''}{v.status === 'sent' && v.auto_remind === false ? ` · 🔕 ${tr('reminders off')}` : v.status === 'sent' && v.reminders ? ` · ${nForm(v.reminders, lang, FORMS.reminders)}` : ''}</span></span>
        <b className="num">{hide ? HIDDEN_AMOUNT : usd(v.total)}</b>
        <span className={`badge ${st.tone}`}>{st.tone === 'e' && v.status === 'sent' ? '⚠ ' : ''}{invoiceWords(v, today, lang, tr)}</span>
      </Link></li>;
    })}</ul>
  );
}
