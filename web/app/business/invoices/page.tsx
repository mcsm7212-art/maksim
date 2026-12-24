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
  const cols = 'id, number, total, status, issued_at, due_days, client_paid_at, paid_at, voided_at, created_at, reminders, reminded_at, auto_remind, sent_as, client:profiles!invoices_client_id_fkey(full_name), pro:pros!invoices_pro_id_fkey(display_name)';
  const ours = () => sb.from('invoices').select(cols).eq('company_id', co.id);
  const [{ data: sent }, { data: draft }, { data: closed }] = await Promise.all([
    ours().eq('status', 'sent').order('issued_at', { ascending: true }).limit(1000),
    ours().eq('status', 'draft').order('created_at', { ascending: false }).limit(200),
    ours().in('status', ['paid', 'void']).order('created_at', { ascending: false }).limit(500),
  ]);
  const hide = await moneyHidden();
  const today = pacificToday();
  const all = [...(sent ?? []), ...(draft ?? []), ...(closed ?? [])].map((v: any) => ({ ...v, total: Number(v.total), late: overdueDays(v, today),
    who: [(v.sent_as && typeof v.sent_as === 'object' ? v.sent_as.bill : null) ?? v.client?.full_name ?? null, v.pro?.display_name ? `${tr('Tech:')} ${v.pro.display_name}` : null].filter(Boolean).join(' · ') || null }));
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  const unpaid = all.filter((v) => v.status === 'sent').sort((a, b) => b.late - a.late || at(a.issued_at) - at(b.issued_at));
  const drafts = all.filter((v) => v.status === 'draft');
  const paid = all.filter((v) => v.status === 'paid').sort((a, b) => at(b.paid_at) - at(a.paid_at));
  const voided = all.filter((v) => v.status === 'void');
  const sum = (xs: any[]) => Math.round(xs.reduce((n, v) => n + v.total * 100, 0)) / 100;
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usdShort(n));
  const late = unpaid.filter((v) => v.late > 0 && !v.client_paid_at);
  const paid30 = paid.filter((v) => at(v.paid_at) >= Date.now() - 30 * 864e5);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow"><Link href="/business">{tr('Business')}</Link> · {co.name}</div>
      <div className="inv-head"><h1 style={{ margin: 0 }}>{tr('Company invoices')}</h1><MoneyToggle hidden={hide} tr={tr} /></div>
      <p className="mu sm">{tr('Every invoice of your team’s jobs, whoever wrote it. NovaFides takes no payments: these are your own records.')}</p>
      <div className="money-sum">
        <div className="money-fig"><span className="money-k">{tr('Owed to the company')}</span><b className="num">{amt(sum(unpaid))}</b><span className="mu sm">{unpaid.length ? nForm(unpaid.length, lang, FORMS.invoices) : tr('nothing unpaid')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Overdue')}</span><b className="num">{amt(sum(late))}</b><span className="mu sm">{late.length ? nForm(late.length, lang, FORMS.invoices) : tr('none')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Paid in the last 30 days')}</span><b className="num">{amt(sum(paid30))}</b><span className="mu sm">{paid30.length ? nForm(paid30.length, lang, FORMS.invoices) : tr('none')}</span></div>
      </div>
      <h2 className="inv-h">{tr('Waiting for payment')} <span className="mu sm">({unpaid.length})</span></h2>
      {unpaid.length ? <InvList xs={unpaid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No unpaid invoices.')}</p>}
      {drafts.length > 0 && <><h2 className="inv-h">{tr('Drafts, not sent')} <span className="mu sm">({drafts.length})</span></h2>
        <InvList xs={drafts} tr={tr} lang={lang} today={today} hide={hide} /></>}
      <h2 className="inv-h">{tr('Paid')} <span className="mu sm">({paid.length})</span></h2>
      {paid.length ? <InvList xs={paid.slice(0, 100)} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No paid invoices yet.')}</p>}
      {voided.length > 0 && <details className="inv-void"><summary>{tr('Void')} ({voided.length})</summary>
        <InvList xs={voided} tr={tr} lang={lang} today={today} hide={hide} /></details>}
    </div></section>
  );
}
