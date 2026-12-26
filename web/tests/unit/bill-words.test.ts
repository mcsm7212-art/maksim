// What a bill says, typed and on the site: which words count as the same, and what becomes of the ones kept in this browser when the bill
// is on the site already (app/invoice/new/kept). Run: npx tsx --conditions=react-server tests/unit/bill-words.test.ts
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
class Store { [k: string]: unknown; getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? String(this[k]) : null; } setItem(k: string, v: string) { this[k] = v; } removeItem(k: string) { delete this[k]; } }
const local = new Store(), tab = new Store(), A = 'aaaaaaaa-0000-4000-8000-000000000001';
Object.assign(globalThis, { document: { cookie: '' }, localStorage: local, sessionStorage: tab, window: { dispatchEvent: () => true } });
void (async () => {
  const { sameBill } = await import('../../lib/invoices'), k = await import('../../app/invoice/new/kept'), d = await import('../../lib/drafts');
  local.setItem('nf_owner', A); d.pageFor(A); tab.setItem('nf_tab', 'this');
  type Kept = import('../../app/invoice/new/kept').Kept; type Made = import('../../app/invoice/new/kept').Made;
  const typed: Kept = { uid: A, rows: [{ kind: 'labor', description: ' New faucet ', qty: '1.50', price: '$1,240' }, { kind: 'discount', description: 'Trip fee credit', qty: '1', price: '60' }, { kind: 'labor', description: '', qty: '1', price: '' }], rate: '9,375', note: 'One\nTwo', pay: '', due: '7', seen: null, tab: 'other', time: 1 };
  const site = { items: [{ qty: 1.5, kind: 'labor' as const, price: 1240, description: 'New faucet' }, { qty: 1, kind: 'discount' as const, price: -60, description: 'Trip fee credit' }], tax_rate: '9.375', due_days: 7, notes: 'One\r\nTwo ', payment_instructions: null };
  const w = k.typedWords(typed);
  is('typed and saved: the same words', [sameBill(w, site), sameBill(site, w)], [true, true]);
  is('another price, line, order, tax, day, note, way to pay', [
    { ...site, items: [{ ...site.items[0], price: 1200 }, site.items[1]] }, { ...site, items: site.items.slice(0, 1) }, { ...site, items: [...site.items].reverse() },
    { ...site, tax_rate: 9 }, { ...site, due_days: null }, { ...site, notes: 'One' }, { ...site, payment_instructions: 'Zelle' }].map((x) => sameBill(w, x)), Array(7).fill(false));
  const other = { ...site, items: [{ ...site.items[0], price: 1200 }, site.items[1]] };
  const bill = (x: Partial<Made> = {}): Made => ({ key: 'K', id: 'bill', status: 'draft', rev: 0, words: other, ...x });
  /** What stands in this browser for the job: forms `a`, `b`… each in a place of its own. */
  const clear = () => { for (const x of Object.keys(local)) if (x.startsWith('nf_draft')) local.removeItem(x); };
  const left = () => Object.keys(local).filter((x) => x.startsWith('nf_draft')).map((x) => x.split('_').at(-1)).sort().join();
  const put = (form: string, kept: Partial<Kept>, job = 'job') => local.setItem(k.placeOf(job, form), JSON.stringify({ ...typed, ...kept }));
  type Held = ReturnType<typeof k.waiting>;
  const say = (all: Held) => all.map((x) => `${x.place.split('_').at(-1)}${x.old ? ' beside' : ''}`).join(', ');
  const ask = (forms: Record<string, Partial<Kept>>, b: Made) => { clear(); for (const [f, x] of Object.entries(forms)) put(f, x); return [say(k.waiting(A, 'job', b)), left()]; };
  is('its first save arrived and the answer was lost, the pro went on typing: it goes into that draft', ask({ a: { key: 'K', was: [other] } }, bill()), ['a', 'a']);
  is('the same words as on the site are over', ask({ a: { key: 'K' } }, bill({ words: site })), ['', '']);
  is('another tab with the same form has made the bill: the words of this one stand beside it', ask({ a: { key: 'K' } }, bill()), ['a beside', 'a']);
  is('the draft was changed by somebody else since', ask({ a: { key: 'K' } }, bill({ rev: 1 })), ['a beside', 'a']);
  is('or by a press from here that got no answer', ask({ a: { key: 'K', was: [site, other] } }, bill({ rev: 1 })), ['a', 'a']);
  is('sent, paid and voided bills keep them waiting too', ['sent', 'paid', 'void'].map((status) => ask({ a: { key: 'K' } }, bill({ status, rev: 2 }))), Array(3).fill(['a', 'a']));
  is('a new bill that is not on the site is no business of this one', ask({ a: { key: 'L' } }, bill()), ['', 'a']);
  is('nor one of another job', (() => { clear(); put('a', { key: 'K' }, 'job2'); return [say(k.waiting(A, 'job', bill())), left()]; })(), ['', 'a']);
  is('typed into the form of the draft itself', [ask({ a: { bill: 'bill', rev: 3 } }, bill({ rev: 3 })), ask({ a: { bill: 'bill', rev: 2 } }, bill({ rev: 3 })), ask({ a: { bill: 'bill', rev: 2, was: [other] } }, bill({ rev: 3 })), ask({ a: { bill: 'bill', rev: 3 } }, bill({ rev: 4, status: 'sent' })), ask({ a: { bill: 'bill2', rev: 3, key: 'K' } }, bill({ rev: 3 }))],
    [['a', 'a'], ['a beside', 'a'], ['a', 'a'], ['a', 'a'], ['', 'a']]);
  is('the words of another account are not read, nor broken ones', ask({ a: { key: 'K', uid: 'somebody' }, b: { key: 'K', rows: [] }, c: { key: 'K', was: [{} as never] }, d: { key: 'K', note: 5 as never } }, bill()), ['', 'a,b,c,d']);
  clear(); local.setItem(k.placeOf('job', 'x'), '{"uid":'); is('nor a torn one', [say(k.waiting(A, 'job', bill())), left()], ['', 'x']);
  // two tabs: neither takes the place of the other, and what goes on from the site stands first
  is('words of two tabs for one draft', ask({ a: { bill: 'bill', rev: 2, time: 9 }, b: { bill: 'bill', rev: 3, time: 5 }, c: { bill: 'bill', rev: 3, time: 7 } }, bill({ rev: 3 })), ['c, b, a beside', 'a,b,c']);
  is('what was typed in this very tab stands first', ask({ a: { bill: 'bill', rev: 3, time: 5, tab: 'this' }, b: { bill: 'bill', rev: 3, time: 9 } }, bill({ rev: 3 })), ['a, b', 'a,b']);
  tab.removeItem('nf_tab'); { const s = globalThis.sessionStorage; Object.assign(globalThis, { sessionStorage: null }); is('a browser that names no tabs: the newest first', ask({ a: { bill: 'bill', rev: 3, tab: '' }, b: { bill: 'bill', rev: 3, tab: '', time: 9 } }, bill({ rev: 3 })), ['b, a', 'a,b']); Object.assign(globalThis, { sessionStorage: s }); } tab.setItem('nf_tab', 'this');
  is('saved in one tab, waiting in the other', ask({ a: { bill: 'bill', rev: 3 }, b: { bill: 'bill', rev: 3, note: 'typed in the other tab' } }, bill({ rev: 4, words: site })), ['b beside', 'b']);
  /** What the form of a new bill of the job finds. */
  const fresh = (forms: Record<string, Partial<Kept>>, made: Made[], id?: string) => { clear(); for (const [f, x] of Object.entries(forms)) put(f, x); return [say(k.forForm(A, 'job', made, id)), left()]; };
  is('“Add another invoice” after the lost answer to one: it starts with nothing of it', fresh({ a: { key: 'K' } }, [bill()]), ['', 'a']);
  is('words for a bill that is not on the site, also when a teammate made one meanwhile', [fresh({ a: { key: 'L' } }, [bill()]), fresh({ a: { key: 'L' } }, [])], [['a', 'a'], ['a', 'a']]);
  is('typed for a bill that is void now: after those', fresh({ a: { bill: 'bill', rev: 2, time: 9 }, b: { key: 'L' } }, [bill({ status: 'void', rev: 4 })]), ['b, a', 'a,b']);
  clear(); put('a', { key: 'K', bill: 'bill', rev: 2, was: [other] }); is('without the save key, the edit number and the presses they had', (([x]) => [x.key, x.bill, x.rev, x.was, x.note, x.old])(k.forForm(A, 'job', [bill({ status: 'void', rev: 4, words: { ...other, notes: 'x' } })])), [undefined, undefined, undefined, undefined, typed.note, false]);
  is('typed for a bill that went out: not into a new one while that one stands', fresh({ a: { bill: 'bill', rev: 2 } }, [bill({ status: 'sent', rev: 4 })]), ['', 'a']);
  is('the form of a draft', [fresh({ a: { bill: 'bill', rev: 0 }, b: { key: 'L' } }, [bill()], 'bill'), fresh({ a: { bill: 'bill', rev: 0 } }, [], 'bill')], [['a', 'a,b'], ['', 'a']]);
  is('nothing typed', fresh({}, [bill()]), ['', '']);
  // into a form, and away
  const own = k.placeOf('job', 'mine'), as = { ...typed, key: 'K2' };
  clear(); put('a', { key: 'K' }); const p = k.move(k.forForm(A, 'job', [])[0], own, as);
  is('taken into a form: they stand in its place, once', [left(), p.place === own, p.raw === local.getItem(own), JSON.parse(p.raw!).tab], ['mine', true, true, 'this']);
  is('a save takes away what its form wrote', [k.forget(p), left()], [true, '']);
  clear(); put('a', { key: 'K' }); const read = k.forForm(A, 'job', [])[0]; put('a', { key: 'K', note: 'typed on in another tab' });
  is('typed on in another tab since it was read: it stays', [k.forget(read), left()], [false, 'a']);
  is('taken from there all the same: both stay', [k.move(read, own, as).place === own, left()], [true, 'a,mine']);
  { const put0 = local.setItem; clear(); put('a', { key: 'K' }); const [x] = k.forForm(A, 'job', []); local.setItem = () => { throw new Error('full'); };
    is('a browser that takes nothing more: they stay where they are, and the form goes on there', [k.move(x, own, as), left()], [{ place: x.place, raw: x.raw }, 'a']);
    is('and nothing written is said to be written', k.write(own, as), null); local.setItem = put0; }
  is('nothing was written: nothing is taken away', k.forget({ place: k.placeOf('job', 'a'), raw: null }), false);
  is('only what the site says in another way', [k.apart(w, site), k.apart(w, other), k.apart(w, { ...site, notes: 'One', due_days: 0 })], [[], ['items'], ['due_days', 'notes']]);
  // the page of an account that is not here any more reads and changes nothing
  clear(); put('a', { key: 'K' }); local.setItem('nf_owner', 'somebody'); is('another account is here', [say(k.forForm(A, 'job', [])), k.write(own, as), left()], ['', null, 'a']); local.setItem('nf_owner', A);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the words of a bill passed`); process.exit(bad ? 1 : 0);
})();
export {};
