// Direct checks of the form's line values, revision, due day and payment state. No database or network.
import assert from 'node:assert/strict';
import { draftRevision, dueDay, invoiceStatus, invoiceSums, overdueDays, paymentRequested, quoteLines, reminderPlan } from '../../lib/invoices';
import { invoiceRows, typedWords } from '../../app/invoice/new/kept';

const quote = quoteLines([{ kind: 'labor', label: 'Visit', amount: 125 }, { kind: 'material', label: 'Valve', amount: 39.95 }, { kind: 'discount', label: 'Credit', amount: -25 }]);
const reopen = invoiceRows(quote.map((x) => x.kind === 'discount' ? { ...x, price: -25 } : x), true);
assert.equal(reopen[2].price, '25.00');
const words = typedWords({ rows: reopen, rate: '9,375', note: '', pay: 'Cash', due: '7' });
assert.deepEqual(words.items, quote);
assert.deepEqual(invoiceSums(words.items, Number(words.tax_rate)), { sub: 13995, mat: 3995, tax: 375, total: 14370 });
assert.deepEqual(invoiceRows([{ kind: 'labor', description: 'Per hour', qty: 0, price: 75 }], false)[0], { kind: 'labor', description: 'Per hour', qty: '', price: '75.00' });

assert.deepEqual([null, '', ' ', '-1', '1.5', 'x', '2147483648'].map(draftRevision), Array(7).fill(null));
assert.deepEqual(['0', '10', '1000000000'].map(draftRevision), [0, 10, 1000000000]);
assert.equal(dueDay('2026-03-08T07:59:00Z', 7), '2026-03-14');
assert.equal(dueDay('2026-11-01T07:00:00Z', 7), '2026-11-08');
assert.equal(dueDay('2026-12-31T22:00:00Z', 7), '2027-01-07');
assert.equal(dueDay('2026-12-31T22:00:00Z', 0), null);

const due = { status: 'sent', total: 143.70, issued_at: '2026-11-01T07:00:00Z', due_days: 7 };
const told = { ...due, client_paid_at: '2026-11-08T12:00:00Z' };
const day = '2026-11-10';
assert.deepEqual([due, told, { ...due, total: 0 }, ...['draft', 'void', 'paid'].map((status) => ({ ...due, status }))].map(paymentRequested), [true, false, false, false, false, false]);
assert.equal(invoiceStatus(told, day).text, 'The client says it is paid');
assert.equal(overdueDays(due, day), 2);
assert.equal(overdueDays(told, day), 0);
assert.equal(reminderPlan(told, (s) => s, (s) => s, (s) => s), null);
console.log('15 invoice checks passed');
