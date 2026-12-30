/* eslint-disable @typescript-eslint/no-explicit-any */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import AutoRefresh from '@/components/AutoRefresh';
import { getMe } from '@/lib/auth';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { nothingToPay, overdueDays } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usdShort } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { BILLS, howMany, invoiceLogin } from '@/lib/more';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { pacificToday } from '@/lib/time';
import MoneyToggle from '@/components/MoneyToggle';
import InvList, { InvMore, type BillsShown } from '@/components/InvList';

export async function generateMetadata() { return { title: makeT(await getLang())('My invoices') }; }

/**
 * The pro's own invoices in one list (a company's invoices are its office's, on the company board): what clients owe,
 * overdue first and the oldest first, then drafts not sent, then what was marked paid (newest first), then void ones (the
 * last cancelled first). "Show more" under a list that is longer than a hundred.
 * Each line opens its invoice. "Hide amounts" hides the sums on this device.
 */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<BillsShown> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/invoices" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr('My invoices')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect(invoiceLogin('/account/invoices', await searchParams));
  // a client's own bills have their own page (My bills)
  if (!me.pro) redirect(me.role === 'client' ? '/account/bills' : '/account');
  const sb = await supabaseServer();
  // The unpaid invoices oldest first (an old debt never drops off the list), the drafts and the latest paid or voided
  // ones on their own; what is owed and paid lately is summed in the database, whatever the lists show (Codex Part 7
  // review 2: a list stops at 1,000 rows).
  const cols = 'id, number, total, status, issued_at, due_days, client_paid_at, paid_at, voided_at, created_at, reminders, reminded_at, auto_remind, sent_as, client_name, client:profiles!invoices_client_id_fkey(full_name)';
  // each list with its true count: a list longer than it shows says so
  const mine = () => sb.from('invoices').select(cols, { count: 'exact' }).eq('pro_id', me.id).is('company_id', null);
  const sp = await searchParams;
  const got = await Promise.all([
    mine().eq('status', 'sent').order('issued_at', { ascending: true }).limit(1000),
    mine().eq('status', 'draft').order('created_at', { ascending: false }).limit(howMany(sp.d, BILLS)),
    mine().eq('status', 'paid').order('paid_at', { ascending: false, nullsFirst: false }).limit(howMany(sp.p, BILLS)),
    mine().eq('status', 'void').order('voided_at', { ascending: false, nullsFirst: false }).limit(howMany(sp.v, BILLS)),
    sb.rpc('my_invoice_totals'),
  ]);
  got.slice(0, 4).forEach((r) => { read<unknown>(r); }); // a database that does not answer never looks like “nothing unpaid”
  const [{ data: sent }, { data: draft, count: nDraft }, { data: paidRows, count: nPaid }, { data: voidRows, count: nVoid }, { data: totals }] = got;
  const data = [...(sent ?? []), ...(draft ?? []), ...(paidRows ?? []), ...(voidRows ?? [])];
  const tot = totals && typeof totals === 'object' ? (totals as { owed: number | string; owed_n: number; late?: number | string; late_n?: number; paid7: number | string; paid30: number | string }) : null;
  const hide = await moneyHidden();
  const today = pacificToday();
  const to = (v: any): string | null => (v.sent_as && typeof v.sent_as === 'object' ? v.sent_as.bill : null) ?? (v.client?.full_name || v.client_name || null);
  const all = ((data ?? []) as any[]).map((v) => ({ ...v, total: Number(v.total), late: overdueDays(v, today),
    who: to(v) ? shownName(to(v), tr) : null }));
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  // what clients owe: overdue first (the longest overdue first), then the oldest first. A bill of $0 sent before 0103 (the
  // database marks them paid since) is no debt: it stands with the paid ones.
  const free = all.filter((v) => v.status === 'sent' && nothingToPay(v));
  const unpaid = all.filter((v) => v.status === 'sent' && !nothingToPay(v)).sort((a, b) => b.late - a.late || at(a.issued_at) - at(b.issued_at));
  const drafts = all.filter((v) => v.status === 'draft');
  const paid = [...all.filter((v) => v.status === 'paid').sort((a, b) => at(b.paid_at) - at(a.paid_at)), ...((nPaid ?? 0) > (paidRows ?? []).length ? [] : free)]; // (at the end of the whole list)
  const voided = all.filter((v) => v.status === 'void');
  const sum = (xs: any[]) => xs.reduce((n, v) => n + v.total, 0);
  const amt = (n: number) => (hide ? HIDDEN_AMOUNT : usdShort(n));
  const since = (days: number) => paid.filter((v) => at(v.paid_at) >= Date.now() - days * 864e5);
  // (counted from the list while it holds every unpaid bill)
  const whole = (sent ?? []).length < 1000;
  const owed = tot ? Number(tot.owed) : sum(unpaid); const owedN = tot && !whole ? Number(tot.owed_n) : unpaid.length;
  const paid7 = tot ? Number(tot.paid7) : sum(since(7)); const paid30 = tot ? Number(tot.paid30) : sum(since(30));
  const late = unpaid.filter((v) => v.late > 0 && !v.client_paid_at);
  const lateSum = tot?.late != null ? Number(tot.late) : sum(late); const lateN = tot?.late_n != null && !whole ? Number(tot.late_n) : late.length;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <AutoRefresh seconds={0} calm />
      <div className="eyebrow"><Link href="/account">{tr('Today')}</Link> · {tr('My invoices')}</div>
      <div className="inv-head"><h1 style={{ margin: 0 }}>{tr('My invoices')}</h1><MoneyToggle hidden={hide} tr={tr} /></div>
      <p className="mu sm">{tr('Your own records: NovaFides takes no payments. Mark an invoice paid when the money arrives.')}</p>
      {/* the bills of a company's jobs belong to the company: a technician who wrote one looks for it here */}
      {me.companies.filter(c => c.role === 'technician').map(c => <p key={c.id} className="mu sm">
        {tr('Bills for the jobs of {company} are kept by its office. You can open each one from the page of its job.', { company: c.name })}
      </p>)}

      <div className="money-sum">
        <div className="money-fig"><span className="money-k">{tr('Owed to you')}</span><b className="num">{amt(owed)}</b><span className="mu sm">{owedN ? nForm(owedN, lang, FORMS.invoices) : tr('nothing unpaid')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Past due')}</span><b className="num">{amt(lateSum)}</b><span className="mu sm">{lateN ? nForm(lateN, lang, FORMS.invoices) : tr('none')}</span></div>
        <div className="money-fig"><span className="money-k">{tr('Paid in the last 7 days')}</span><b className="num">{amt(paid7)}</b><span className="mu sm">{tr('30 days')}: {amt(paid30)}</span></div>
      </div>

      <h2 className="inv-h">{tr('Waiting for payment')} <span className="mu sm">({owedN})</span></h2>
      {unpaid.length ? <InvList xs={unpaid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr(all.length ? 'No unpaid invoices.' : 'No invoices yet. When the work has started, open the job and press “Create invoice”.')}</p>}
      {/* the list shows the oldest 1,000; the sums above count them all */}
      {owedN > unpaid.length && unpaid.length > 0 && <p className="mu xs">{tr('Shown: the {n} oldest. Mark the paid ones paid to see the rest here.', { n: unpaid.length })}</p>}

      {drafts.length > 0 && <><h2 className="inv-h">{tr('Drafts, not sent')} <span className="mu sm">({nDraft ?? drafts.length})</span></h2>
        <InvList id="bills-d" xs={drafts} tr={tr} lang={lang} today={today} hide={hide} /><InvMore path="/account/invoices" sp={sp} k="d" n={drafts.length} total={nDraft} /></>}

      <h2 className="inv-h" id="paid">{tr('Paid invoices')} <span className="mu sm">({nPaid != null ? nPaid + free.length : paid.length})</span></h2>
      {paid.length ? <InvList id="bills-p" xs={paid} tr={tr} lang={lang} today={today} hide={hide} /> : <p className="mu sm">{tr('No paid invoices yet.')}</p>}
      <InvMore path="/account/invoices" sp={sp} k="p" n={paid.length} total={nPaid != null ? nPaid + free.length : null} />

      {voided.length > 0 && <details className="inv-void" open={Boolean(sp.v)}><summary>{tr('Void invoices')} ({nVoid ?? voided.length})</summary>
        <InvList id="bills-v" xs={voided} tr={tr} lang={lang} today={today} hide={hide} /><InvMore path="/account/invoices" sp={sp} k="v" n={voided.length} total={nVoid} /></details>}
    </div></section>
  );
}
