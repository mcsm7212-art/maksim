// A press whose answer never came, and the next one (lib/kept-words, lib/lost): what the browser keeps of the first press, what it tells the server with the
// second one, and what the server says about words that were changed in between. Run: npx tsx --conditions=react-server tests/unit/pressed-twice.test.ts
import { answered, firstOf, forgetKept, forgetPress, pressing } from '../../lib/kept-words';
import { dayBack, failed, firstAt, firstPress, justNow, LOST, LOST_PRESS, pressedAgain, refused, silent, standing, WENT_FIRST } from '../../lib/lost';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const store = () => {
  const s: Record<string, string> = {}, has = { getItem: (k: string) => (Object.keys(s).includes(k) ? s[k] : null), setItem: (k: string, v: string) => { s[k] = String(v); }, removeItem: (k: string) => { delete s[k]; } };
  for (const [k, value] of Object.entries(has)) Object.defineProperty(s, k, { value, enumerable: false });
  return s as unknown as Storage;
};
const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };
const near = (got: number, want: number) => Math.abs(got - want) < 2000;
put('document', { cookie: '' }); put('localStorage', store()); put('sessionStorage', store());

async function all() {
  // The first press: nothing is told, and its words are kept beside the draft.
  localStorage.setItem('nf_draft_part_1', '{"name":"Trap"}');
  const a = form({ name: 'Trap', brand: 'Delta', $ACTION_ID_1: 'x' }); is('the first press has nothing before it', [pressing('part_1', a), pressedAgain(a), firstPress(a)], [false, false, null]);
  is('its words are kept, without the marks of the page itself', firstOf('part_1')?.w, [['name', 'Trap'], ['brand', 'Delta']]);
  answered('part_1', LOST, false); is('"The site did not answer" is no answer', Boolean(firstOf('part_1')), true);
  // A second press, with other words, also on another page of the form: it carries the first one along.
  const mark = JSON.parse(localStorage.getItem('nf_draft_part_1_first')!) as { at: number; w: unknown }; mark.at -= 30 * 60_000; localStorage.setItem('nf_draft_part_1_first', JSON.stringify(mark));
  const b = form({ name: 'P-trap', brand: 'Delta' }); is('the second press knows of it', [pressing('part_1', b), pressedAgain(b), firstPress(b)?.get('name'), b.get('name')], [true, true, 'Trap', 'P-trap']);
  is('and when it was', [near(firstAt(b), Date.now() - 31 * 60_000), near(Date.parse(justNow(b)), Date.now() - 31 * 60_000)], [true, true]);
  is('the last day stays the last day', near(Date.parse(dayBack(b)), Date.now() - 864e5), true);
  answered('part_1', 'Name the part.', true); is('a refusal of the second one says nothing about the first', Boolean(firstOf('part_1')), true);
  answered('part_1', LOST_PRESS, true); is('nor does no answer once more', Boolean(firstOf('part_1')), true);
  answered('part_1', WENT_FIRST, true); is('"Your first press did go through" ends it', firstOf('part_1'), null);
  pressing('part_1', form({ name: 'x' })); answered('part_1', 'Name the part.', false); is('a refusal of the only press ends it', firstOf('part_1'), null);
  pressing('part_1', form({ name: 'x' })); answered('part_1', undefined, true); is('and so does its success', firstOf('part_1'), null);
  pressing('part_1', form({ name: 'x' })); forgetPress('part_1'); is('"Start over" ends it', firstOf('part_1'), null);
  // A browser that keeps nothing: the page remembers for as long as it stands.
  const off = { get length() { throw new Error('off'); }, getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); }, removeItem() { throw new Error('off'); } };
  put('localStorage', off); is('storage off, first press', pressing('tip', form({ name: 'Rooter' })), false);
  const c = form({ name: 'Rooter 2' }); is('storage off, second press', [pressing('tip', c), firstPress(c)?.get('name')], [true, 'Rooter']); answered('tip', undefined, true); is('storage off, answered', firstOf('tip'), null);
  put('localStorage', store()); forgetKept('part_1'); is('nothing kept: nothing to forget', localStorage.getItem('nf_draft_part_1'), null);

  // The server.
  is('a first press looks ten minutes back', near(firstAt(form({})), Date.now() - 11 * 60_000) || near(firstAt(form({})), Date.now() - 10 * 60_000), true);
  is('a clock that runs wild is held at three months', near(firstAt(form({ nf_again: '{"ago":1e15}' })), Date.now() - 90 * 864e5), true);
  is('a mark without words, or with rubbish, is a second press all the same', ['1', '{"w":7}', '[]', 'null', '{"w":[["a"],["b",3],["c","d"]]}'].map((v) => { const f = form({ nf_again: v }); return [pressedAgain(f), firstPress(f) && [...firstPress(f)!.entries()]]; }), [[true, null], [true, null], [true, null], [true, null], [true, [['c', 'd']]]]);
  const now = new Date().toISOString(), old = new Date(Date.now() - 5 * 864e5).toISOString(), again = form({ nf_again: '{"ago":60000,"w":[]}' }), ask = (r: unknown, e: unknown = null) => Promise.resolve({ data: r, error: e });
  is('the same words stand there: done', await standing(ask({ body: 'yes', at: old }), (r) => r.body === 'yes', form({}), 'You did'), undefined);
  is('other words, pressed once: what stands there', await standing(ask({ body: 'no', at: now }), (r) => r.body === 'yes', form({}), 'You did'), 'You did');
  is('other words after a lost answer: the first press went through', await standing(ask({ body: 'no', at: now }), (r) => r.body === 'yes', again, 'You did'), WENT_FIRST);
  is('…but not when the record is older than it', await standing(ask({ body: 'no', at: old }), (r) => r.body === 'yes', again, 'You did'), 'You did');
  is('a record without a time is taken for it', await standing(ask({ body: 'no' }), (r) => r.body === 'yes', again, 'You did'), WENT_FIRST);
  is('none there', await standing(ask(null), () => true, again, 'You did'), 'You did');
  is('no answer to the question itself', await standing(ask(null, { code: '' }), () => true, again, 'You did'), LOST);
  is('a refusal in so many words, and none', [refused('P0001'), refused('42501'), refused('PGRST116'), refused('57014'), refused(''), refused(undefined), refused('08006'), refused('57P01'), refused('PGRST003')], [true, true, true, true, false, false, false, false, false]);
  is('what is said then', [failed({ code: 'P0001' }, 'No.'), failed({ code: '' }, 'No.'), failed({}, 'No.', false), silent(null), silent({ code: '' }), silent({ code: '23505' })], ['No.', LOST, LOST_PRESS, false, true, false]);
}
all().then(() => { console.log(bad ? `${bad} of ${n} failed` : `${n} checks of a second press passed`); process.exit(bad ? 1 : 0); });
