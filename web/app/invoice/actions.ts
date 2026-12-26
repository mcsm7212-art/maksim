'use server';
import { createHash } from 'crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { DUE_DAYS, INV_KINDS, invoiceSums, licenseWords, lineCents, MAX_LINES, sameBill, twoDecimals, type BillWords, type InvLine } from '@/lib/invoices';
import { LOST, refused } from '@/lib/lost';
import { usd } from '@/lib/money';
import { OTHER_NOW, otherNow, SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dealError } from '@/lib/text-rules';
import { billWait } from './new/not-yet';
import { OUT } from './new/words';

/** `agreedNow`: the job's agreed price when a send was refused because it changed (the form shows it to check). `vars`: the
 *  sums the words of the error name. `bill`: the bill the error is about, when the form is not on its page. */
export type InvoiceState = { error?: string; vars?: Record<string, string>; agreedNow?: number | null; bill?: string } | undefined;
const CHANGED = 'This draft was changed in another tab or by a teammate after you opened it, so your changes were not saved. Open the draft again to see it as it is now.';
const AGREED = 'The agreed price of the job changed while this page was open. Check the lines against the new price, then send again.';
const SENT = 'This invoice was already sent, so it cannot be changed. Void it and send a new one.', CLOSED = 'This invoice is already paid or void, so it cannot be changed.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The save key after this one: the bill the first one made was voided, and the same form writes a new one. */
const nextKey = (k: string) => { const h = createHash('sha256').update(k).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const ABOVE = 'This bill is above the agreed price of the job. Say why in “Notes for the client”, then send it again.';

/** What the database said, in words the pro understands (never its raw message). */
function invError(m: string): string {
  const deal = dealError(m); if (deal) return deal;
  if (m.includes('agreed price changed')) return AGREED;
  if (m.includes('above the agreed price')) return ABOVE;
  if (m.includes('sent invoice cannot')) return SENT;
  if (m.includes('paid or void') || m.includes('void invoice') || m.includes('paid invoice')) return CLOSED;
  if (m.includes('assign a technician')) return 'Assign a technician to this job before billing it.';
  if (m.includes('already has an invoice')) return 'This job already has an invoice. Open it from the job, or choose “Add another invoice for this job”.';
  if (m.includes('invalid invoice line')) return 'Check the lines: each needs a description, a quantity above 0 and a price in dollars and cents.';
  if (m.includes('total cannot be negative')) return 'The total cannot be below zero. Check the discount.';
  if (m.includes('row-level security') || m.includes('permission denied')) return 'You cannot bill this job.';
  return 'Could not save the invoice. Please try again.';
}

/** The job's agreed price as the page showed it (dollars, or none): an invoice is sent only against the price it was
 *  written for (the database compares it with the job's price now). A form without it (an older page) sends none. */
function shownAgreed(f: FormData): { agreed?: number | null } {
  if (!f.has('agreed')) return {};
  const v = String(f.get('agreed') ?? '').trim();
  return { agreed: /^\d{1,8}(\.\d{1,2})?$/.test(v) ? Number(v) : null };
}

export async function saveInvoice(_p: InvoiceState, f: FormData): Promise<InvoiceState> {
  if (!isLive()) return { error: 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.' };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; // no jump to the sign-in: the lines typed stay
  if (otherNow(f, me.id)) return { error: OTHER_NOW }; // the lines and the way to pay are those of the account of before
  let raw: unknown;
  try { raw = JSON.parse(String(f.get('items') ?? '[]')); } catch { return { error: 'Add at least one line.' }; }
  if (!Array.isArray(raw)) return { error: 'Add at least one line.' };
  // Every line is checked as the form checks it: nothing is cut or dropped without a word (an empty row is not a line).
  const items: InvLine[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const description = String(r?.description ?? '').trim(); const qty = Number(r?.qty); const price = Math.abs(Number(r?.price));
    if (!description && !(price > 0)) continue;
    if (!INV_KINDS.includes(r?.kind as InvLine['kind'])) return { error: 'Check the lines: each needs a description, a quantity above 0 and a price in dollars and cents.' };
    if (!description) return { error: 'A line has a price but no description. Describe it or remove it.' };
    if (description.length > 120) return { error: 'A line description can have at most 120 characters.' };
    if (!(qty > 0) || qty > 1000 || !twoDecimals(qty)) return { error: 'Check the quantities: more than 0, at most 1,000, with up to 2 decimals (like 1.5).' };
    if (!Number.isFinite(price) || price > 500000 || Math.abs(lineCents({ kind: r.kind as InvLine['kind'], qty, price })) > 50000000 || !twoDecimals(price)) return { error: 'Check the prices: dollars and cents (like 12.50), at most $500,000 a line.' };
    items.push({ kind: r.kind as InvLine['kind'], description, qty, price });
  }
  if (!items.length) return { error: 'Add at least one line.' };
  if (items.length > MAX_LINES) return { error: 'An invoice can have at most 40 lines.' };
  // A job nobody named a price for opens without one (0090), and a sent invoice cannot be changed: one quick tap on Send
  // must not give the client a bill for nothing. Free work still has a way: the draft's own page, where the $0 is seen.
  if (f.get('send') && !items.some((l) => l.price > 0)) return { error: 'The invoice is $0: type the price first. If the work was free, save a draft and send it from there.' };
  const rate = Number(String(f.get('tax_rate') ?? '').replace(',', '.') || 0);
  if (!Number.isFinite(rate) || rate < 0 || rate > 15 || Math.abs(rate * 1000 - Math.round(rate * 1000)) > 1e-6) return { error: 'Sales tax is a percent from 0 to 15, like 9.375.' };
  const due = Number(f.get('due') ?? 0);
  const words: BillWords = {
    items, tax_rate: rate, due_days: (DUE_DAYS as readonly number[]).includes(due) ? due : 0,
    notes: String(f.get('notes') ?? '').trim().slice(0, 1000) || null,
    payment_instructions: String(f.get('payment') ?? '').trim().slice(0, 500) || null,
  };
  const row = { ...words, status: f.get('send') ? 'sent' : 'draft', ...shownAgreed(f) };
  const sb = await supabaseServer();
  const id = String(f.get('id') ?? ''); let key = UUID.test(String(f.get('key') ?? '')) ? String(f.get('key')) : null;
  // The bill of this form: the draft it was opened for, or the one a press before this one has made, when only the answer to it was
  // lost (one save per form: a second tap makes no second bill). One that was voided since leaves the form to a new bill.
  type Cur = BillWords & { id: string; status: string; rev: number }; const COLS = 'id, status, rev, items, tax_rate, due_days, notes, payment_instructions';
  const own = async (): Promise<Cur | null> => {
    for (let turn = 0; turn < 20; turn++) {
      if (!id && !key) return null;
      const q = sb.from('invoices').select(COLS), a = await (id ? q.eq('id', id) : q.eq('created_by', me.id).eq('submit_key', key!)).maybeSingle();
      if (a.error && !refused(a.error.code)) throw a.error;
      const b = a.data as Cur | null; if (id || b?.status !== 'void') return b;
      key = nextKey(key!);
    }
    return null;
  };
  // The words of this form's presses that got no answer: a draft that says them was saved by one of those, not by somebody else.
  const sentBefore = (b: Cur) => { try { const was = JSON.parse(String(f.get('was') ?? '[]')) as BillWords[]; return Array.isArray(was) && was.slice(0, 9).some((w) => sameBill(b, w)); } catch { return false; } };
  const booking = String(f.get('booking') ?? '');
  let res, cur: Cur | null;
  try { cur = await own(); } catch { return { error: LOST }; }
  if (id && !cur) return { error: 'You cannot bill this job.' };
  if (!cur) {
    // One invoice per job, unless the pro means a second one ("Add another invoice for this job"). (Asked again when there is one:
    // it may be this form's own first save, a moment ago.)
    const had = f.get('another') === '1' ? null : (await sb.from('invoices').select('id').eq('booking_id', booking).neq('status', 'void').limit(1)).data;
    // `extra`: the pro chose another invoice for this job (the database refuses a second one otherwise, also from two tabs).
    if (!had?.length) res = await sb.from('invoices').insert({ ...row, booking_id: booking, created_by: me.id, extra: f.get('another') === '1', ...(key ? { submit_key: key } : {}) }).select('id').single();
    if (had?.length || res?.error) try { cur = await own(); } catch { return { error: LOST }; }
    if (had?.length && !cur) return { error: 'This job already has an invoice. Open it from the job, or choose “Add another invoice for this job”.' };
  }
  if (cur) {
    const same = sameBill(cur, words), mine = same || (!id && cur.rev === 0) || sentBefore(cur), bill = id ? {} : { bill: cur.id };
    // Only a draft is edited; a sent one stays as the client got it (the database refuses it too). It says the same: the press before
    // this one did the work, and its page opens.
    if (cur.status !== 'draft') {
      if (same && cur.status !== 'void') redirect(`/invoice/${cur.id}`);
      return { error: cur.status !== 'sent' ? CLOSED : !id || mine ? OUT : SENT, bill: cur.id };
    }
    // And only the version this form was opened with, or saved itself: a change made meanwhile in another tab or by a teammate is not
    // overwritten unseen.
    if (!id && !mine) return { error: CHANGED, ...bill };
    const rev = mine ? String(cur.rev) : String(f.get('rev') ?? '');
    let upd = sb.from('invoices').update(row).eq('id', cur.id).eq('status', 'draft');
    if (/^\d{1,9}$/.test(rev)) upd = upd.eq('rev', Number(rev));
    res = await upd.select('id').maybeSingle();
    if (!res.error && !res.data) {
      const { data: now } = await sb.from('invoices').select('status').eq('id', cur.id).maybeSingle();
      return { error: now?.status === 'draft' ? CHANGED : now?.status === 'sent' ? SENT : CLOSED, ...bill };
    }
  }
  if (!res) return { error: invError('') };
  if (res.error && !refused(res.error.code)) return { error: LOST };
  if (res.error && res.error.message.includes('agreed price changed')) {
    // The form shows the new price and lets the pro check the lines against it before sending again.
    const { data: bk } = await sb.from('bookings').select('quote_id, price_estimate').eq('id', booking).maybeSingle();
    return { error: AGREED, ...(bk ? { agreedNow: bk.quote_id && bk.price_estimate != null ? Number(bk.price_estimate) : null } : {}) };
  }
  if (res.error && res.error.message.includes('license needed')) {
    // The refusal names the sum the rule counts, with the tax: the lines alone may be under $1,000.
    const { data: rest } = await sb.from('invoices').select('id, total, tax').eq('booking_id', booking).neq('status', 'void');
    const others = (rest ?? []).filter((x) => x.id !== cur?.id); const now = invoiceSums(items, rate);
    const cents = now.total + others.reduce((n, x) => n + Math.round(Number(x.total) * 100), 0);
    return { error: licenseWords(cents, now.tax > 0 || others.some((x) => Number(x.tax) > 0)), vars: { sum: usd(cents / 100) } };
  }
  if (res.error && res.error.message.includes('work has not started')) {
    // The page was opened while the job could be billed, or it is a draft from before the work: the same words as on the page.
    const { data: bk } = await sb.from('bookings').select('status').eq('id', booking).maybeSingle();
    return { error: billWait(bk?.status) ?? invError('') };
  }
  if (res.error || !res.data) return { error: invError(res.error?.message ?? '') };
  revalidatePath('/account'); revalidatePath('/business/board');
  redirect(`/invoice/${res.data.id}`);
}

/** Send, mark paid or void: only from the state the button was shown in, so a second tab or a late tap changes nothing. */
async function setInvoiceStatus(f: FormData, status: 'sent' | 'paid' | 'void') {
  const me = await getMe(); if (!me) redirect('/login');
  const sb = await supabaseServer();
  const id = String(f.get('id'));
  // Void: from the state the page showed (a stale tab of a draft must not void the invoice sent meanwhile); a form
  // without it (a page loaded before this change) voids a draft or a sent one, as before.
  const was = String(f.get('was') ?? '');
  const from = status === 'sent' ? ['draft'] : status === 'paid' ? ['sent'] : was === 'draft' || was === 'sent' ? [was] : ['draft', 'sent'];
  let upd = sb.from('invoices').update({ status, ...(status === 'sent' ? shownAgreed(f) : {}) }).eq('id', id).in('status', from);
  // Send, or void a draft: only the version of the draft the page showed (a teammate or another tab may have changed it
  // since: their corrected draft is not voided or sent unseen).
  const rev = String(f.get('rev') ?? '');
  if ((status === 'sent' || (status === 'void' && was === 'draft')) && /^\d{1,9}$/.test(rev)) upd = upd.eq('rev', Number(rev));
  // Void a sent invoice: not when the client said "I've paid" after the page was shown. The pro sees the client's note
  // first, and the client is not told "no payment is due" right after paying unseen (Codex Part 6 review 46).
  if (status === 'void' && was === 'sent' && f.get('told') === '0') upd = upd.is('client_paid_at', null);
  const { data, error } = await upd.select('id');
  revalidatePath(`/invoice/${id}`); revalidatePath('/account'); revalidatePath('/business/board');
  // A draft whose job has not begun is not sent yet: its own form says so, with the way to the job.
  if (error?.message.includes('work has not started')) redirect(`/invoice/new?edit=${id}`);
  // The database checks the license again when an invoice is sent; the pro sees why it was not.
  if (error) redirect(`/invoice/${id}?err=${error.message.includes('agreed price changed') ? 'agreed' : error.message.includes('above the agreed price') ? 'above' : error.message.includes('license needed') ? 'license' : error.message.includes('permission denied') ? 'denied' : 'failed'}`);
  if (!data?.length) redirect(`/invoice/${id}?err=stale`);
  redirect(`/invoice/${id}`);
}
export async function sendInvoice(f: FormData) { await setInvoiceStatus(f, 'sent'); }
export async function markPaid(f: FormData) { await setInvoiceStatus(f, 'paid'); }
export async function voidInvoice(f: FormData) { await setInvoiceStatus(f, 'void'); }

/** "I've paid": the client records that they paid (and how). No money moves; the pro is told and marks it paid. */
export async function clientPaid(f: FormData) {
  const id = String(f.get('id') ?? '');
  const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(`/invoice/${id}`)}`);
  const how = String(f.get('how') ?? '').trim() || null;
  const sb = await supabaseServer();
  const { error } = await sb.rpc('client_paid', { inv: id, how });
  revalidatePath(`/invoice/${id}`);
  if (error) redirect(`/invoice/${id}?err=${error.message.includes('not waiting') ? 'stale' : 'failed'}`);
  redirect(`/invoice/${id}?ok=told`);
}

/** "Remind now": the client gets a short note about the unpaid invoice now (database remind_invoice, 0083: one a day,
 *  five in all, only while the invoice waits for payment). */
export async function remindNow(f: FormData) {
  const me = await getMe(); const id = String(f.get('id') ?? '');
  if (!me) redirect(`/login?next=${encodeURIComponent(`/invoice/${id}`)}`);
  const { error } = await (await supabaseServer()).rpc('remind_invoice', { inv: id });
  revalidatePath(`/invoice/${id}`); revalidatePath('/account'); revalidatePath('/account/invoices');
  if (error) redirect(`/invoice/${id}?err=${remindError(error.message)}`);
  redirect(`/invoice/${id}?ok=reminded`);
}
/** Automatic reminders off (a payment plan, a client who is a friend) or on again, for one invoice. */
export async function setAutoRemind(f: FormData) {
  const me = await getMe(); const id = String(f.get('id') ?? ''); const on = f.get('on') === '1';
  if (!me) redirect(`/login?next=${encodeURIComponent(`/invoice/${id}`)}`);
  const { error } = await (await supabaseServer()).rpc('set_invoice_reminders', { inv: id, auto: on });
  revalidatePath(`/invoice/${id}`); revalidatePath('/account'); revalidatePath('/account/invoices');
  if (error) redirect(`/invoice/${id}?err=${remindError(error.message)}`);
  redirect(`/invoice/${id}?ok=${on ? 'auto-on' : 'auto-off'}`);
}
const remindError = (m: string) => (m.includes('too soon') ? 'soon' : m.includes('too many') ? 'many' : m.includes('not waiting') ? 'stale' : m.includes('permission denied') ? 'denied' : 'failed');
