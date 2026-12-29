// What a bill says, typed and on the site: which words count as the same, and what becomes of the ones kept in this browser when the bill
// is on the site already (app/invoice/new/kept). Run: npx tsx --conditions=react-server tests/unit/bill-words.test.ts
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
class Store { [k: string]: unknown; getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? String(this[k]) : null; } setItem(k: string, v: string) { this[k] = v; } removeItem(k: string) { delete this[k]; } }
const local = new Store(), tab = new Store(), A = 'aaaaaaaa-0000-4000-8000-000000000001';
Object.assign(globalThis, { document: { cookie: '' }, localStorage: local, sessionStorage: tab, window: { dispatchEvent: () => true } });
void (async () => {
  const { sameBill, nextKey, sameForm } = await import('../../lib/invoices'), k = await import('../../app/invoice/new/kept'), d = await import('../../lib/drafts');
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
  const left = () => Object.keys(local).filter((x) => x.startsWith('nf_draft') && x !== 'nf_draft_bill_over').map((x) => x.split('_').at(-1)).sort().join();
  const put = (form: string, kept: Partial<Kept>, job = 'job') => local.setItem(k.placeOf(job, form), JSON.stringify({ ...typed, ...kept }));
  type Held = ReturnType<typeof k.waiting>;
  const say = (all: Held) => all.map((x) => `${x.place.split('_').at(-1)}${x.old ? ' beside' : ''}`).join(', ');
  const ask = (forms: Record<string, Partial<Kept>>, b: Made) => { clear(); for (const [f, x] of Object.entries(forms)) put(f, x); return [say(k.waiting(A, 'job', b, [b])), left()]; };
  is('its first save arrived and the answer was lost, the pro went on typing: it goes into that draft', ask({ a: { key: 'K', was: [other] } }, bill()), ['a', 'a']);
  is('the same words as on the site are over', ask({ a: { key: 'K' } }, bill({ words: site })), ['', '']);
  is('another tab with the same form has made the bill: the words of this one stand beside it', ask({ a: { key: 'K' } }, bill()), ['a beside', 'a']);
  is('the draft was changed by somebody else since', ask({ a: { key: 'K' } }, bill({ rev: 1 })), ['a beside', 'a']);
  is('or by a press from here that got no answer', ask({ a: { key: 'K', was: [site, other] } }, bill({ rev: 1 })), ['a', 'a']);
  is('sent, paid and voided bills keep them waiting too', ['sent', 'paid', 'void'].map((status) => ask({ a: { key: 'K' } }, bill({ status, rev: 2 }))), Array(3).fill(['a', 'a']));
  is('a new bill that is not on the site is no business of this one', ask({ a: { key: 'L' } }, bill()), ['', 'a']);
  is('nor one of another job', (() => { clear(); put('a', { key: 'K' }, 'job2'); return [say(k.waiting(A, 'job', bill(), [bill()])), left()]; })(), ['', 'a']);
  is('typed into the form of the draft itself', [ask({ a: { bill: 'bill', rev: 3 } }, bill({ rev: 3 })), ask({ a: { bill: 'bill', rev: 2 } }, bill({ rev: 3 })), ask({ a: { bill: 'bill', rev: 2, was: [other] } }, bill({ rev: 3 })), ask({ a: { bill: 'bill', rev: 3 } }, bill({ rev: 4, status: 'sent' })), ask({ a: { bill: 'bill2', rev: 3, key: 'K' } }, bill({ rev: 3 }))],
    [['a', 'a'], ['a beside', 'a'], ['a', 'a'], ['a', 'a'], ['', 'a']]);
  is('the words of another account are not read, nor broken ones', ask({ a: { key: 'K', uid: 'somebody' }, b: { key: 'K', rows: [] }, c: { key: 'K', was: [{} as never] }, d: { key: 'K', note: 5 as never } }, bill()), ['', 'a,b,c,d']);
  is('a corrupt key or saved reply cannot hide a valid draft', ask({
    a: { key: 42 as never }, b: { key: 'K', was: [{ ...site, items: [null as never] }] },
    c: { bill: 'bill', rev: 0 },
  }, bill()), ['c', 'a,b,c']);
  clear(); local.setItem(k.placeOf('job', 'x'), '{"uid":'); is('nor a torn one', [say(k.waiting(A, 'job', bill(), [bill()])), left()], ['', 'x']);
  // two tabs: neither takes the place of the other, and what goes on from the site stands first
  is('words of two tabs for one draft', ask({ a: { bill: 'bill', rev: 2, time: 9, note: 'one' }, b: { bill: 'bill', rev: 3, time: 5, note: 'two' }, c: { bill: 'bill', rev: 3, time: 7 } }, bill({ rev: 3 })), ['c, b, a beside', 'a,b,c']);
  is('the same words in all three: once, as they go on from the site', ask({ a: { bill: 'bill', rev: 2, time: 9 }, b: { bill: 'bill', rev: 3, time: 5 }, c: { bill: 'bill', rev: 3, time: 7 } }, bill({ rev: 3 })), ['c', 'a,b,c']);
  is('what was typed in this very tab stands first', ask({ a: { bill: 'bill', rev: 3, time: 5, tab: 'this' }, b: { bill: 'bill', rev: 3, time: 9, note: 'two' } }, bill({ rev: 3 })), ['a, b', 'a,b']);
  tab.removeItem('nf_tab'); { const s = globalThis.sessionStorage; Object.assign(globalThis, { sessionStorage: null }); is('a browser that names no tabs: the newest first', ask({ a: { bill: 'bill', rev: 3, tab: '', note: 'one' }, b: { bill: 'bill', rev: 3, tab: '', time: 9 } }, bill({ rev: 3 })), ['b, a', 'a,b']); Object.assign(globalThis, { sessionStorage: s }); } tab.setItem('nf_tab', 'this');
  is('saved in one tab, waiting in the other', ask({ a: { bill: 'bill', rev: 3 }, b: { bill: 'bill', rev: 3, note: 'typed in the other tab' } }, bill({ rev: 4, words: site })), ['b beside', 'b']);
  // Looking at an old page cannot acknowledge edits made on a newer version of the draft.
  const browserEdit = { bill: 'bill', rev: 4 };
  const stale = bill({ words: site, rev: 3 }), latest = bill({ rev: 4 });
  is('the earlier copy says the same, but it predates this edit', ask({ a: browserEdit }, stale), ['', 'a']);
  is('the newer page recovers the edit', say(k.waiting(A, 'job', latest, [latest])), 'a');
  // The user sent "other", lost the answer, then changed their mind and restored "site" before leaving.
  // A previous tab still shows "site" while revision 5 is arriving. The correction is still needed.
  const pending = { ...browserEdit, was: [other] };
  const after = bill({ rev: 5 });
  is('an old page cannot settle a correction after a lost answer', ask({ a: pending }, bill({ rev: 4, words: site })), ['', 'a']);
  is('the correction survives when the answer arrives', say(k.waiting(A, 'job', after, [after])), 'a');
  is('a colleague saved different words after the lost answer: compare', ask({ a: pending }, bill({ rev: 6, words: { ...other, notes: 'colleague' } })), ['a beside', 'a']);
  // Comparing the page to the browser is not a press on “Drop these changes”.
  clear(); put('a', { ...browserEdit, note: 'another open tab', from: 'shared' });
  const prior = k.waiting(A, 'job', latest, [latest])[0];
  put('b', { ...browserEdit, took: [prior.m], from: 'shared' });
  const matched = bill({ rev: 5, words: site });
  is('only the matching version is over: the other tab is still available', [say(k.waiting(A, 'job', matched, [matched])), left()], ['a beside', 'a']);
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
  const own = { place: k.placeOf('job', 'mine'), raw: null as string | null }, as = { ...typed, key: 'K2' };
  clear(); put('a', { key: 'K' }); const p = k.move(k.forForm(A, 'job', [])[0], own, as);
  is('taken into a form: they stand in its place, once', [left(), p.place === own.place, p.raw === local.getItem(own.place), JSON.parse(p.raw!).tab], ['mine', true, true, 'this']);
  is('a save takes away what its form wrote', [k.forget(p), left()], [true, '']);
  clear(); put('a', { key: 'K' }); const read = k.forForm(A, 'job', [])[0]; put('a', { key: 'K', note: 'typed on in another tab' });
  is('typed on in another tab since it was read: it stays', [k.forget(read), left()], [false, 'a']);
  is('taken from there all the same: both stay', [k.move(read, own, as).place === own.place, left()], [true, 'a,mine']);
  { const put0 = local.setItem; clear(); put('a', { key: 'K' }); const [x] = k.forForm(A, 'job', []); local.setItem = () => { throw new Error('full'); };
    is('a browser that takes nothing more: they stay where they are, and the form goes on there', [k.move(x, own, as), left()], [{ place: x.place, raw: x.raw }, 'a']);
    is('and nothing written is said to be written', k.write(own, as), null); local.setItem = put0; }
  is('nothing was written: nothing is taken away', k.forget({ place: k.placeOf('job', 'a'), raw: null }), false);
  is('only what the site says in another way', [k.apart(w, site), k.apart(w, other), k.apart(w, { ...site, notes: 'One', due_days: 0 })], [[], ['items'], ['due_days', 'notes']]);
  // what words are known by
  const mark = (x: Partial<Kept>) => { clear(); put('a', { key: 'K', ...x }); return k.marksAt({ place: 'x', raw: local.getItem(k.placeOf('job', 'a')) }, A)[0]; }, m1 = mark({}), key = '3f2b8c1e-0000-4000-8000-0123456789ff';
  is('the same words are the same at another time, in another tab, after a press without an answer', [mark({ time: 9 }), mark({ tab: 'x' }), mark({ was: [other], seen: 5, took: ['x'] })], [m1, m1, m1]);
  is('other words, another line, another form, another bill are not', new Set([m1, mark({ note: 'x' }), mark({ rows: typed.rows.slice(0, 1) }), mark({ rate: '0' }), mark({ pay: 'Zelle' }), mark({ due: '0' }), mark({ key: 'L' }), mark({ bill: 'bill' }), mark({ bill: 'bill2' })]).size, 9);
  is('one form keeps its save key and the next ones of it', [mark({ key }) === mark({ key: nextKey(key) }), mark({ key: undefined }) === mark({ key: '' })], [true, true]);
  // two forms open at the same time: the second one goes on from the words of the first
  const a = (x: Partial<Kept> = {}) => { put('a', { key: 'K', time: 1, ...x }); return { place: k.placeOf('job', 'a'), raw: local.getItem(k.placeOf('job', 'a')) }; }, now = (f: string) => local.getItem(k.placeOf('job', f));
  const words = { ...typed, key: 'K' }, on = { ...words, note: 'typed on in the second tab' }, m2 = mark({ note: on.note }), find = () => k.forForm(A, 'job', []), at = (f: string) => ({ place: k.placeOf('job', f), raw: null as string | null });
  const inTab = <T,>(name: string, f: () => T): T => { tab.setItem('nf_tab', name); try { return f(); } finally { tab.setItem('nf_tab', 'this'); } };
  clear(); let one = a(); is('which words they are', find()[0].m, m1); let two2 = k.move(find()[0], own, { ...words, took: [m1] });
  is('taken over: they stand in the second form, and go on from nothing but themselves', [left(), JSON.parse(two2.raw!).took], ['mine', undefined]);
  is('the first form is still there: the same text stands in its place again', [k.stay(one, A), left(), now('a') === one.raw], [one, 'a,mine', true]);
  is('and once is enough', [k.stay(one, A), left()], [one, 'a,mine']);
  is('elsewhere they are shown once', [say(find()), say(inTab('third', find))], ['mine', 'mine']);
  two2 = k.write(two2, { ...on, took: [m1] })!; is('typed on in the second: once, in the words that went on from them', [say(find()), say(inTab('third', find)), JSON.parse(two2.raw!).took], ['mine', 'mine', [m1]]);
  is('in the tab they were typed in they come first', say(inTab('other', find)), 'a, mine');
  // the first tab is loaded anew, and then the second one is saved
  const again = () => inTab('other', () => { const { place: _p, raw: _r, old: _o, tab: _t, time: _i, m, ...x } = find()[0]; return k.move(find()[0], at('again'), { ...x, took: [...(x.took ?? []), m] }); });
  let three = again(); is('loaded anew: its own words, in the place of the new form', [left(), JSON.parse(three.raw!).note], ['again,mine', typed.note]);
  k.settle(A, [m1, m2]); is('the second one is saved: they are over in the first tab too', left(), '');
  is('its form, still open, hears it', [k.stay(three, A), left()], [{ ...three, raw: null }, '']);
  is('and so does one that comes back out of the history of the browser', [k.stay(one, A), left()], [{ ...one, raw: null }, '']);
  three = k.write({ ...three, raw: null }, words)!; is('the same words typed anew are kept again', [left(), (k.forget(three), k.stay(three, A).raw === three.raw), left()], ['again', true, 'again']);
  clear(); one = a(); two2 = k.move(find()[0], own, { ...on, took: [m1] }); three = again(); // (the form was open: its words came back before the reload)
  is('taken by the second one before the reload: nothing of the first is left to load', [left(), JSON.parse(three.raw!).note], ['again', on.note]);
  clear(); one = a(); two2 = k.move(find()[0], own, { ...on, took: [m1] }); k.stay(one, A); three = again(); three = k.write(three, { ...words, note: 'typed on after the reload', took: [m1] })!;
  k.settle(A, [m1, m2]); is('typed on after the reload: those words stay', [left(), say(find())], ['again', 'again']);
  // dropped by the pro
  clear(); one = a(); two2 = k.move(find()[0], own, { ...on, took: [m1] }); k.stay(one, A); is('dropped under the bill: with the ones they went on from', [k.drop(find()[0]), left(), k.stay(one, A).raw, k.stay(two2, A).raw], [true, '', null, null]);
  clear(); a(); { const [x] = find(); a({ note: 'typed on' }); is('typed on since they were read: not dropped', [k.drop(x), left()], [false, 'a']); }
  clear(); a(); put('b', { key: 'K', note: 'other words' }); is('other words stay', [k.drop(find().find((x) => x.m === m1)!), left()], [true, 'b']);
  // the same words in two tabs, or after a reload: one name for them all (`from`), so what is over is over everywhere
  { const at0 = { ...words, from: 'F1' }; clear(); one = k.write(own, at0)!; two2 = k.write({ place: 'nf_draft_bill_job_second', raw: null }, at0)!; const x = find();
    is('dropped in one of two tabs: both copies go', [x.length, k.drop(x[0]), left()], [1, true, '']);
    clear(); k.write(own, at0); const [f1] = find(); clear(); k.write({ place: 'nf_draft_bill_job_second', raw: null }, { ...words, from: 'F2' }); k.settle(A, [f1.m]);
    is('the very same words begun anew ("Start over") are not over with the first ones', left(), 'second'); k.settle(A, [find()[0].m]); is('and go with their own', left(), ''); }
  // "Start over": every copy goes, and a form that is still open puts its own back
  clear(); one = a(); put('closed', { key: 'K' }); put('b', { key: 'K', note: 'other words' }); k.clear(A, [m1]); is('begun anew in one form: the copies of closed forms go too', left(), 'b');
  is('the form that is open keeps its own', [k.stay(one, A), left()], [one, 'a,b']);
  k.clear(A, []); k.settle(A, []); is('nothing to forget', left(), 'a,b'); k.clear('somebody', [m1]); is('the words of another account are not touched', left(), 'a,b');
  clear(); for (let i = 0; i < 70; i++) k.settle(A, [`m${i}`]); is('the list of what is over stays short, the newest first', ((x: string[]) => [x.length, x[0], x[59]])(JSON.parse(local.getItem('nf_draft_bill_over')!)), [60, 'm69', 'm10']);
  local.setItem('nf_draft_bill_over', '{"no":1}'); one = a(); local.removeItem(one.place); is('a torn list says nothing', [k.stay(one, A), left()], [one, 'a']);
  clear(); one = a(); a({ note: 'another form went on in this place' }); { const p = k.stay(one, A); is('the words of another form stand there: a new place', [p.place !== one.place, local.getItem(p.place) === one.raw, now('a') !== one.raw], [true, true, true]); }
  clear(); one = a(); a({ note: 'another form went on in this place' }); { const p = k.write(one, as)!; is('nor does a form write over them', [p.place !== one.place, JSON.parse(local.getItem(p.place)!).key, JSON.parse(now('a')!).note], [true, 'K2', 'another form went on in this place']); }
  clear(); one = a(); clear(); is('nothing was kept: nothing comes back', [k.stay({ ...one, raw: null }, A).raw, left()], [null, '']);
  local.removeItem('nf_owner'); is('signed out in another tab since: nothing comes back', [k.stay(one, A), left()], [one, '']);
  local.setItem('nf_owner', 'somebody'); is('nor for the next account', [k.stay(one, A), left()], [one, '']); local.setItem('nf_owner', A);
  // a bill that was voided, and the next one of the same form
  const K = '3f2b8c1e-0000-4000-8000-0123456789ff', K2 = nextKey(K); is('the next save key', [K2, nextKey('3f2b8c1e-0000-4000-8000-01234567ffff'), sameForm(K, K2), sameForm(K, '3f2b8c1e-0000-4000-8000-0123456889ff'), sameForm(null, null)], ['3f2b8c1e-0000-4000-8000-012345678a00', '3f2b8c1e-0000-4000-8000-012345670000', true, false, false]);
  const gone = bill({ key: K, id: 'one', status: 'void', words: { ...other, notes: 'the first one' } }), next = bill({ key: K2, id: 'two' }), two = [next, gone];
  is('its answer was lost and the pro typed on: the words belong to the new bill, not to one more', [fresh({ a: { key: K, was: [other] } }, two), say(k.waiting(A, 'job', next, two)), say(k.waiting(A, 'job', gone, two))], [['', 'a'], 'a', '']);
  is('nothing typed on: they are over', [fresh({ a: { key: K } }, [bill({ key: K2, id: 'two', words: site }), gone])[0], (k.waiting(A, 'job', bill({ key: K2, id: 'two', words: site }), two), left())], ['', '']);
  is('that one is void too: once into a new bill', fresh({ a: { key: K } }, [{ ...next, status: 'void' }, gone]), ['a', 'a']);
  // the page of an account that is not here any more reads and changes nothing
  clear(); put('a', { key: 'K' }); local.setItem('nf_owner', 'somebody'); is('another account is here', [say(k.forForm(A, 'job', [])), k.write(own, as), left()], ['', null, 'a']); local.setItem('nf_owner', A);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the words of a bill passed`); process.exit(bad ? 1 : 0);
})();
export {};
