'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { openChat } from '@/app/messages/actions';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { getT } from '@/lib/i18n';
import { draftRevision, DUE_DAYS, INV_KINDS, invoiceSums, licenseWords, lineCents, MAX_LINES, nextKey, sameBill, twoDecimals, type BillWords, type InvLine } from '@/lib/invoices';
import { LOST, LOST_PRESS, refused } from '@/lib/lost';
import { usd } from '@/lib/money';
import { OTHER_NOW, otherNow, SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dealError } from '@/lib/text-rules';
import { billWait } from './new/not-yet';
import { CHANGED, OUT, THERE } from './new/words';

/** `agreedNow`: the job's agreed price when a send was refused because it changed (the form shows it to check). `vars`: the
 *  sums the words of the error name. `bill`: the bill the error is about, when the form is not on its page. */
export type InvoiceState = { error?: string; vars?: Record<string, string>; agreedNow?: number | null; bill?: string } | undefined;
const AGREED = 'The agreed price of the job changed while this page was open. Check the lines against the new price, then send again.';
const SENT = 'This invoice was already sent, so it cannot be changed. Void it and send a new one.', CLOSED = 'This invoice is already paid or void, so it cannot be changed.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ABOVE = 'This bill is above the agreed price of the job. Say why in “Notes for the client”, then send it again.';

/** What the database said, in words the pro understands (never its raw message). `other`: when it is none of these. */
function invError(m: string, other = 'Could not save the invoice. Please try again.'): string {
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
  return other;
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
    notes: formText(f.get('notes'), 1000) || null,
    payment_instructions: formText(f.get('payment'), 500) || null,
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
    const q = f.get('another') === '1' ? null : await sb.from('invoices').select('id').eq('booking_id', booking).neq('status', 'void').limit(1);
    if (q?.error && !refused(q.error.code)) return { error: LOST };
    const had = q?.data;
    // `extra`: the pro chose another invoice for this job (the database refuses a second one otherwise, also from two tabs).
    if (!had?.length) res = await sb.from('invoices').insert({ ...row, booking_id: booking, created_by: me.id, extra: f.get('another') === '1', ...(key ? { submit_key: key } : {}) }).select('id').single();
    if (had?.length || res?.error) try { cur = await own(); } catch { return { error: LOST }; }
    if (had?.length && !cur) return { error: 'This job already has an invoice. Open it from the job, or choose “Add another invoice for this job”.' };
  }
  if (cur) {
    const same = sameBill(cur, words), retry = sentBefore(cur), mine = same || retry, bill = id ? {} : { bill: cur.id };
    // Only a draft is edited; a sent one stays as the client got it (the database refuses it too). It says the same: the press before
    // this one did the work, and its page opens.
    if (cur.status !== 'draft') {
      if (same && cur.status !== 'void') redirect(`/invoice/${cur.id}`);
      return { error: cur.status !== 'sent' ? CLOSED : !id || mine ? OUT : SENT, bill: cur.id };
    }
    // And only the version this form was opened with, or saved itself: a change made meanwhile in another tab or by a teammate is not
    // overwritten unseen, nor is the bill that another tab with the same new form has made (one save key for both).
    if (!id && !mine) return { error: THERE, ...bill };
    // Equal lines do not prove that the version is ours: a teammate may have checked a new
    // agreement without changing a line. Only a known lost save can advance this edit's revision.
    const rev = !id || retry ? cur.rev : draftRevision(f.get('rev'));
    if (rev == null || rev !== cur.rev) return { error: CHANGED, ...bill };
    res = await sb.from('invoices').update(row).eq('id', cur.id).eq('status', 'draft').eq('rev', rev).select('id').maybeSingle();
    if (!res.error && !res.data) {
      const { data: now, error: silent } = await sb.from('invoices').select('status').eq('id', cur.id).maybeSingle(); if (silent) return { error: LOST };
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
    const { data: rest, error: silent } = await sb.from('invoices').select('id, total, tax').eq('booking_id', booking).neq('status', 'void');
    if (silent) return { error: invError('') }; // (a sum without the other bills of this job would contradict the refusal)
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

/** The answer to a button of the bill's page. What went wrong stands beside the button (components/Press.tsx); what was done, where the
 *  button was (?ok=). Without an answer of the database the page is left as it is: its own questions would get none either. */
type Pressed = { error?: string; ok?: string } | undefined;
const STALE = 'This invoice changed in the meantime. The page shows it as it is now.', SAME = 'The invoice was not changed. Please try again.';

/** Send, mark paid or void: only from the state the button was shown in, so a second tab or a late tap changes nothing. */
async function setInvoiceStatus(f: FormData, status: 'sent' | 'paid' | 'void'): Promise<Pressed> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const sb = await supabaseServer();
  const id = String(f.get('id'));
  // Void only from the state on the page. An older page without that state must be refreshed.
  const was = String(f.get('was') ?? '');
  if (status === 'void' && was !== 'draft' && was !== 'sent') { revalidatePath(`/invoice/${id}`); return { error: STALE }; }
  const from = status === 'sent' ? ['draft'] : status === 'paid' ? ['sent'] : [was];
  let upd = sb.from('invoices').update({ status, ...(status === 'sent' ? shownAgreed(f) : {}) }).eq('id', id).in('status', from);
  // Send, or void a draft: only the version of the draft the page showed (a teammate or another tab may have changed it
  // since: their corrected draft is not voided or sent unseen).
  const rev = draftRevision(f.get('rev'));
  if (status === 'sent' || (status === 'void' && was === 'draft')) {
    if (rev == null) { revalidatePath(`/invoice/${id}`); return { error: STALE }; }
    upd = upd.eq('rev', rev);
  }
  // Void a sent invoice: not when the client said "I've paid" after the page was shown. The pro sees the client's note
  // first, and the client is not told "no payment is due" right after paying unseen (Codex Part 6 review 46).
  if (status === 'void' && was === 'sent' && f.get('told') !== '1') upd = upd.is('client_paid_at', null);
  const { data, error } = await upd.select('id');
  // The bill as it is now, for the words of a refusal, or when nothing changed.
  const { data: now, error: silent } = data?.length ? { data: null, error: null } : await sb.from('invoices').select('status, rev, booking:bookings(status, bills:invoices(status, total, tax))').eq('id', id).maybeSingle();
  if ([error, silent].some((e) => e && !refused(e.code))) return { error: LOST_PRESS };
  revalidatePath(`/invoice/${id}`); revalidatePath('/account'); revalidatePath('/business/board');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const job: any = now?.booking;
  // A draft whose job has not begun is not sent yet: the words of its own form.
  if (error?.message.includes('work has not started')) return { error: billWait(job?.status) ?? SAME };
  // The database checks the license again when an invoice is sent: the words name the sum it counts.
  if (error?.message.includes('license needed') && job) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const live = (job.bills as any[]).filter((x) => x.status !== 'void'), cents = live.reduce((n, x) => n + Math.round(Number(x.total) * 100), 0);
    return { error: (await getT())(licenseWords(cents, live.some((x) => Number(x.tax) > 0)), { sum: usd(cents / 100) }) };
  }
  if (error) return { error: invError(error.message, SAME) };
  // Nothing changed, and the bill is where this press wanted it, as its page showed it (a send makes the next version): the press before
  // this one did the work and its answer was lost.
  const there = now && (status === 'sent' ? ['sent', 'paid'].includes(now.status) && now.rev === Number(rev) + 1 : now.status === status);
  if (!data?.length && !there) return { error: STALE };
  redirect(`/invoice/${id}?ok=${status}`);
}
export async function sendInvoice(_p: Pressed, f: FormData): Promise<Pressed> { return setInvoiceStatus(f, 'sent'); }
export async function markPaid(_p: Pressed, f: FormData): Promise<Pressed> { return setInvoiceStatus(f, 'paid'); }
export async function voidInvoice(_p: Pressed, f: FormData): Promise<Pressed> { return setInvoiceStatus(f, 'void'); }

