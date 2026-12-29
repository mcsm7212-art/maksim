// Invoice sums and words shared by the form (in the browser), the invoice page and the lists. The database computes the
// same numbers (public.invoice_before): a line is round(qty × price, 2), tax is round(materials × rate / 100, 2), both
// rounded half away from zero. Here they are integer cents, so the form, the page, the print and the database agree.

import { FORMS, nForm, type Lang, type T } from './i18n-base';
import { pacificParts } from './time';

export type InvKind = 'labor' | 'material' | 'fee' | 'discount';
export type InvLine = { kind: InvKind; description: string; qty: number; price: number };
/** What a bill says to its client, as its form sends it and as the site keeps it. */
export type BillWords = { items: InvLine[]; tax_rate: number | string | null; due_days: number | null; notes: string | null; payment_instructions: string | null };
/** A bill as it stands on the site, for the browser that may keep words typed for it (app/invoice/new/kept.ts). */
export type Made = { key: string | null; id: string; status: string; rev: number; words: BillWords };
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export const madeOf = (x: any): Made => ({ key: x.submit_key ?? null, id: x.id, status: x.status, rev: x.rev, words: { items: x.items, tax_rate: x.tax_rate, due_days: x.due_days, notes: x.notes, payment_instructions: x.payment_instructions } });
/** Do two of them say the same? Field by field: the database gives the parts of a line back in an order of its own, and a form sends
 *  its line breaks in another way than it holds them. */
export const sameBill = (a: BillWords, b: BillWords): boolean => {
  const say = (x: string | null | undefined) => (x ?? '').replace(/\r\n?/g, '\n').trim(), n = (x: unknown) => Number(x ?? 0), one = (l: InvLine) => [l.kind, say(l.description), n(l.qty), Math.abs(n(l.price))].join('\n');
  return a.items.length === b.items.length && a.items.every((l, i) => one(l) === one(b.items[i])) && n(a.tax_rate) === n(b.tax_rate) && n(a.due_days) === n(b.due_days)
    && say(a.notes) === say(b.notes) && say(a.payment_instructions) === say(b.payment_instructions);
};
/** The save key after this one: the bill it made was voided, and the same form writes a new one. Only the last four signs count on, so a browser
 *  that keeps words for the first key knows by the rest of it whose they are (sameForm). */
export const nextKey = (k: string): string => k.slice(0, 32) + ((parseInt(k.slice(32), 16) + 1) & 0xffff).toString(16).padStart(4, '0');
/** Do two save keys come from one form of a new bill? */
export const sameForm = (a: string | null | undefined, b: string | null | undefined): boolean => Boolean(a && b) && a!.slice(0, 32) === b!.slice(0, 32);
/** Revisions are non-negative PostgreSQL integers. Never let a missing edit number turn into an unconditional write. */
export function draftRevision(value: FormDataEntryValue | null): number | null {
  return typeof value === 'string' && /^\d{1,10}$/.test(value) && Number(value) <= 2147483647 ? Number(value) : null;
}
/** Who bills a job (can_bill in the database, 0109): the office of its company, or the pro on it: a company's job only while they are on its team. */
export const mayBill = (me: { id: string; companies: { id: string; role: string }[] }, b: { pro_id?: string | null; company_id?: string | null }): boolean =>
  b.company_id ? me.companies.some((c) => c.id === b.company_id && (c.role !== 'technician' || b.pro_id === me.id)) : b.pro_id === me.id;
export const INV_KINDS: InvKind[] = ['labor', 'material', 'fee', 'discount'];
export const KIND_LABEL: Record<InvKind, string> = { labor: 'Labor', material: 'Material', fee: 'Fee', discount: 'Discount / credit' };
/** When the invoice is due: on receipt, or so many days after it is sent ("net 7/15/30"). */
export const DUE_DAYS = [0, 7, 15, 30] as const;
export const MAX_LINES = 40;

