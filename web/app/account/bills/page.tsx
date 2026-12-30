/* eslint-disable @typescript-eslint/no-explicit-any */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import AutoRefresh from '@/components/AutoRefresh';
import StartHere from '@/components/StartHere';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { getLang, getT } from '@/lib/i18n';
import { makeT, type Lang, type T } from '@/lib/i18n-core';
import { FORMS, nForm, svcName } from '@/lib/i18n-base';
import { jobWords } from '@/lib/job-name';
import { clientBill, nothingToPay, overdueDays, paymentRequested } from '@/lib/invoices';
import { usd } from '@/lib/money';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { momentDayWords, pacificToday } from '@/lib/time';

export async function generateMetadata() { return { title: makeT(await getLang())('My bills') }; }
export const dynamic = 'force-dynamic';

/**
 * The client's bills from all their pros in one list: what to pay (the longest overdue first), what waits for the pro to
 * confirm a payment, what is paid, and the cancelled ones folded. Each line opens its bill (Print / save as PDF there).
 * NovaFides takes no payments: the client pays the pro as the bill says.
 */
export default async function MyBills() {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/account/bills" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr('My bills')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/account/bills');
  const sb = await supabaseServer();
  // Only bills sent to this person (a pro's own invoices are on My invoices); a draft voided before it went out never
  // reached the client, so it is left out.
  // The unpaid ones are read on their own, oldest first (all of them), then the ones the client said were paid, then the
  // paid and cancelled ones as the newest 300: a long history never pushes an unpaid bill off the page.
  const COLS = 'id, booking_id, number, total, status, issued_at, due_days, client_paid_at, paid_at, voided_at, created_at, sent_as, pro:pros(display_name), company:companies(name), booking:bookings(service_id, own_job)';
  const HIST = 300;
  // (a database that does not answer never looks like “nothing to pay”: read() shows “This page did not load”)
  const [u, s, d] = await Promise.all([
    sb.from('invoices').select(COLS).eq('client_id', me.id).eq('status', 'sent').is('client_paid_at', null).not('issued_at', 'is', null).order('issued_at').order('id').limit(1000).then(read),
    sb.from('invoices').select(COLS).eq('client_id', me.id).eq('status', 'sent').not('client_paid_at', 'is', null).not('issued_at', 'is', null).order('issued_at', { ascending: false }).limit(HIST).then(read),
    sb.from('invoices').select(COLS).eq('client_id', me.id).in('status', ['paid', 'void']).not('issued_at', 'is', null).order('issued_at', { ascending: false }).limit(HIST).then(read),
  ]);
  const open = [...(u ?? []), ...(s ?? [])]; const done = d ?? [];
  const partial = done.length >= HIST; const cut = (u ?? []).length >= 1000;
  const today = pacificToday();
  const all = ([...open, ...done] as any[]).map((v) => {
    // the job keeps the name the bill went out with: the pro's words, or the name of a catalog job in the reader's language
    const kept = v.sent_as && typeof v.sent_as === 'object' ? v.sent_as : {}; const own: string = kept.job || v.booking?.own_job || '';
    return { ...v, own, total: Number(v.total), late: overdueDays(v, today), from: kept.from ?? v.company?.name ?? v.pro?.display_name ?? tr('Your pro'),
      job: jobWords(own, lang) || svcName(serviceById(v.booking?.service_id ?? ''), lang) || tr('Service visit') };
  });
  const at = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  // (a bill of $0 sent before 0103, when the database began to mark them paid, asks for nothing: it stands with the paid ones)
  const free = all.filter((v) => v.status === 'sent' && nothingToPay(v));
  const toPay = all.filter(paymentRequested).sort((a, b) => b.late - a.late || at(a.issued_at) - at(b.issued_at));
  const told = all.filter((v) => v.status === 'sent' && v.client_paid_at && !nothingToPay(v));
  const paid = [...all.filter((v) => v.status === 'paid').sort((a, b) => at(b.paid_at) - at(a.paid_at)), ...free];
  const voided = all.filter((v) => v.status === 'void').sort((a, b) => at(b.voided_at) - at(a.voided_at));
  const due = toPay.reduce((n, v) => n + v.total, 0);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <AutoRefresh seconds={0} calm />
      <div className="eyebrow"><Link href="/account">{tr('Profile')}</Link> · <Link href="/orders">{tr('Orders')}</Link></div>
      <h1 className="pt">🧾 {tr('My bills')}</h1>
      <p className="mu sm">{tr('Bills from your pros. NovaFides takes no payments: pay the pro directly as the bill says, then press “I’ve paid” on it.')}</p>
      {!all.length ? <StartHere tr={tr} what="Bills from your pros will appear here: what to pay, by when, and what is paid." action={{ href: '/orders', label: 'Orders' }} quick={false} /> : <>
        <div className="money-sum">
          <div className="money-fig"><span className="money-k">{tr('To pay')}</span><b className="num">{usd(due)}</b>
            <span className="mu sm">{toPay.some((v) => v.late > 0) ? `⚠ ${tr('{n} overdue', { n: toPay.filter((v) => v.late > 0).length })}` : toPay.length ? nForm(toPay.length, lang, FORMS.bills) : tr('nothing to pay')}{cut ? ` · ${tr('first 1,000 only')}` : ''}</span></div>
          <div className="money-fig"><span className="money-k">{tr('Paid so far')}</span><b className="num">{usd(paid.reduce((n, v) => n + v.total, 0))}</b><span className="mu sm">{nForm(paid.length, lang, FORMS.bills)}{partial ? ` · ${tr('newest only')}` : ''}</span></div>
        </div>
        <h2 className="inv-h">{tr('To pay')} <span className="mu sm">({toPay.length})</span></h2>
        {toPay.length ? <Bills xs={toPay} tr={tr} lang={lang} today={today} /> : <p className="mu sm">{tr('Nothing to pay right now.')}</p>}
        {told.length > 0 && <><h2 className="inv-h">{tr('You said you paid: the pro confirms')} <span className="mu sm">({told.length})</span></h2>
          <Bills xs={told} tr={tr} lang={lang} today={today} /></>}
        {paid.length > 0 && <><h2 className="inv-h">{tr('Paid bills')} <span className="mu sm">({paid.length})</span></h2>
          <Bills xs={paid} tr={tr} lang={lang} today={today} /></>}
        {voided.length > 0 && <details className="inv-void"><summary>{tr('Cancelled bills')} ({voided.length})</summary>
          <Bills xs={voided} tr={tr} lang={lang} today={today} /></details>}
      </>}
    </div></section>
  );
}

function Bills({ xs, tr, lang, today }: { xs: any[]; tr: T; lang: Lang; today: string }) {
  return (
    <ul className="inv-list">{xs.map((v) => {
      const st = clientBill(v, today, lang, tr);
      const day = v.status === 'paid' ? v.paid_at : v.status === 'void' ? v.voided_at : v.issued_at;
      return <li key={v.id}><Link href={`/invoice/${v.id}`}>
        <span className="inv-l"><b>{v.number}</b> · {v.from}
          <span className="mu xs"> · <span lang={v.job === v.own ? 'en' : undefined}>{v.job}</span>{day ? ` · ${momentDayWords(day, lang)}` : ''}</span></span>
        <b className="num">{usd(v.total)}</b>
        <span className={`badge ${st.tone}`}>{st.tone === 'e' && v.status === 'sent' ? '⚠ ' : ''}{st.text}</span>
      </Link></li>;
    })}</ul>
  );
}
