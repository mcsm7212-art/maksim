/* eslint-disable @typescript-eslint/no-explicit-any */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import TechOnly from '@/app/business/TechOnly';
import AutoRefresh from '@/components/AutoRefresh';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { nothingToPay, overdueDays } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usdShort } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { BILLS, howMany, invoiceLogin } from '@/lib/more';
import { allRows } from '@/lib/office';
import { extra, read } from '@/lib/read';
import { nameInText, shownName } from '@/lib/shown-name';
import { pacificToday } from '@/lib/time';
import MoneyToggle from '@/components/MoneyToggle';
import InvList, { InvMore, type BillsShown } from '@/components/InvList';

export const generateMetadata = titled('Company invoices');

/**
 * All of the company's invoices for the office, whoever on the team wrote them: what clients owe (overdue first, the
 * oldest first), drafts not sent, what was paid lately, and void ones (the last cancelled first), with "Show more" under a
 * list that is longer than a hundred. Each line opens its invoice; the sums count every
 * unpaid invoice of the list. NovaFides takes no payments: these are the company's own records.
 */
export default async function CompanyInvoices({ searchParams }: { searchParams: Promise<BillsShown> }) {
  if (await otherRole('company')) return <RolePrompt kind="company" back="/business/invoices" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Company invoices')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect(invoiceLogin('/business/invoices', await searchParams));
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/join/company'); }
  const sb = await supabaseServer();
  const cols = 'id, number, total, status, issued_at, due_days, client_paid_at, paid_at, voided_at, created_at, created_by, pro_id, reminders, reminded_at, auto_remind, sent_as, client_name, client:profiles!invoices_client_id_fkey(full_name), pro:pros!invoices_pro_id_fkey(display_name)';
  // each list with its true count (a list longer than it shows says so), and the paid sum of the last 30 days from its
  // own read: an old invoice paid this week counts too
  const ours = () => sb.from('invoices').select(cols, { count: 'exact' }).eq('company_id', co.id);
  const since = new Date(Date.now() - 30 * 864e5).toISOString(), sp = await searchParams;
  const [lists, p30, owedRows] = await Promise.all([
    Promise.all([
      ours().eq('status', 'sent').order('issued_at', { ascending: true }).limit(1000),
      ours().eq('status', 'draft').order('created_at', { ascending: false }).limit(howMany(sp.d, BILLS)),
      ours().eq('status', 'paid').order('paid_at', { ascending: false, nullsFirst: false }).limit(howMany(sp.p, BILLS)),
      ours().eq('status', 'void').order('voided_at', { ascending: false, nullsFirst: false }).limit(howMany(sp.v, BILLS)),
    ]),
    // the sums count every invoice, page by page (a list shows at most what it says)
    allRows<{ total: number | string }>((a, b) => sb.from('invoices').select('total').eq('company_id', co.id).eq('status', 'paid').gte('paid_at', since).order('id').range(a, b)),
    allRows<any>((a, b) => sb.from('invoices').select('id, total, status, issued_at, due_days, client_paid_at').eq('company_id', co.id).eq('status', 'sent').order('id').range(a, b)),
  ]);
  lists.forEach((r) => { read<unknown>(r); }); // a database that does not answer never looks like “nothing unpaid”
  const [{ data: sent }, { data: draft, count: nDraft }, { data: paidRows, count: nPaid }, { data: voidRows, count: nVoid }] = lists;
  const hide = await moneyHidden();
  const today = pacificToday();
  const rows = [...(sent ?? []), ...(draft ?? []), ...(paidRows ?? []), ...(voidRows ?? [])] as any[];
  // Who wrote each bill: the technician of the job, or somebody of the office by name.
  const writers = [...new Set(rows.filter((v) => v.created_by && v.created_by !== v.pro_id).map((v) => v.created_by as string))].slice(0, 30);
  const byName = new Map(await Promise.all(writers.map(async (id) => [id, extra(await sb.rpc('public_name', { uid: id })) as string | null] as const)));
  const by = (v: any) => (v.created_by === v.pro_id ? tr('Written by the technician') : byName.get(v.created_by) ? tr('Written by {name}', { name: nameInText(byName.get(v.created_by)!, tr, lang) }) : null);
  const to = (v: any): string | null => (v.sent_as && typeof v.sent_as === 'object' ? v.sent_as.bill : null) ?? (v.client?.full_name || v.client_name || null);
  const all = rows.map((v: any) => ({ ...v, by: by(v), total: Number(v.total), late: overdueDays(v, today),
    who: [to(v) && shownName(to(v), tr), v.pro?.display_name ? `${tr('Tech:')} ${v.pro.display_name}` : null].filter(Boolean).join(' · ') || null }));
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  // (a bill of $0 sent before 0103 is no debt: it stands with the paid ones)
  const free = all.filter((v) => v.status === 'sent' && nothingToPay(v));
  const unpaid = all.filter((v) => v.status === 'sent' && !nothingToPay(v)).sort((a, b) => b.late - a.late || at(a.issued_at) - at(b.issued_at));
  const drafts = all.filter((v) => v.status === 'draft');
  const paid = [...all.filter((v) => v.status === 'paid').sort((a, b) => at(b.paid_at) - at(a.paid_at)), ...((nPaid ?? 0) > (paidRows ?? []).length ? [] : free)]; // (at the end of the whole list)
  const voided = all.filter((v) => v.status === 'void');
  const sum = (xs: any[]) => Math.round(xs.reduce((n, v) => n + v.total * 100, 0)) / 100;
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usdShort(n));
  const owed = (owedRows as any[]).filter((v) => !nothingToPay(v)).map((v) => ({ total: Number(v.total), late: overdueDays(v, today), client_paid_at: v.client_paid_at }));
  const late = owed.filter((v) => v.late > 0 && !v.client_paid_at);
  const paid30 = p30.map((v) => ({ total: Number(v.total) }));
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <AutoRefresh seconds={0} calm />
      <div className="eyebrow"><Link href="/business">{tr('Business')}</Link> · {co.name}</div>
      <div className="inv-head"><h1 style={{ margin: 0 }}>{tr('Company invoices')}</h1><MoneyToggle hidden={hide} tr={tr} /></div>
      <p className="mu sm">{tr('Every invoice of your team’s jobs, whoever wrote it. NovaFides takes no payments: these are your own records.')}</p>
      <div className="money-sum">
        <div className="money-fig"><span className="money-k">{tr('Owed to the company')}</span><b className="num">{amt(sum(owed))}</b><span className="mu sm">{owed.length ? nForm(owed.length, lang, FORMS.invoices) : tr('nothing unpaid')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Past due')}</span><b className="num">{amt(sum(late))}</b><span className="mu sm">{late.length ? nForm(late.length, lang, FORMS.invoices) : tr('none')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Paid in the last 30 days')}</span><b className="num">{amt(sum(paid30))}</b><span className="mu sm">{paid30.length ? nForm(paid30.length, lang, FORMS.invoices) : tr('none')}</span></div>
      </div>
      <h2 className="inv-h">{tr('Waiting for payment')} <span className="mu sm">({owed.length})</span></h2>
      {unpaid.length ? <InvList xs={unpaid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr(all.length ? 'No unpaid invoices.' : 'No invoices yet. When the work has started, open the job and press “Create invoice”.')}</p>}
      {owed.length > unpaid.length && unpaid.length > 0 && <p className="mu xs">{tr('Shown: the {n} oldest. Mark the paid ones paid to see the rest here.', { n: unpaid.length })}</p>}
      {drafts.length > 0 && <><h2 className="inv-h">{tr('Drafts, not sent')} <span className="mu sm">({nDraft ?? drafts.length})</span></h2>
        <InvList id="bills-d" xs={drafts} tr={tr} lang={lang} today={today} hide={hide} /><InvMore path="/business/invoices" sp={sp} k="d" n={drafts.length} total={nDraft} /></>}
      <h2 className="inv-h">{tr('Paid invoices')} <span className="mu sm">({nPaid != null ? nPaid + free.length : paid.length})</span></h2>
      {paid.length ? <InvList id="bills-p" xs={paid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No paid invoices yet.')}</p>}
      <InvMore path="/business/invoices" sp={sp} k="p" n={paid.length} total={nPaid != null ? nPaid + free.length : null} />
      {voided.length > 0 && <details className="inv-void" open={Boolean(sp.v)}><summary>{tr('Void invoices')} ({nVoid ?? voided.length})</summary>
        <InvList id="bills-v" xs={voided} tr={tr} lang={lang} today={today} hide={hide} /><InvMore path="/business/invoices" sp={sp} k="v" n={voided.length} total={nVoid} /></details>}
    </div></section>
  );
}