/** At most two decimals (a quantity or a price in dollars and cents). */
export const twoDecimals = (n: number) => Number.isFinite(n) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** A number's digits and how many of them are decimals, exactly as written ("1.125" → ["1125", 3]); null when it is
 *  written with an exponent (far smaller or bigger than any amount here). */
function digits(n: number): [string, number] | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(Math.abs(n)));
  return m ? [m[1] + (m[2] ?? ''), (m[2] ?? '').length] : null;
}

/** One line in cents, with its sign (a discount takes away): quantity times price, rounded to the cent with halves up
 *  as the database rounds it. The product is worked out digit by digit, so a line saved before quantities were limited
 *  to cents shows what the database counted (1.125 × $200 is $225.00, not 1.13 × $200) (Codex Part 6 review 13). */
export function lineCents(l: Pick<InvLine, 'kind' | 'qty' | 'price'>): number {
  const q = digits(Number(l.qty) || 0), p = digits(Number(l.price) || 0);
  let c: number;
  if (q && p) {
    const a = q[0], b = p[0], r = new Array<number>(a.length + b.length).fill(0);
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
      const v = r[i + j + 1] + (a.charCodeAt(i) - 48) * (b.charCodeAt(j) - 48);
      r[i + j + 1] = v % 10; r[i + j] += Math.floor(v / 10);
    }
    const s = r.join(''); const cut = q[1] + p[1] - 2; // the decimals after the cents
    c = cut <= 0 ? Number(s) * 10 ** -cut : Number(s.slice(0, s.length - cut) || '0') + (Number(s[s.length - cut]) >= 5 ? 1 : 0);
  } else {
    c = Math.round((Math.round((Number(l.qty) || 0) * 100) * Math.round(Math.abs(Number(l.price) || 0) * 100)) / 100);
  }
  return l.kind === 'discount' ? -c : c;
}

/** Subtotal, tax on materials and total, in cents. */
export function invoiceSums(lines: Pick<InvLine, 'kind' | 'qty' | 'price'>[], rate: number) {
  let sub = 0, mat = 0;
  for (const l of lines) { const c = lineCents(l); sub += c; if (l.kind === 'material') mat += c; }
  const r = Math.round((Number(rate) || 0) * 1000); // the rate has up to 3 decimals (9.375%)
  const tax = mat > 0 ? Math.round((mat * r) / 100000) : 0;
  return { sub, mat, tax, total: sub + tax };
}

/** The lines of an accepted quote as invoice lines: labor stays labor, materials stay materials, a trip fee, an urgent
 *  surcharge and other charges are fees, a discount stays a discount. One of each, at the quote's price. */
export function quoteLines(lines: { kind?: string; label?: string; amount?: number | string }[]): InvLine[] {
  return lines.filter((l) => String(l.label ?? '').trim()).slice(0, MAX_LINES).map((l) => ({
    kind: l.kind === 'labor' ? 'labor' : l.kind === 'material' ? 'material' : l.kind === 'discount' ? 'discount' : 'fee',
    description: String(l.label).trim().slice(0, 120), qty: 1, price: Math.abs(Number(l.amount) || 0),
  }));
}

/** The day an invoice is due (YYYY-MM-DD, Pacific), or null for "on receipt" / not sent yet. */
export function dueDay(issuedAt: string | null | undefined, days: number | null | undefined): string | null {
  if (!issuedAt || !days) return null;
  const d = new Date(issuedAt);
  if (Number.isNaN(d.getTime())) return null;
  const { y, m, d: dd } = pacificParts(d);
  const due = new Date(Date.UTC(y, m - 1, dd + days));
  return due.toISOString().slice(0, 10);
}

/** When the client is reminded about an unpaid invoice, the same day it counts as overdue on the pro's pages: its due
 *  date, or, for an invoice due when it arrives, a week after it was sent (invoice_reminders in the database, 0076). */
