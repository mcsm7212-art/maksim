/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import RolePrompt from '@/components/RolePrompt';
import { navKind } from '@/lib/mode';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { getLang, getT } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { jobWords } from '@/lib/job-name';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, dayWords, inlineSlot, momentDayWords, pacificToday } from '@/lib/time';
import { claimsLicense, cslbNo } from '@/lib/claims';
import { clientBill, dueDay, invoiceStatus, invoiceWords, KIND_LABEL, lineCents, madeOf, mayBill, nothingToPay, overdueDays, PAID_HOW, paymentRequested, reminderPlan, type InvKind } from '@/lib/invoices';
import { usd, usdShort } from '@/lib/money';
import { clientGone } from '@/lib/orders';
import AutoRefresh from '@/components/AutoRefresh';
import PrintButton from '@/components/PrintButton';
import Press, { PressStep } from '@/components/Press';
import Said from '@/app/friends/Said';
import { askPro, clientPaid, markPaid, remindNow, sendInvoice, setAutoRemind, voidInvoice } from '../actions';
import KeptBill from '../new/KeptBill';
import { billWait } from '../new/not-yet';
import { textLang } from '@/lib/text-lang';

export async function generateMetadata() { return { title: makeT(await getLang())('Invoice') }; }

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr('Invoice')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const { id } = await params; const { ok } = await searchParams;
  const me = await getMe(); if (!me) redirect(`/login?next=/invoice/${id}`);
  const sb = await supabaseServer();
  // The notes that lead here (sent, the client says it is paid, a reminder went out) are read once the bill has been shown.
  const page = `/invoice/${id}`, unread = await notesTo(sb, me.id, page);
  const inv = read<any>(await sb.from('invoices')
    .select('*, client_name, pro:pros(display_name, business_name, company_id, slug), company:companies(name, city, status, slug), client:profiles!invoices_client_id_fkey(full_name), booking:bookings(id, status, address, starts_at, price_estimate, trip_fee, urgent_fee, work_license, license_now, quote_id, service_id, own_job, photo:pro_photos!bookings_ref_photo_id_fkey(title), client_id, pro_id, company_id, jpro:pros!bookings_pro_id_fkey(display_name, company_id))')
    .eq('id', id).maybeSingle());
  if (!inv) { await notesSeen(sb, page, unread); notFound(); } // a bill that is no longer theirs: its notes lead nowhere
  const i = inv as any; const b = i.booking ?? {};
  const isClient = i.client_id === me.id;
  // Who changes it: the pro on the job and the office of its company (can_bill in the database). An administrator only reads it.
  const mine = !isClient && mayBill(me, b);
  const target = isClient ? 'client' : i.company_id && me.companies.some(c => c.id === i.company_id && c.role !== 'technician') ? 'company' : 'pro';
  if ((mine || isClient) && await navKind(me) !== target) return <RolePrompt kind={target} back={page} />;
  // The client closed the account: nobody reads the bill on the site, is told of anything, or is reminded (0109).
  const shut = !isClient && clientGone(i);
  const [quotes, jobInvs, chats, writer] = await Promise.all([
    sb.from('quotes').select('title, total, status, pro_id, created_at, decided_at').eq('booking_id', i.booking_id).in('status', ['accepted', 'sent', 'closed']).order('created_at', { ascending: false }).then(read),
    sb.from('invoices').select('id, status, subtotal, total, issued_at, submit_key').eq('booking_id', i.booking_id).order('created_at', { ascending: false }).then(read), // what the job is billed
    // This job's chats: the client with the pro on the job, and with the office of the company.
    b.pro_id || b.company_id ? sb.from('conversations').select('id, pro_id').eq('client_id', i.client_id).is('peer_id', null)
      .or([b.pro_id && `pro_id.eq.${b.pro_id}`, b.company_id && `company_id.eq.${b.company_id}`].filter(Boolean).join(',')).then(read) : [],
    // A company's bill is written by its office or by the technician: the office sees by whom.
    i.company_id && !isClient ? sb.rpc('public_name', { uid: i.created_by }).then(read) : null,
  ]);
  const at = (x: string | null) => Date.parse(x ?? '') || 0;
  const acc = (quotes ?? []).filter((q: any) => q.status === 'accepted').sort((x: any, y: any) => at(y.decided_at) - at(x.decided_at))[0] ?? null;
  // A price the client never said yes or no to: it was not agreed, and the bill may be made of it all the same.
  const unanswered = !b.quote_id && !acc ? (quotes ?? []).find((q: any) => q.pro_id === b.pro_id) ?? null : null;
  // A question about the bill goes to the one who wrote it: the office about its own bill, else the pro on the job. A technician who is
  // not with the company any more answers for none of its bills (0109): then it is the office too, also when they wrote it.
  const proChat = (chats ?? []).find((c: any) => c.pro_id), coChat = (chats ?? []).find((c: any) => !c.pro_id);
  const gone = Boolean(i.company_id && b.pro_id) && b.jpro?.company_id !== i.company_id;
  const conv: any = gone ? coChat : i.company_id && i.created_by !== b.pro_id ? coChat ?? proChat : proChat ?? coChat;
  // The license a sent invoice was sent under (kept with it); a draft shows the one that would go on it now, as the database picks it when
  // the bill is sent: the one the work was begun under (0109), else today's of the job as it is now (license_now: a company job's company
  // license, else the technician's own; a pro's own job's own license; none for a handyman, 0078). Only a license NovaFides checked.
  const jp = b.id ? b.jpro : i.pro;
  // The technician next to that license: a draft's is the job's technician now, a sent invoice keeps the one it was sent with.
  const tech = i.status === 'draft' ? jp : i.pro;
  const license: string | null = i.status !== 'draft' ? (i.cslb_no ? cslbNo(i.cslb_no) : null)
    : cslbNo(b.work_license) ?? cslbNo(b.license_now);
  // A sent invoice shows the names it was sent with (kept with it): the job, who sent it, the technician, whom it was
  // billed to, the address and the visit. A quote accepted later, a renamed business or a moved visit does not change
  // it (Codex Part 6 review 14). A draft (and an invoice sent before this was kept) shows them as they are now.
  const sent: Record<string, any> | null = i.status !== 'draft' && i.sent_as && typeof i.sent_as === 'object' ? i.sent_as : null;
  // A one-person business bills under its name (as on its page); a name that says "licensed" only with a checked license.
  // An invoice made for a company keeps that company (also when a client can no longer see it), never the pro's own name.
  const biz: string | null = sent ? (sent.biz ?? null)
    : !i.company_id && !i.pro?.company_id && i.pro?.business_name && (license || !claimsLicense(i.pro.business_name)) ? i.pro.business_name : null;
  const from: string = sent?.from ?? i.company?.name ?? biz ?? i.pro?.display_name ?? 'NovaFides pro';
  // (a company invoice names its technician also when the client can no longer see the company: Codex Part 6 review 15)
  const techName: string | null = sent ? (sent.tech ?? null) : (tech?.display_name ?? null);
  // a sent bill keeps the name its job went out with; the pro's words stay as written, the name of a catalog job is read in the reader's language
  const own: string = sent?.job || acc?.title || b.photo?.title || b.own_job || '';
  const job = jobWords(own, lang) || svcName(serviceById(b.service_id ?? ''), lang) || tr('Service visit');
  const lineWords = (w: string) => <span lang={jobWords(w, lang) === w ? textLang(w, 'en') : undefined}>{jobWords(w, lang)}</span>;
  const billTo: string | null = sent ? (sent.bill ?? null) : (i.client?.full_name || i.client_name || null);
  const address: string | null = sent ? (sent.address ?? null) : (b.address ?? null);
  const visit: string | null = sent ? (sent.visit ?? null) : (b.starts_at ?? null);
  const due = i.status === 'sent' || i.status === 'paid' ? dueDay(i.issued_at, i.due_days) : null;
  // The status in words for the one reading it: "Overdue by 3 days" when it is (it said "Awaiting payment" for every sent
  // bill), "You said you paid" for a client who pressed I've paid.
  const today = pacificToday();
  const st = isClient ? clientBill(i, today, lang, tr) : { text: invoiceWords(i, today, lang, tr), tone: invoiceStatus(i, today).tone };
  const late = overdueDays(i, today);
  // "Tax (0% on materials)" only says something when there are materials or a tax
  const showTax = (i.items as any[]).some((l) => l.kind === 'material') || Number(i.tax) !== 0;
  // The job's agreed price (from its accepted quote) against what the job is billed: this bill and the ones sent before it (a draft:
  // all that are sent), so a bill never reads "more than agreed" because of a later one.
  const agreed = b.quote_id && b.price_estimate != null ? Math.round(Number(b.price_estimate) * 100) : null;
  const soFar = (jobInvs ?? []).filter((x: any) => x.id === i.id ? i.status !== 'void' : (x.status === 'sent' || x.status === 'paid') && (i.status === 'draft' || x.issued_at < i.issued_at));
  const billed = soFar.reduce((s: number, x: any) => s + Math.round(Number(x.subtotal) * 100), 0);
  const over = agreed != null && i.status !== 'void' ? billed - agreed : null;
  // The fees the request named beside the price (0102): a bill for these and nothing else, tax included, was said before the visit, though no
  // quote was agreed on.
  const fees = [Number(b.trip_fee) > 0 && tr('visit fee {sum}', { sum: usdShort(Number(b.trip_fee)) }), Number(b.urgent_fee) > 0 && tr('urgent visit {sum}', { sum: `+${usdShort(Number(b.urgent_fee))}` })].filter(Boolean).join(', ');
  const feesOnly = !b.quote_id && !acc && fees !== '' && (i.items as any[]).every((l) => l.kind === 'fee' || l.kind === 'discount')
    && soFar.reduce((s: number, x: any) => s + Math.round(Number(x.total) * 100), 0) <= Math.round((Number(b.trip_fee) || 0) * 100) + Math.round((Number(b.urgent_fee) || 0) * 100);
  // A bill above the agreed price goes out only with a word why in its notes (the database refuses it without one, 0103).
  const sayWhy = mine && i.status === 'draft' && over != null && over > 0 && !String(i.notes ?? '').trim();
  // A sent invoice keeps the agreed price it was sent with: when a later quote changed it, both are shown.
  const agreedThen = i.status !== 'draft' && i.agreed != null ? Math.round(Number(i.agreed) * 100) : null;
  // A draft keeps the agreed price its lines were written for (none: written when the job had none). When the job's is
  // another one now (a quote the client accepted later), the draft says so and is sent only once the sender ticks that
  // the lines were checked against the new price: the send then names it (Codex Part 6 review 9).
  const written = i.status === 'draft' ? (i.agreed != null ? Math.round(Number(i.agreed) * 100) : null) : undefined;
  const moved = written !== undefined && written !== agreed;
  const paidHow = PAID_HOW.find(([k]) => k === i.client_paid_how)?.[1];
  const said = i.client_paid_at ? { d: momentDayWords(i.client_paid_at, lang), how: paidHow ? ` (${tr(paidHow)})` : '', name: from, sum: usd(Number(i.total)) } : null;
  const free = nothingToPay(i); const requested = paymentRequested(i);
  const asked = requested || (i.status === 'draft' && Number(i.total) > 0);
  const wait = mine && i.status === 'draft' ? billWait(b.status) : null;
  // The client's question goes to the job's chat with the bill named in it; without a chat yet the button opens one.
  // (`two`: a long label, in Spanish above all, takes two lines on a phone and does not make the page wider)
  const two = { whiteSpace: 'normal', maxWidth: '100%' } as const;
  const ask = (label: string, cls: string) => {
    if (conv?.id) return <Link className={cls} style={two} href={`/messages/${conv.id}?inv=${i.id}`}>{label}</Link>;
    const [k, slug] = i.company_id ? ['company', i.company?.slug] : ['pro', i.pro?.slug];
    // (no page of theirs any more, NovaFides stopped it: the job's own chat)
    return <Press action={askPro} nav><input type="hidden" name={slug ? k : 'job'} value={slug ?? i.booking_id} />{!slug && i.company_id && !['on_the_way', 'in_progress'].includes(i.booking?.status) && <input type="hidden" name="office" value="1" />}<input type="hidden" name="inv" value={i.id} /><button className={cls} style={two}>{label}</button></Press>;
  };
  // Reminders about the unpaid invoice, for whoever bills the job: what went out, what goes next, "Remind now" (0083).
  const rem = !mine || shut ? null : reminderPlan(i, tr, (iso) => momentDayWords(iso, lang), (iso) => inlineSlot(iso, tr, lang));
  // The client still has to pay it.
  const toPay = isClient && requested;
  // What a button of this page did (app/invoice/actions.ts puts the word into the address), said where the button was, as long as it is so.
  const did = isClient ? (ok === 'told' && i.status === 'sent' && i.client_paid_at ? tr('{name} was told that you paid. They mark the bill paid when the money arrives.', { name: from }) : null)
    : ok === 'sent' && ['sent', 'paid'].includes(i.status) ? tr(shut ? 'The bill is issued. Print it or save it as PDF, and send it yourself.' : 'Invoice sent to the client.') : ok === 'paid' && i.status === 'paid' ? tr('Invoice marked as paid.') : ok === 'void' && i.status === 'void' ? tr('This invoice was cancelled.') : null;
  const reminded = !rem ? null : ok === 'reminded' && !rem.can ? 'Reminder sent to the client.' : ok === 'auto-off' && i.auto_remind === false ? 'Automatic reminders are off for this invoice.'
    : ok === 'auto-on' && i.auto_remind !== false ? 'Automatic reminders are on again for this invoice.' : null;
  await notesSeen(sb, page, unread);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="noprint eyebrow"><Link href={`/orders/${i.booking_id}`}>{tr('Order')}</Link> · {tr('Invoice')}</div>
      {!isClient && !mine && <div className="note noprint" style={{ marginTop: 10 }}>👁 {tr('You see this bill as the NovaFides team. Only the pro on the job or the company changes it.')}</div>}
      {shut && mine && i.status !== 'void' && <div className="note noprint" role="note" style={{ marginTop: 10 }}>{tr(i.status === 'draft' ? 'This client closed the account, so nobody reads this bill on NovaFides. Issue it here, then print it or save it as PDF and send it yourself.'
        : i.status === 'paid' ? 'This client closed the account, so nobody reads this bill on NovaFides. It stays here for your records.' : 'This client closed the account, so nobody reads this bill on NovaFides, and no reminders go out. Print it or save it as PDF, and send it yourself.')}</div>}
      <div className="card formcard inv" style={{ marginTop: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 26 }}>{tr('Invoice')} {i.number}</h1>
            <span className={`badge ${st.tone}`}>{st.tone === 'e' && i.status === 'sent' ? '⚠ ' : ''}{st.text}</span>
          </div>
          <div className="sm inv-from">
            <b>{from}</b>{i.company_id && techName && <><br />{tr('Technician')}: {techName}</>}{biz && techName && <><br />{techName}</>}
            {license && <><br />CSLB #{license}</>}
            <br /><span className="mu">{i.status === 'draft' ? tr('Not sent yet') : `${tr('Issued')}: ${momentDayWords(i.issued_at ?? i.created_at, lang)}`}</span>
            {i.paid_at && !free && <><br /><span className="mu">{tr('Paid')}: {momentDayWords(i.paid_at, lang)}</span></>}
            {i.voided_at && <><br /><span className="mu">{tr('Voided')}: {momentDayWords(i.voided_at, lang)}</span></>}
            {!isClient && i.status === 'sent' && i.reminded_at && <><br /><span className="mu">{tr('Reminder sent to the client')}: {momentDayWords(i.reminded_at, lang)}</span></>}
            {writer && <><br /><span className="mu noprint">{tr('Written by {name}', { name: shownName(String(writer), tr) })}</span></>}
          </div>
        </div>
        {/* What the bill is: how much and by when, for which job and visit. */}
        <div className="invsum">
          {i.status === 'void' ? <><b className="invbig">{tr('No payment is due')}</b><span className="mu sm">{tr('This invoice was cancelled.')}</span></>
            : free ? <b className="invbig">{tr('Nothing to pay')}</b>
            : i.status === 'paid' ? <><b className="invbig">{usd(Number(i.total))}</b><span className="sm">{tr('Paid')}{i.paid_at ? ` · ${momentDayWords(i.paid_at, lang)}` : ''}</span></>
            : <><span className="mu sm">{tr(requested ? 'Amount due' : 'Total')}</span><b className="invbig">{usd(Number(i.total))}</b>
                {requested && <span className="sm">{due ? tr('Due {d}', { d: dayWords(due, lang) }) : tr('Due on receipt')}{late > 0 && <b className="err" style={{ fontSize: "inherit" }}> · {st.text}</b>}</span>}
                {i.status === 'draft' && Number(i.total) === 0 && <span className="sm">{tr('The total is $0: the client will read “Nothing to pay”.')}</span>}</>}
          <span className="sm"><span className="mu">{tr('Job')}:</span> <Link href={`/orders/${i.booking_id}`} lang={job === own ? 'en' : undefined}>{job}</Link>{visit ? <> · {tr('Visit')}: {dateLabel(visit, lang)}</> : null}</span>
        </div>
        <div className="sm"><span className="mu">{tr('Bill to')}:</span> <b>{shownName(billTo, tr, 'Client')}</b>{address ? ` · ${address}` : ''}</div>
        <div className="invtable" tabIndex={0} role="region" aria-label={tr('Invoice lines')}>
          <table>
            <caption className="sr-only">{tr('Invoice lines')}</caption>
            <thead><tr><th scope="col">{tr('Description')}</th><th scope="col" className="r qp">{tr('Qty')}</th><th scope="col" className="r qp">{tr('Price')}</th><th scope="col" className="r">{tr('Amount')}</th></tr></thead>
            <tbody>
              {/* On a phone the quantity and price go under the description ("0.5 × $2.01") and the amount stays on the right,
                  so no column is hidden sideways (globals.css .invtable) */}
              {(i.items as any[]).map((l, k) => (
                <tr key={k}><td>{lineWords(l.description)}<br /><span className="mu xs">{tr(KIND_LABEL[l.kind as InvKind] ?? 'Fee')}<span className="invqp"> · {Number(l.qty)} × {usd(Math.abs(Number(l.price)))}</span></span></td>
                  <td className="r qp">{Number(l.qty)}</td><td className="r qp">{usd(Math.abs(Number(l.price)))}</td><td className="r">{usd(lineCents(l) / 100)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="brk" style={{ maxWidth: 320, marginLeft: 'auto', width: '100%' }}>
          <div><span>{tr('Subtotal')}</span><b>{usd(Number(i.subtotal))}</b></div>
          {showTax && <div><span>{tr('Tax')} ({Number(i.tax_rate)}% {tr('on materials')})</span><b>{usd(Number(i.tax))}</b></div>}
          <div style={{ fontSize: 18 }}><span><b>{tr('Total')}</b></span><b>{usd(Number(i.total))}</b></div>
        </div>
        {agreed != null && over != null && (over > 0
          ? <><div className="qwarn sm">⚠ {tr('Agreed price of the job: {agreed}. Billed for the job: {billed} before tax, {over} more than agreed.', { agreed: usd(agreed / 100), billed: usd(billed / 100), over: usd(over / 100) })}</div>
              {sayWhy && <div className="note noprint">{tr('Say in “Notes for the client” why the bill is higher than the agreed price: without it the bill cannot be sent.')}{' '}
                <Link href={`/invoice/new?edit=${i.id}#inv-notes`}>{tr('Say why')} →</Link></div>}</>
          : <div className="mu sm">{tr('Agreed price of the job: {agreed} (before tax).', { agreed: usd(agreed / 100) })}</div>)}
        {/* before the client pays: what was not agreed on the site is said, with the way to ask */}
        {toPay && feesOnly && <div className="mu sm noprint">{tr('Your request named these fees: {fees}. This bill is not above them.', { fees })}</div>}
        {toPay && !feesOnly && (over != null && over > 0 || !b.quote_id && !acc) && <div className="note noprint">{over != null && over > 0
          ? tr('You agreed on {agreed}. The extra {over} is asked for, not agreed: write to the pro before you pay if you do not accept it.', { agreed: usd(agreed! / 100), over: usd(over / 100) })
          : <>{unanswered ? tr('The pro sent a quote of {sum}, and you did not answer it, so no price was agreed on NovaFides before this job. Compare the bill with what you agreed in person, and ask the pro before you pay if something is not clear.', { sum: usd(Number(unanswered.total)) })
            : tr('No price was agreed on NovaFides before this job. Compare the bill with what you agreed in person, and ask the pro before you pay if something is not clear.')}
            {fees && ` ${tr('Your request named these fees: {fees}.', { fees })}${Number(b.trip_fee) > 0 ? ` ${tr('The visit fee goes toward the price if you hire the pro.')}` : ''}`}</>}
          <div className="chips" style={{ marginTop: 6 }}>{ask(tr('Question about this bill? Ask the pro'), 'btn ghost sm')}</div></div>}
        {agreedThen != null && agreedThen !== agreed && <div className="mu sm">{tr('When this invoice was sent, the agreed price was {then} (before tax).', { then: usd(agreedThen / 100) })}</div>}
        {/* a draft saved before a new quote changed the agreed price says so here too, next to its Send button */}
        {moved && <div className="note noprint" role="status">⚠ {written != null && agreed != null
          ? tr('The agreed price changed to {now} after this draft was saved (it was {was}). Check the lines before sending.', { now: usd(agreed / 100), was: usd(written / 100) })
          : tr('The agreed price of the job changed after this draft was saved. Check the lines before sending.')}</div>}
        {said && i.status === 'sent' && <div className="note">{isClient
          ? tr('You said you paid on {d}{how}. {name} marks the bill paid when the money arrives.', said)
          : tr('The client says they paid on {d}{how}. Check and mark it paid.', said)}</div>}
        {/* cancelled after "I've paid": the payment does not disappear with the bill, for neither of the two */}
        {said && i.status === 'void' && <div className="note">{isClient
          ? tr('You said you paid on {d}{how}, and the bill was cancelled after that. Agree with {name} on the money.', said)
          : tr('The client said they paid on {d}{how}, and the bill was cancelled after that. Agree with them on the money in the job’s chat.', said)}</div>}
        {/* how to pay, or the plain fact that it is not written, with the way to ask: "as shown above" is said only when it stands above */}
        {asked && (i.payment_instructions
          ? <div className="note"><b>{tr('How to pay')}:</b><br /><span style={{ whiteSpace: 'pre-wrap' }} lang={textLang(i.payment_instructions, 'en')}>{i.payment_instructions}</span></div>
          : isClient ? <div className="note"><b>{tr('How to pay')}:</b><br />{tr('It is not written on this bill. Ask in the job’s chat, and pay only with the details you get there.')}<div className="chips noprint" style={{ marginTop: 6 }}>{ask(tr('Ask how to pay'), 'btn ghost sm')}</div></div>
          : mine && !(shut && i.status !== 'draft') && <div className="note noprint">⚠ {i.status === 'draft'
            ? <>{tr(shut ? 'You have not written how to pay: add it before you issue the bill.' : 'You have not written how to pay. The client will have to ask you: add it before you send the bill.')}{' '}<Link href={`/invoice/new?edit=${i.id}#inv-pay`}>{tr('Add how to pay')} →</Link></>
            : <>{tr('This bill does not say how to pay: write it to the client in the job’s chat.')}{' '}{conv?.id && <Link href={`/messages/${conv.id}`}>{tr('Open the chat')} →</Link>}</>}</div>)}
        {asked && i.status === 'sent' && i.payment_instructions && <div className="sm">🔒 {tr('Pay only with the details on this invoice. If anyone asks you to pay another way or to another account, ask the pro in this job’s chat first.')}</div>}
        {i.notes && <div className="sm" style={{ whiteSpace: 'pre-wrap' }} lang={textLang(i.notes, 'en')}>{i.notes}</div>}
        {/* "pay the pro directly" only where money is still asked: a void or paid invoice says no payment is due */}
        <div className="mu xs">{asked && i.payment_instructions ? tr('Booked through NovaFides Marketplace. NovaFides does not take payments; pay the pro directly as shown above.') : tr('Booked through NovaFides Marketplace. NovaFides does not take payments.')}</div>
      </div>
      {rem && <div className="card inv-rem noprint" id="reminders">
        <b>{tr('Reminders to the client')}</b>
        <p className="sm" style={{ margin: 0 }}>{rem.text}</p>
        {reminded && <Said ok text={tr(reminded)} drop="ok" />}
        <div className="chips">
          {rem.can ? <PressStep key={`remind-${i.id}-${i.reminders ?? 0}`} act={remindNow} fields={{ id: i.id }} className="btn ghost sm" label={`🔔 ${tr('Remind now')}`}
            ask={tr('Send the client a reminder about invoice {n} now?', { n: i.number })} note={tr('They get a short note with a link to this invoice. One reminder a day at most.')} yes={tr('Yes, remind')} />
            : <span className="mu sm">{rem.why}</span>}
          {/* the switch only while an automatic one can still go out */}
          {rem.more && <Press action={setAutoRemind}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="on" value={i.auto_remind === false ? '1' : '0'} />
            <button className="btn ghost sm" style={two}>{tr(i.auto_remind === false ? 'Turn on automatic reminders' : 'Turn off automatic reminders')}</button></Press>}
        </div>
      </div>}
      {/* typed for this bill in this browser and not in it (a save without an answer): said before it is sent */}
      {mine && <div className="noprint"><KeptBill uid={me.id} booking={i.booking_id} bill={madeOf(i)} made={(jobInvs ?? []).map((x: any) => ({ id: x.id, key: x.submit_key }))} /></div>}
      {did && <div className="noprint" style={{ marginTop: 14 }}><Said ok text={did} drop="ok" /></div>}
      <div className="chips noprint" style={{ marginTop: 14 }}>
        <PrintButton label={tr('Print / save as PDF')} />
        {mine && i.status === 'draft' && <><Link className="btn ghost" href={`/invoice/new?edit=${i.id}`}>{tr('Edit')}</Link>
          {/* keyed by the version and the agreed price it shows: a refresh that brings another price or a teammate's edit
              starts with the box clear, so a tick given for one price never sends the lines against another (Codex Part 6
              review 10) */}
          {wait && <span className="mu sm" role="status">{tr(wait)}</span>}
          {!wait && !sayWhy && <Press key={`send-${i.id}-${i.rev ?? ''}-${agreed ?? 'none'}`} action={sendInvoice} className="chips"><input type="hidden" name="id" value={i.id} /><input type="hidden" name="rev" value={i.rev ?? ''} />
            {moved
              ? <label className="sm invcheck"><input type="checkbox" name="agreed" value={agreed != null ? (agreed / 100).toFixed(2) : ''} required />{' '}
                  {agreed != null ? tr('I checked the lines against the new agreed price of {now}', { now: usd(agreed / 100) }) : tr('I checked the lines: the job has no agreed price now')}</label>
              : <input type="hidden" name="agreed" value={agreed != null ? (agreed / 100).toFixed(2) : ''} />}
            <button className="btn">{tr(shut ? 'Issue the bill' : 'Send to client')}</button></Press>}</>}
        {/* keyed by the invoice's version: a refresh that brings a newer one (a teammate's edit) closes an open question, so
            "Yes" never acts on a version the question was not asked about (Codex Part 6 review 9) */}
        {mine && i.status === 'sent' && !free && <PressStep key={`paid-${i.id}-${i.status}-${i.rev ?? ''}`} act={markPaid} fields={{ id: i.id }} className="btn" label={tr('Mark as paid')}
          ask={tr('Mark invoice {n} as paid?', { n: i.number })} note={tr(shut ? 'Do it when the money has arrived. A paid invoice cannot be changed.' : 'Do it when the money has arrived. The client is told, and a paid invoice cannot be changed.')} yes={tr('Yes, it is paid')} />}
        {mine && ['draft', 'sent'].includes(i.status) && <PressStep key={`void-${i.id}-${i.status}-${i.rev ?? ''}`} act={voidInvoice} fields={{ id: i.id, was: i.status, ...(i.status === 'draft' && i.rev != null ? { rev: String(i.rev) } : {}), ...(i.status === 'sent' ? { told: i.client_paid_at ? '1' : '0' } : {}) }} label={tr('Void invoice')}
          ask={tr('Void invoice {n}?', { n: i.number })} note={i.status === 'sent' && said && !shut
            ? tr('The client says they paid {sum} on {d}{how}. If the money has arrived, press “Mark as paid” instead. Void the bill only if it is wrong: the client is told to agree with you on the money. This cannot be undone.', said)
            : tr(i.status === 'sent' && !shut ? 'This cannot be undone. The client is told that no payment is due.' : 'This cannot be undone.')} yes={tr('Yes, void it')} />}
        {toPay && (
          <Press action={clientPaid} className="chips">
            <input type="hidden" name="id" value={i.id} />
            <label className="sm">{tr('Paid how?')} <select className="inp" name="how" defaultValue="" style={{ width: 'auto', display: 'inline-block' }}>
              <option value="">{tr('Choose (optional)')}</option>{PAID_HOW.map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}
            </select></label>
            <button className="btn ghost">{tr('I’ve paid')}</button>
          </Press>)}
        {isClient && ask(tr('Question about this bill? Ask the pro'), 'btn ghost')}
      </div>
      {/* the other side pays, marks it paid or cancels it while the page stands open */}
      <AutoRefresh calm seconds={i.status === 'sent' ? 60 : 0} />
    </div></section>
  );
}
