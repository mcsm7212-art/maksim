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
  /** What stands in this browser, whose bill asks, and what came of it: [the place it waits in, was the draft changed since, the places
   *  the browser still holds]. */
  const clear = () => { for (const x of Object.keys(local)) if (x.startsWith('nf_draft')) local.removeItem(x); };
  const held = () => Object.keys(local).filter((x) => x.startsWith('nf_draft')).map((x) => x.slice('nf_draft_bill_'.length)).sort().join();
  const put = (at: string, kept: Partial<Kept>) => local.setItem(k.placeOf(at), JSON.stringify({ ...typed, ...kept }));
  const ask = (at: string, kept: Partial<Kept>, b: Made) => { clear(); put(at, kept); const x = k.waiting(A, 'job', b); return [x?.at.slice('nf_draft_bill_'.length) ?? null, x?.old ?? null, held()]; };
  is('typed for a new bill, its first save arrived, the pro went on typing: it waits with that bill', ask('job', { key: 'K' }, bill()), ['bill', false, 'bill']);
  is('the same for another bill of the job', ask('job_more', { key: 'K' }, bill()), ['bill', false, 'bill']);
  is('the same words as on the site are over', ask('job', { key: 'K' }, bill({ words: site })), [null, null, '']);
  is('the draft was changed by somebody else since: the words stay, and are not the ones for the form', ask('job', { key: 'K' }, bill({ rev: 1 })), ['bill', true, 'bill']);
  is('or by a press from here that got no answer', ask('job', { key: 'K', was: [other] }, bill({ rev: 1 })), ['bill', false, 'bill']);
  is('sent, paid and voided bills keep them waiting too', ['sent', 'paid', 'void'].map((status) => ask('job', { key: 'K' }, bill({ status, rev: 2 }))), Array(3).fill(['bill', false, 'bill']));
  is('a new bill that is not on the site is no business of this one', ask('job', { key: 'L' }, bill()), [null, null, 'job']);
  is('typed into the form of the draft itself', [ask('bill', { rev: 3 }, bill({ rev: 3 })), ask('bill', { rev: 2 }, bill({ rev: 3 })), ask('bill', { rev: 2, was: [other] }, bill({ rev: 3 })), ask('bill', { rev: 3 }, bill({ rev: 4, status: 'sent' }))],
    [['bill', false, 'bill'], ['bill', true, 'bill'], ['bill', false, 'bill'], ['bill', false, 'bill']]);
  is('the words of another account are not read', ask('job', { key: 'K', uid: 'somebody' }, bill()), [null, null, 'job']);
  // the form of the draft has words of its own already: neither takes the place of the other
  clear(); put('bill', { rev: 0, note: 'in the form of the draft' }); put('job_more', { key: 'K' });
  is('words typed in the form of the draft are not written over', [(({ kept }) => [kept.note, kept.older?.note, kept.older?.key])(k.waiting(A, 'job', bill())!), held()], [['in the form of the draft', typed.note, 'K'], 'bill']);
  clear(); put('bill', { key: 'K', note: 'typed until the draft was looked at' }); put('job_more', { key: 'K' });
  is('the same form, typed on: the newest words stand for all of them', [(({ kept }) => [kept.note, kept.older])(k.waiting(A, 'job', bill())!), held()], [[typed.note, undefined], 'bill']);
  // typed on after a change that nobody has decided about: when these words are on the site, the ones of before are asked about again
  clear(); put('bill', { rev: 5, older: { ...typed, note: 'before', rev: 3 } });
  is('saved words are over, the older ones are not', [(({ kept, old } = k.waiting(A, 'job', bill({ rev: 6, words: site }))!) => [kept.note, old])(), held()], [['before', true], 'bill']);
  // the browser takes nothing more: the page still opens
  { const put0 = local.setItem; clear(); put('bill', { rev: 5, older: { ...typed, note: 'before', rev: 3 } }); local.setItem = () => { throw new Error('full'); };
    is('a full storage does not hold the page', k.waiting(A, 'job', bill({ rev: 6, words: site }))?.kept.note, 'before'); local.setItem = put0; }
  /** What a new bill of the job starts with. */
  const fresh = (places: Record<string, Partial<Kept>>, made: Made[], another = true) => { clear(); for (const [at, x] of Object.entries(places)) put(at, x); const x = k.forNew(A, 'job', made, another); return [x?.at.slice('nf_draft_bill_'.length) ?? null, held()]; };
  is('“Add another invoice” after the lost answer to one: the words go with that draft, the new one starts with nothing', fresh({ job_more: { key: 'K' } }, [bill()]), [null, 'bill']);
  is('words for a bill that is not on the site', fresh({ job_more: { key: 'L' } }, [bill()]), ['job_more', 'job_more']);
  is('typed for the first bill of the job, and a teammate made one meanwhile', fresh({ job: { key: 'L' } }, [bill()]), ['job', 'job']);
  is('typed for a bill that is void now', fresh({ bill: { rev: 2 } }, [bill({ status: 'void', rev: 4 })], false), ['bill', 'bill']);
  clear(); put('bill', { key: 'K', rev: 2, older: { ...typed, note: 'before', rev: 1 } });
  is('without its save key and its edit number, and what was typed before it stays there', (({ kept, rest }) => [kept.key, kept.rev, kept.older, kept.note, rest?.note])(k.forNew(A, 'job', [bill({ status: 'void', rev: 4 })], false)!), [undefined, undefined, undefined, typed.note, 'before']);
  is('typed for a bill that went out: not into a new one while that one stands', fresh({ bill: { rev: 2 } }, [bill({ status: 'sent', rev: 4 })]), [null, 'bill']);
  is('nothing typed', fresh({}, [bill()]), [null, '']);
  // what a tab takes away after its save
  const mine = JSON.stringify({ ...typed, key: 'K' }), at = k.placeOf('job');
  local.setItem(at, mine); k.wordsOver(at, mine, null); is('the words of this form', held(), '');
  local.setItem(at, JSON.stringify({ ...typed, note: 'typed in another tab' })); k.wordsOver(at, mine, null); k.wordsOver(at, null, null); is('typed in another tab since: they stay', held(), 'job');
  local.setItem(at, mine); k.wordsOver(at, mine, { ...typed, note: 'before' }); is('those of before are not decided about by a save', k.readKept(at, A)?.note, 'before');
  is('only what the site says in another way', [k.apart(w, site), k.apart(w, other), k.apart(w, { ...site, notes: 'One', due_days: 0 })], [[], ['items'], ['due_days', 'notes']]);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the words of a bill passed`); process.exit(bad ? 1 : 0);
})();
export {};