export function remindDay(issuedAt: string | null | undefined, days: number | null | undefined): string | null {
  return dueDay(issuedAt, days && days > 0 ? days : 7);
}
type InvState = { status: string; issued_at?: string | null; due_days?: number | null; client_paid_at?: string | null; total?: number | string | null };
/** A bill of $0 (a repair under warranty) asks for nothing: no debt and no reminder. The database marks it paid when it is
 *  sent (0103); the ones sent before that still say "sent". */
export const nothingToPay = (inv: Pick<InvState, 'status' | 'total'>): boolean =>
  (inv.status === 'sent' || inv.status === 'paid') && inv.total != null && Number(inv.total) === 0;
/** A reported payment waits for the pro. Until then, do not ask the client for the money again. */
export const paymentRequested = (inv: InvState): boolean => inv.status === 'sent' && !inv.client_paid_at && !nothingToPay(inv);
/** Whole days an unpaid sent invoice is past its due day (0: not overdue). `today` is a Pacific YYYY-MM-DD. */
export function overdueDays(inv: InvState, today: string): number {
  if (!paymentRequested(inv)) return 0;
  const due = remindDay(inv.issued_at, inv.due_days);
  if (!due || today <= due) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 864e5);
}
/** Those days in words a person can count: "Overdue by 2 days" from the due day; a bill due when it arrives has no due day,
 *  so its days are the ones since it was sent: "Unpaid for 9 days" (it counts as late after a week). `oldest`: the oldest of several. */
export function lateWords(inv: Pick<InvState, 'due_days'>, late: number, lang: Lang, oldest = false): string {
  return inv.due_days && inv.due_days > 0 ? nForm(late, lang, oldest ? FORMS.lateOld : FORMS.late) : nForm(late + 7, lang, oldest ? FORMS.unpaidOld : FORMS.unpaidFor);
}
/** One honest status in words for an invoice, from the point of view of the person who sent it or got it. */
export function invoiceStatus(inv: InvState, today: string): { text: string; days?: number; tone: 'ok' | 'p' | 'e' | 'n' } {
  if (inv.status === 'draft') return { text: 'Draft', tone: 'n' };
  if (nothingToPay(inv)) return { text: 'Nothing to pay', tone: 'ok' };
  if (inv.status === 'paid') return { text: 'Paid', tone: 'ok' };
  if (inv.status === 'void') return { text: 'Void', tone: 'e' };
  if (inv.client_paid_at) return { text: 'The client says it is paid', tone: 'p' };
  const late = overdueDays(inv, today);
  return late > 0 ? { text: 'Overdue', days: late, tone: 'e' } : { text: 'Awaiting payment', tone: 'p' };
}
/** The same status as words in the reader's language ("Overdue by 3 days" with the right word form). */
export function invoiceWords(inv: InvState, today: string, lang: Lang, tr: T): string {
  const st = invoiceStatus(inv, today);
  return st.days ? lateWords(inv, st.days, lang) : tr(st.text);
}

/** The status of a bill as its client reads it: after "I've paid" the bill waits for the pro to mark it paid; a bill cancelled
 *  after that keeps the client's word, or the payment would be gone from the client's own list. */
export function clientBill(inv: InvState, today: string, lang: Lang, tr: T): { text: string; tone: 'ok' | 'p' | 'e' | 'n' } {
  if (inv.status === 'sent' && inv.client_paid_at && !nothingToPay(inv)) return { text: tr('You said you paid'), tone: 'p' };
  if (inv.status === 'void') return { text: tr(inv.client_paid_at ? 'Cancelled after you said you paid' : 'Cancelled: nothing to pay'), tone: 'e' };
  return { text: invoiceWords(inv, today, lang, tr), tone: invoiceStatus(inv, today).tone };
}

