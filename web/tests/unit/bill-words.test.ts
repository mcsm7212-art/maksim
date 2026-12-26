// What a bill says, typed and on the site: which words count as the same, and what becomes of the ones kept in this browser when the bill
// is on the site already (app/invoice/new/kept). Run: npx tsx --conditions=react-server tests/unit/bill-words.test.ts
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
class Store { [k: string]: unknown; getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? String(this[k]) : null; } setItem(k: string, v: string) { this[k] = v; } removeItem(k: string) { delete this[k]; } }
const local = new Store(), A = 'aaaaaaaa-0000-4000-8000-000000000001';
Object.assign(globalThis, { document: { cookie: '' }, localStorage: local, sessionStorage: new Store(), window: { dispatchEvent: () => true } });
void (async () => {
  const { sameBill } = await import('../../lib/invoices'), k = await import('../../app/invoice/new/kept'), d = await import('../../lib/drafts');
  local.setItem('nf_owner', A); d.pageFor(A);
  type Kept = import('../../app/invoice/new/kept').Kept; type Made = import('../../app/invoice/new/kept').Made;
  const typed: Kept = { uid: A, rows: [{ kind: 'labor', description: ' New faucet ', qty: '1.50', price: '$1,240' }, { kind: 'discount', description: 'Trip fee credit', qty: '1', price: '60' }, { kind: 'labor', description: '', qty: '1', price: '' }], rate: '9,375', note: 'One\nTwo', pay: '', due: '7', seen: null };
  const site = { items: [{ qty: 1.5, kind: 'labor' as const, price: 1240, description: 'New faucet' }, { qty: 1, kind: 'discount' as const, price: -60, description: 'Trip fee credit' }], tax_rate: '9.375', due_days: 7, notes: 'One\r\nTwo ', payment_instructions: null };
  const w = k.typedWords(typed);
  is('typed and saved: the same words', [sameBill(w, site), sameBill(site, w)], [true, true]);
  is('another price, line, order, tax, day, note, way to pay', [
    { ...site, items: [{ ...site.items[0], price: 1200 }, site.items[1]] }, { ...site, items: site.items.slice(0, 1) }, { ...site, items: [...site.items].reverse() },
    { ...site, tax_rate: 9 }, { ...site, due_days: null }, { ...site, notes: 'One' }, { ...site, payment_instructions: 'Zelle' }].map((x) => sameBill(w, x)), Array(7).fill(false));
  const other = { ...site, items: [{ ...site.items[0], price: 1200 }, site.items[1]] };
  const bill = (x: Partial<Made> = {}): Made => ({ key: 'K', id: 'bill', status: 'draft', rev: 0, words: other, ...x });
  /** What stands in this browser, whose bill asks, and what is left of it: [the place it waits in, what the browser still holds]. */
  const ask = (at: string, kept: Partial<Kept>, b: Made) => { for (const x of Object.keys(local)) if (x.startsWith('nf_draft')) local.removeItem(x); local.setItem(k.placeOf(at), JSON.stringify({ ...typed, ...kept })); return [k.waiting(A, 'job', b)?.at ?? null, Object.keys(local).filter((x) => x.startsWith('nf_draft')).length]; };
  is('typed for a new bill, its first save arrived, the pro went on typing', ask('job', { key: 'K' }, bill()), ['nf_draft_bill_job', 1]);
  is('the same for another bill of the job', ask('job_more', { key: 'K' }, bill()), ['nf_draft_bill_job_more', 1]);
  is('the same words as on the site are over', ask('job', { key: 'K' }, bill({ words: site })), [null, 0]);
  is('the draft was changed by somebody else since', ask('job', { key: 'K' }, bill({ rev: 1 })), [null, 0]);
  is('or by a press from here that got no answer', ask('job', { key: 'K', was: [other] }, bill({ rev: 1 })), ['nf_draft_bill_job', 1]);
  is('sent, paid and voided bills keep them waiting too', ['sent', 'paid', 'void'].map((status) => ask('job', { key: 'K' }, bill({ status, rev: 2 }))[0]), Array(3).fill('nf_draft_bill_job'));
  is('a new bill that is not on the site is no business of this one', ask('job', { key: 'L' }, bill()), [null, 1]);
  is('typed into the form of the draft itself', [ask('bill', { rev: 3 }, bill({ rev: 3 })), ask('bill', { rev: 2 }, bill({ rev: 3 })), ask('bill', { rev: 2, was: [other] }, bill({ rev: 3 })), ask('bill', { rev: 3 }, bill({ rev: 4, status: 'sent' }))], [['nf_draft_bill_bill', 1], [null, 0], ['nf_draft_bill_bill', 1], ['nf_draft_bill_bill', 1]]);
  is('the words of another account are not read', ask('job', { key: 'K', uid: 'somebody' }, bill()), [null, 1]);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the words of a bill passed`); process.exit(bad ? 1 : 0);
})();
export {};
