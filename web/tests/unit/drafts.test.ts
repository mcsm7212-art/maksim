// What a tab of the browser keeps of a request that is not sent yet (lib/drafts): a sign-out in one tab empties the others too before they read
// anything, and the words of a booking go along into an estimate only once. Run: npx tsx --conditions=react-server tests/unit/drafts.test.ts
import { afterOut, beganAt, begun, bookKey, carryPrint, dropForeign, forgetDrafts, lastOut, oldWords, picsKey, standsAt } from '../../lib/drafts';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
/** A storage as the browser has it: its keys are its own fields, its methods are not. */
const store = () => {
  const s: Record<string, string> = {};
  const has = { getItem: (k: string) => (Object.keys(s).includes(k) ? s[k] : null), setItem: (k: string, v: string) => { s[k] = String(v); }, removeItem: (k: string) => { delete s[k]; } };
  for (const [k, value] of Object.entries(has)) Object.defineProperty(s, k, { value, enumerable: false });
  return s as unknown as Storage;
};
const put = (name: 'localStorage' | 'sessionStorage', s: Storage) => Object.defineProperty(globalThis, name, { value: s, configurable: true, writable: true });
const tab = (s: Storage) => put('sessionStorage', s), keys = (s: Storage) => Object.keys(s).sort();

const all = store(), one = store(), two = store(); put('localStorage', all);
tab(two); two.setItem('nf_book_guest', '{"name":"Ken Testov","email":"ken@test.local"}'); two.setItem('nf_book_sam', '{"notes":"leak","_uid":""}'); two.setItem('nf_book_sam_pics', '{}');
two.setItem('nf_say_1', 'words'); two.setItem('nf_code', '{}'); two.setItem('nf_hist', '{}'); all.setItem('nf_draft_post', 'x'); all.setItem('nf_cmp', '["sam"]'); all.setItem('theme', 'dark');
afterOut(); is('nobody has signed out: everything stays, and the tab notes that', [keys(two).length, two.getItem('nf_out'), oldWords()], [7, '', false]);
tab(one); one.setItem('nf_book_ask', '{}'); forgetDrafts();
is('the tab of the sign-out keeps only its marks', keys(one), ['nf_old', 'nf_out']); is('and the browser its settings and the mark (the ticked pros go too)', keys(all), ['nf_out', 'theme']);
is('the words on the page after the sign-out are the next person\'s', oldWords(), false);
one.setItem('nf_book_ask', '{"text":"new"}'); afterOut(); is('what is typed there after it stays', one.getItem('nf_book_ask'), '{"text":"new"}');
tab(two); is('the other tab forgets before it reads', [dropForeign('nf_book_sam'), two.getItem('nf_book_sam'), keys(two)], [false, null, ['nf_hist', 'nf_old', 'nf_out']]);
two.setItem('nf_book_guest', '{"name":"Cleo"}'); afterOut(); is('and keeps what the next person writes', two.getItem('nf_book_guest'), '{"name":"Cleo"}');
const fresh = store(); tab(fresh); afterOut(); is('a tab that is opened later has nobody\'s pages behind it', [keys(fresh), fresh.getItem('nf_out') === lastOut(), oldWords()], [['nf_out'], true, false]);
const three = store(); tab(three); three.setItem('nf_book_ask', '{"text":"a new tab"}'); three.setItem('nf_out', all.getItem('nf_out')!); afterOut(); is('a copied tab knows the mark', three.getItem('nf_book_ask'), '{"text":"a new tab"}');