/** Why a bill is refused without a CSLB license. The rule counts every bill of the job that is not void, with its tax (`cents`):
 *  the words name that sum, as the lines alone may stay under $1,000 while the tax takes the bill over it. A smaller sum is
 *  refused for the job itself (its permit, its agreed price). */
export function licenseWords(cents: number, tax: boolean): string {
  return cents < 100000 ? 'This job needs a CSLB contractor license (a permit, or $1,000 or more in total), so it cannot be billed without one.'
    : tax ? 'This brings the job to {sum} in bills, sales tax included. Without a CSLB license for it, a job must stay under $1,000 in total: lower a price or add a discount.'
    : 'This brings the job to {sum} in bills. Without a CSLB license for it, a job must stay under $1,000 in total: lower a price or add a discount.';
}

/** How the client says they paid (I've paid), as the database stores it. */
export const PAID_HOW: [string, string][] = [['zelle', 'Zelle'], ['venmo', 'Venmo'], ['cash', 'Cash'], ['check', 'Paper check'], ['card', 'Card'], ['transfer', 'Bank transfer'], ['other', 'Other']];

type RemState = InvState & { reminders?: number | null; reminded_at?: string | null; auto_remind?: boolean | null };
/** The reminders of an unpaid invoice as its sender sees them, by the database's rules (invoice_reminders and
 *  remind_invoice, 0083 and 0103): what went out, what goes out next on its own, and whether "Remind now" can go now (one a
 *  day, five in all). `more`: an automatic one can still follow, so its switch has something to switch. `words` turns a moment
 *  into a day in the reader's language, `clock` into a time and day ("9:15 PM tomorrow"). Null when nothing is waited for. */
export function reminderPlan(inv: RemState, tr: T, words: (iso: string) => string, clock: (iso: string) => string, now: number = Date.now()):
  { text: string; can: boolean; why: string | null; more: boolean } | null {
  if (!paymentRequested(inv) || !inv.issued_at) return null;
  const n = Number(inv.reminders ?? 0); const auto = inv.auto_remind !== false;
  const last = inv.reminded_at ?? null; const lastMs = last ? new Date(last).getTime() : null;
  // the next automatic one: at the due moment (a week after it was sent, for an invoice due on receipt) and a week after
  // it, each unless a reminder went out in the 24 hours before it or since; never within a day of the last one, five in all
  const d1 = new Date(inv.issued_at).getTime() + (inv.due_days && inv.due_days > 0 ? inv.due_days : 7) * 864e5; const d2 = d1 + 7 * 864e5;
  const covered = (slot: number) => lastMs != null && lastMs >= slot - 864e5;
  const slot = n >= 5 ? null : now < d2 && !covered(d1) ? d1 : !covered(d2) ? d2 : null;
  const nextMs = slot == null ? null : Math.max(slot, lastMs != null ? lastMs + 864e5 : 0);
  const next = nextMs == null ? '' : nextMs <= now ? tr('The next automatic one goes out soon.') : tr('The next automatic one goes out on {d}.', { d: words(new Date(nextMs).toISOString()) });
  const sent = n > 0 ? (last ? tr('{n} sent, the last on {d}.', { n, d: words(last) }) : tr('{n} sent.', { n })) : tr('None sent yet.');
  const text = nextMs == null ? (n >= 5 ? sent : `${sent} ${tr('No more automatic ones: two at most.')}`)
    : auto ? `${sent} ${next}` : `${tr('Automatic reminders are off.')} ${sent}`;
  const after = new Date(last ?? inv.issued_at).getTime() + 864e5;
  const can = n < 5 && after <= now;
  const why = can ? null : n >= 5 ? tr('Five reminders went out. Write to the client in the job’s chat instead.')
    : last ? tr('One reminder a day: the next one can go out after {d}.', { d: clock(new Date(after).toISOString()) })
    : tr('The bill has just been sent: you can remind the client after {d}.', { d: clock(new Date(after).toISOString()) });
  return { text, can, why, more: nextMs != null };
}
