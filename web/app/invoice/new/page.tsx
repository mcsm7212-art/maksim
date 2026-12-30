/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from 'crypto';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import RolePrompt from '@/components/RolePrompt';
import { navKind } from '@/lib/mode';
import { getMe } from '@/lib/auth';
import { cslbNo } from '@/lib/claims';
import { getLang, getT, titled } from '@/lib/i18n';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { invoiceWords, madeOf, mayBill, quoteLines, type InvLine } from '@/lib/invoices';
import { usd } from '@/lib/money';
import { ownUnit, proPrice, wholePrice } from '@/lib/order-price';
import { clientGone } from '@/lib/orders';
import { found, read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, pacificToday } from '@/lib/time';
import InvoiceForm from './InvoiceForm';
import KeptBill from './KeptBill';
import { billWait } from './not-yet';

export const generateMetadata = titled('Invoice');

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ booking?: string; edit?: string; another?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr('Invoice')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const sp = await searchParams;
  // After sign-in, back to the same job's invoice or the same draft (not the account page).
  const me = await getMe();
  if (!me) { const q = sp.edit ? `?edit=${encodeURIComponent(sp.edit)}` : sp.booking ? `?booking=${encodeURIComponent(sp.booking)}${sp.another === '1' ? '&another=1' : ''}` : ''; redirect(`/login?next=${encodeURIComponent(`/invoice/new${q}`)}`); }
  const sb = await supabaseServer();
  let inv: Record<string, any> | null = null;
  if (sp.edit) {
    inv = found(await sb.from('invoices').select('*').eq('id', sp.edit).maybeSingle()) as Record<string, any>;
    if (inv.status !== 'draft') redirect(`/invoice/${inv.id}`);
  }
  const bookingId = inv?.booking_id ?? sp.booking;
  const b = found(await sb.from('bookings').select('id, status, client_id, pro_id, company_id, ' + JOB_NAME_COLS + ', price_estimate, price_usual, price_whole, price_by, trip_fee, urgent_fee, work_license, quote_id, ref_photo_id, address, starts_at, client_name, client:profiles!bookings_client_id_fkey(full_name), jpro:pros!bookings_pro_id_fkey(trade, license_no, license_status), jco:companies(license_no, status)').eq('id', bookingId ?? '').maybeSingle()) as any;
  // The bill is written by the pro on the job or the company's office. The client of the job (and anybody else who may read it)
  // goes to the order, where the bills stand.
  // A technician who has left the company reads the job while it goes on, and does not bill it (0109).
  if (!mayBill(me, b)) redirect(`/orders/${b.id}`);
  const target = b.company_id && me.companies.some(c => c.id === b.company_id && c.role !== 'technician') ? 'company' : 'pro';
  if (await navKind(me) !== target) return <RolePrompt kind={target} back="/invoice/new" />;
  const [jobInvs, acc, last, unanswered] = await Promise.all([
    sb.from('invoices').select('id, number, status, total, subtotal, tax, created_at, submit_key, rev, items, tax_rate, due_days, issued_at, client_paid_at, notes, payment_instructions').eq('booking_id', b.id).order('created_at', { ascending: false }).then(read),
    // The job's price as agreed: the newest accepted quote (an accepted change replaces the earlier price and lines).
    sb.from('quotes').select('title, lines, total').eq('booking_id', b.id).eq('status', 'accepted').order('decided_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle().then(read),
    // How to pay and the tax rate come from this author's last invoice of the same side: the same company's jobs, or
    // their own jobs (a pro's own Zelle never lands on a company's invoice, nor one company's on another's).
    (b.company_id ? sb.from('invoices').select('payment_instructions, tax_rate').eq('company_id', b.company_id)
      : sb.from('invoices').select('payment_instructions, tax_rate').is('company_id', null))
      .eq('created_by', me.id).order('created_at', { ascending: false }).limit(1).maybeSingle().then(read),
    // The price the client never answered (the sum at the door, a quote in the chat; it closes with the job): not agreed, but it is what the pro asked for.
    b.quote_id ? null : sb.from('quotes').select('title, lines, total').eq('booking_id', b.id).eq('pro_id', b.pro_id ?? me.id).in('status', ['sent', 'closed']).order('created_at', { ascending: false }).limit(1).maybeSingle().then(read),
  ]);
  const others = (jobInvs ?? []).filter((x: any) => x.id !== inv?.id && x.status !== 'void');
  const made = (jobInvs ?? []).map(madeOf), keys = made.map(({ id, key }) => ({ id, key }));
  const title = jobName(acc ? { ...b, quote: acc } : b, lang, tr('Service visit'));
  const proWords = [acc?.title, b.quote?.title, b.photo?.title, b.own_job].some((x) => x?.trim() === title); // written by the pro, in English
  const client = shownName(b.client?.full_name || b.client_name, tr, 'Client');
  const head = (
    <>
      <div className="eyebrow"><Link href={`/orders/${b.id}`}>{tr('Order')}</Link> · {tr('Invoice')}</div>
      <h1>{inv ? tr('Edit invoice {n}', { n: inv.number }) : tr('New invoice')}</h1>
      <p className="mu sm"><span lang={proWords ? 'en' : undefined}>{title}</span> · {client}{b.starts_at ? ` · ${tr('Visit')}: ${dateLabel(b.starts_at, lang)}` : ''}{b.address ? ` · ${b.address}` : ''}</p>
    </>
  );
  // The work has not started (or the order is cancelled): no form the database would refuse, but why, and the way back to the job.
  // A draft written before may still be changed.
  const wait = billWait(b.status);
  const bills = others.length > 0 && <><b>{tr(others.length === 1 ? 'This job already has an invoice:' : 'This job already has invoices:')}</b>
    <ul className="list" style={{ margin: 0, paddingLeft: 18 }}>
      {others.map((x: any) => <li key={x.id}><Link href={`/invoice/${x.id}`}>{tr('Invoice')} {x.number}</Link> · {usd(Number(x.total))} · {invoiceWords(x, pacificToday(), lang, tr)}<KeptBill uid={me.id} booking={b.id} bill={madeOf(x)} made={keys} /></li>)}
    </ul></>;
  // One invoice per job: a job that has one shows it; a second one only when the pro means it.
  if (!inv && (wait || (others.length && sp.another !== '1'))) {
    return (
      <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
        {head}
        <div className="card formcard">
          {wait && <><b>{tr(wait)}</b>
            {b.status !== 'cancelled' && <span className="mu sm">{tr('When the work begins, mark it on the page of the job. “Create invoice” opens there.')}</span>}</>}
          {bills}
          {wait ? <div className="chips"><Link className="btn sm" href={`/orders/${b.id}`}>{tr('Back to the job')}</Link></div>
            : <><span className="mu sm">{tr('To change a sent invoice, void it and send a new one. A second invoice is for separate work on the same job.')}</span>
              <div className="chips"><Link className="btn ghost sm" href={`/invoice/new?booking=${b.id}&another=1`}>{tr('Add another invoice for this job')}</Link></div></>}
        </div>
      </div></section>
    );
  }
  // A new invoice starts from what was agreed: the accepted quote's lines, or without a quote one line with the name of the job
  // (as on the order; "Service visit" when it has none).
  // Another invoice for the same job is for separate work: it starts with one empty line (the agreed work is billed).
  // Without a quote the line carries the pro's own price; a price nobody named (the usual one of the area, 0090), or the one of
  // the technician who was on the visit before, is not put into a bill: the pro types what the job costs. A price per hour or per piece waits for the pro to say how many (0: open).
  // A quote without an answer is what the pro asked for this job: its lines come before the list's price, and the form says that nobody agreed to it.
  const offer = !acc && !others.length ? unanswered as any : null;
  const fromQuote = ((acc ?? offer) as any)?.lines?.length ? quoteLines(((acc ?? offer) as any).lines) : [];
  const initial: InvLine[] = inv?.items ?? (others.length ? [{ kind: 'labor', description: '', qty: 1, price: 0 }]
    : fromQuote.length ? fromQuote : [{ kind: 'labor', description: jobName(b, 'en', 'Service visit'), qty: proPrice(b) != null && wholePrice(b) == null ? 0 : 1, price: proPrice(b) ?? 0 }]);
  // The agreed price counts only when it came from an accepted quote (a request's "from" price is an estimate).
  const agreed = b.quote_id && b.price_estimate != null ? Number(b.price_estimate) : null;
  const billedOther = others.filter((x: any) => x.status === 'sent' || x.status === 'paid').reduce((s: number, x: any) => s + Math.round(Number(x.subtotal) * 100), 0);
  // Without a CSLB license for the job all its bills together stay under $1,000, tax included, drafts too: the form says so before
  // the database refuses (job_licensed: a company job goes under the company's license or the technician's, a handyman's under none; work begun
  // under a license is billed under it, also when that has ended since).
  const own = b.jpro?.license_status === 'verified' ? cslbNo(b.jpro.license_no) : null;
  const licensed = !b.pro_id || Boolean(b.work_license) || (b.jpro?.trade !== 'handyman' && Boolean(b.company_id ? (b.jco?.status === 'verified' ? cslbNo(b.jco.license_no) : null) ?? own : own));
  const restCents = others.reduce((s: number, x: any) => s + Math.round(Number(x.total) * 100), 0);
  // A draft keeps the agreed price its lines were written for (none: the page that wrote it showed none). The form starts
  // from it and says so when the job's agreed price is another one now (Codex Part 6 review 9).
  const written = inv ? (inv.agreed != null ? Number(inv.agreed) : null) : undefined;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      {head}
      {wait && <p className="note sm" role="status">{tr(b.status === 'cancelled' ? wait : 'The work has not started yet. You can change this draft now and send the bill once it has.')}{' '}<Link href={`/orders/${b.id}`}>{tr('Back to the job')}</Link></p>}
      {/* (another bill of the job: what is billed already stands above it, and what was typed for one of those and never saved) */}
      {!inv && bills && <div className="card formcard" style={{ marginBottom: 12 }}>{bills}</div>}
      {/* (named by its bill: from one of these pages to another only the address changes, and the form would keep the lines of the other bill) */}
      <InvoiceForm key={`${me.id}:${b.id}:${inv?.id ?? (others.length ? 'more' : 'new')}`} wait={wait} uid={me.id} booking={b.id} id={inv?.id} rev={inv?.rev ?? undefined} formKey={inv ? undefined : randomUUID()} made={made} another={!inv && others.length > 0} initial={initial}
        tax={Number(inv ? inv.tax_rate : last?.tax_rate ?? 0)} due={Number(inv?.due_days ?? 0)}
        notes={inv?.notes ?? ''} payment={inv ? inv.payment_instructions ?? '' : last?.payment_instructions ?? ''}
        agreed={agreed} billedOther={billedOther} written={written} licensed={licensed} rest={{ cents: restCents, tax: others.some((x: any) => Number(x.tax) > 0) }}
        unpriced={!b.quote_id && !acc} fees={{ visit: Number(b.trip_fee) || 0, urgent: Number(b.urgent_fee) || 0 }} offer={!inv && offer ? Number(offer.total) : null} finished={b.status === 'done'} shut={clientGone(b)}
        unit={initial[0]?.qty === 0 ? ownUnit(b) : null} />
    </div></section>
  );
}