/** "I've paid": the client records that they paid (and how). No money moves; the pro is told and marks it paid. Said twice, it is the first
 *  one that counts. */
export async function clientPaid(_p: Pressed, f: FormData): Promise<Pressed> {
  const id = String(f.get('id') ?? '');
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const how = String(f.get('how') ?? '').trim() || null;
  const { error } = await (await supabaseServer()).rpc('client_paid', { inv: id, how });
  if (error && !refused(error.code)) return { error: LOST_PRESS };
  revalidatePath(`/invoice/${id}`);
  if (error) return { error: error.message.includes('not waiting') ? STALE : SAME };
  redirect(`/invoice/${id}?ok=told`);
}

/** "Ask the pro" on a bill whose job has no chat yet: the chat opens with the bill named in it (openChat, which goes to another page in any
 *  case). Behind a button of this page, so the bill stays when there is no signal, and when the sign-in has ended. */
export async function askPro(_p: Pressed, f: FormData): Promise<Pressed> {
  if (!(await getMe())) return { error: SIGNED_OUT };
  return openChat(undefined, f);
}

/** "Remind now": the client gets a short note about the unpaid invoice now (database remind_invoice, 0083: one a day,
 *  five in all, only while the invoice waits for payment). */
export async function remindNow(_p: Pressed, f: FormData): Promise<Pressed> {
  // (pressed again after an answer that was lost: the reminder of a moment ago is the one meant, and no second one goes out)
  return reminders(f, 'remind_invoice', {}, 'reminded', f.get('again') ? 'too soon' : undefined);
}
/** Automatic reminders off (a payment plan, a client who is a friend) or on again, for one invoice. */
export async function setAutoRemind(_p: Pressed, f: FormData): Promise<Pressed> {
  const on = f.get('on') === '1'; return reminders(f, 'set_invoice_reminders', { auto: on }, on ? 'auto-on' : 'auto-off');
}
async function reminders(f: FormData, fn: string, args: Record<string, unknown>, ok: string, done?: string): Promise<Pressed> {
  const id = String(f.get('id') ?? ''); const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const { error } = await (await supabaseServer()).rpc(fn, { inv: id, ...args });
  if (error && !refused(error.code)) return { error: LOST_PRESS };
  revalidatePath(`/invoice/${id}`); revalidatePath('/account'); revalidatePath('/account/invoices');
  const m = error && !(done && error.message.includes(done)) ? error.message : null;
  if (m) return { error: m.includes('too soon') ? 'A reminder went out less than a day ago. One reminder a day at most.' : m.includes('too many') ? 'Five reminders went out already. Write to the client in the job’s chat instead.'
    : m.includes('account closed') ? 'This client closed the account, so nobody would read it.' : m.includes('not waiting') ? STALE : invError(m, SAME) };
  redirect(`/invoice/${id}?ok=${ok}`);
}