tab(two); all.setItem('nf_owner', 'cleo'); two.setItem('nf_book_a', '{"_uid":"ken"}'); two.setItem(picsKey('nf_book_a'), '{}'); two.setItem('nf_book_b', '{"_uid":"cleo"}'); two.setItem('nf_book_c', '{"_uid":""}');
is('the draft of another account goes with its photos, one\'s own and a guest\'s stay', [dropForeign('nf_book_a'), dropForeign('nf_book_b'), dropForeign('nf_book_c'), keys(two)], [true, false, false, ['nf_book_b', 'nf_book_c', 'nf_book_guest', 'nf_hist', 'nf_old', 'nf_out']]);
is('names of drafts', [bookKey({ pro: 'sam' }, false), bookKey({ pro: 'sam' }, true), bookKey({ company: 'sam' }, false, 'x')], ['nf_book_sam', 'nf_book_sam_e', 'nf_book_co_sam_x']);

// Last, because the answer stands for the whole page: a tab that was open while somebody signed out in another one.
const four = store(); tab(four); four.setItem('nf_out', 'an earlier one'); is('the words in the fields of a tab that has not heard of the sign-out are old', oldWords(), true); afterOut(); is('and stay so for this page', oldWords(), true); tab(two);

const d = { svc: 'faucet', qa: 'Old or new? New', notes: 'It drips', address: '12 Oak St', _key: 'k' }, p = { urls: ['https://x/a.jpg'], pics: ['data:abc'] }, print = carryPrint(d, p);
is('the same words give the same print, whatever else changes', carryPrint({ ...d, address: '', _key: 'z', _went: print, notes: ' It drips\n' }, { ...p }), print);
is('another job, other words, another answer, one photo more: new', [{ ...d, svc: 'toilet' }, { ...d, notes: 'It drips a lot' }, { ...d, qa: '' }].map((x) => carryPrint(x, p) === print).concat(carryPrint(d, { urls: [...p.urls, 'https://x/b.jpg'], pics: p.pics }) === print), [false, false, false, false]);
is('nothing written: no print', [carryPrint(null, null), carryPrint({ address: '12 Oak St' }, { urls: [], pics: [] })], ['', '']);

// A new profile that was begun and not sent: what counts as begun, and the way back to the form as it was opened.
const at = (search: string) => Object.defineProperty(globalThis, 'location', { value: { search }, configurable: true }), k = 'nf_draft_pro-new', only = (part: string, v: string) => { for (const x of ['', '_photo', '_work', '_map', '_custom']) all.removeItem(k + x); all.setItem(k + part, v); return begun('pro-new'); };
is('nothing was typed', [begun('pro-new'), only('_map', '{"pts":null}'), only('_work', '[]'), only('_photo', 'null'), only('_photo', '{"gone":true}'), only('_custom', '{"rows":[{"name":"","price":"","cat":"","ci":-1}],"cats":[]}'), only('_went', '{"f":{}}'), only('_trade', 'x')], Array(8).fill(false));
is('words, a tick, a photo, an area, a job of one\'s own', [only('', '{"name":"Sam"}'), only('', '{"insured":true}'), only('_photo', '{"figure":null,"photo":"https://x/a.jpg","accent":null}'), only('_work', '["https://x/a.jpg"]'), only('_map', '{"pts":[[37.4,-122.2],[37.5,-122.2],[37.5,-122.3]]}'), only('_custom', '{"rows":[{"name":"Fence","price":"","cat":"","ci":-1}],"cats":[]}')], Array(6).fill(true));
for (const x of Object.keys(all)) if (x.startsWith(k)) all.removeItem(x); at('?invite=abc'); standsAt('pro-new'); is('opened by an invite', [beganAt('pro-new'), begun('pro-new')], ['?invite=abc', false]);
at(''); standsAt('pro-new'); is('nothing was typed there: opened without one it forgets it', beganAt('pro-new'), '');
at('?invite=abc'); standsAt('pro-new'); all.setItem(k, '{"name":"Tim"}'); at(''); standsAt('pro-new'); is('begun with it: it is kept', beganAt('pro-new'), '?invite=abc'); forgetDrafts(); is('a sign-out forgets both', [beganAt('pro-new'), begun('pro-new')], ['', false]);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks of what a tab keeps passed`); process.exit(bad ? 1 : 0);
