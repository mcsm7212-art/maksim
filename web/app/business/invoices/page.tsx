/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import TechOnly from '@/app/business/TechOnly';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { overdueDays } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usdShort } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { allRows } from '@/lib/office';
import { pacificToday } from '@/lib/time';
import MoneyToggle from '@/components/MoneyToggle';
import InvList from '@/components/InvList';

export const generateMetadata = titled('Company invoices');

/**
 * All of the company's invoices for the office, whoever on the team wrote them: what clients owe (overdue first, the
 * oldest first), drafts not sent, what was paid lately, and void ones. Each line opens its invoice; the sums count every
 * unpaid invoice of the list. NovaFides takes no payments: these are the company's own records.
 */
export default async function CompanyInvoices() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Company invoices')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/business/invoices');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/join/company'); }
  const sb = await supabaseServer();
  const cols = 'id, number, total, status, issued_at, due_days, client_paid_at, paid_at, voided_at, created_at, reminders, reminded_at, auto_remind, sent_as, client_name, client:profiles!invoices_client_id_fkey(full_name), pro:pros!invoices_pro_id_fkey(display_name)';
  // each list with its true count (a list longer than it shows says so), and the paid sum of the last 30 days from its
  // own read: an old invoice paid this week counts too
  const ours = () => sb.from('invoices').select(cols, { count: 'exact' }).eq('company_id', co.id);
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [{ data: sent, count: nSent }, { data: draft, count: nDraft }, { data: paidRows, count: nPaid }, { data: voidRows, count: nVoid }, p30, owedRows] = await Promise.all([
    ours().eq('status', 'sent').order('issued_at', { ascending: true }).limit(1000),
    ours().eq('status', 'draft').order('created_at', { ascending: false }).limit(200),
    ours().eq('status', 'paid').order('paid_at', { ascending: false, nullsFirst: false }).limit(100),
    ours().eq('status', 'void').order('created_at', { ascending: false }).limit(100),
    // the sums count every invoice, page by page (a list shows at most what it says)
    allRows<{ total: number | string }>((a, b) => sb.from('invoices').select('total').eq('company_id', co.id).eq('status', 'paid').gte('paid_at', since).order('id').range(a, b)),
    allRows<any>((a, b) => sb.from('invoices').select('id, total, status, issued_at, due_days, client_paid_at').eq('company_id', co.id).eq('status', 'sent').order('id').range(a, b)),
  ]);
  const hide = await moneyHidden();
  const today = pacificToday();
  const all = [...(sent ?? []), ...(draft ?? []), ...(paidRows ?? []), ...(voidRows ?? [])].map((v: any) => ({ ...v, total: Number(v.total), late: overdueDays(v, today),
    who: [(v.sent_as && typeof v.sent_as === 'object' ? v.sent_as.bill : null) ?? (v.client?.full_name || v.client_name || null), v.pro?.display_name ? `${tr('Tech:')} ${v.pro.display_name}` : null].filter(Boolean).join(' · ') || null }));
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  const unpaid = all.filter((v) => v.status === 'sent').sort((a, b) => b.late - a.late || at(a.issued_at) - at(b.issued_at));
  const drafts = all.filter((v) => v.status === 'draft');
  const paid = all.filter((v) => v.status === 'paid').sort((a, b) => at(b.paid_at) - at(a.paid_at));
  const voided = all.filter((v) => v.status === 'void');
  const sum = (xs: any[]) => Math.round(xs.reduce((n, v) => n + v.total * 100, 0)) / 100;
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usdShort(n));
  const owed = (owedRows as any[]).map((v) => ({ total: Number(v.total), late: overdueDays(v, today), client_paid_at: v.client_paid_at }));
  const late = owed.filter((v) => v.late > 0 && !v.client_paid_at);
  const paid30 = p30.map((v) => ({ total: Number(v.total) }));
  const of = (n: number, total: number | null) => (total != null && total > n ? <p className="mu xs">{tr('Showing {n} of {total}.', { n, total })}</p> : null);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow"><Link href="/business">{tr('Business')}</Link> · {co.name}</div>
      <div className="inv-head"><h1 style={{ margin: 0 }}>{tr('Company invoices')}</h1><MoneyToggle hidden={hide} tr={tr} /></div>
      <p className="mu sm">{tr('Every invoice of your team’s jobs, whoever wrote it. NovaFides takes no payments: these are your own records.')}</p>
      <div className="money-sum">
        <div className="money-fig"><span className="money-k">{tr('Owed to the company')}</span><b className="num">{amt(sum(owed))}</b><span className="mu sm">{owed.length ? nForm(owed.length, lang, FORMS.invoices) : tr('nothing unpaid')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Overdue')}</span><b className="num">{amt(sum(late))}</b><span className="mu sm">{late.length ? nForm(late.length, lang, FORMS.invoices) : tr('none')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Paid in the last 30 days')}</span><b className="num">{amt(sum(paid30))}</b><span className="mu sm">{paid30.length ? nForm(paid30.length, lang, FORMS.invoices) : tr('none')}</span></div>
      </div>
      <h2 className="inv-h">{tr('Waiting for payment')} <span className="mu sm">({nSent ?? unpaid.length})</span></h2>
      {unpaid.length ? <InvList xs={unpaid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No unpaid invoices.')}</p>}
      {of(unpaid.length, nSent)}
      {drafts.length > 0 && <><h2 className="inv-h">{tr('Drafts, not sent')} <span className="mu sm">({nDraft ?? drafts.length})</span></h2>
        <InvList xs={drafts} tr={tr} lang={lang} today={today} hide={hide} />{of(drafts.length, nDraft)}</>}
      <h2 className="inv-h">{tr('Paid')} <span className="mu sm">({nPaid ?? paid.length})</span></h2>
      {paid.length ? <InvList xs={paid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No paid invoices yet.')}</p>}
      {of(paid.length, nPaid)}
      {voided.length > 0 && <details className="inv-void"><summary>{tr('Void')} ({nVoid ?? voided.length})</summary>
        <InvList xs={voided} tr={tr} lang={lang} today={today} hide={hide} />{of(voided.length, nVoid)}</details>}
    </div></section>
  );
}
