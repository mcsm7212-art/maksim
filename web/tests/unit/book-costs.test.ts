// What the booking form said about the cost, and what costs more now (lib/book-costs): a rise is said before anything is sent, a lower price needs
// no word. Run: npx tsx --conditions=react-server tests/unit/book-costs.test.ts
import { costsRead, dearer, type Costs } from '../../lib/book-costs';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const said: Costs = { job: 'faucet', t: '2026-12-29T18:00:00.000Z', price: 180, per: '', fee: 60, today: 0, least: 100 };
const up = (now: Partial<Costs>, was: Partial<Costs> = {}) => dearer({ ...said, ...was }, { ...said, ...now }).map((x) => `${x.k} ${x.was} ${x.now}${x.per ? ` (${x.per.join('/')})` : ''}`);

is('nothing changed', up({}), []);
is('a higher price', up({ price: 210 }), ['price 180 210']);
is('a lower price needs no word', up({ price: 150, fee: 40, least: 50 }), []);
is('the price is not named any more', up({ price: null }), ['price 180 null']);
is('a price is named only now', up({ price: 180 }, { price: null }), ['price null 180']);
is('a lower number, but for an hour now', up({ price: 100, per: 'per hour' }, { price: 150 }), ['price 150 100 (/per hour)']);
is('an hour that became the whole job, also cheaper', up({ price: 90 }, { price: 100, per: 'per hour' }), ['price 100 90 (per hour/)']);
is('the same unit: only a rise is said, with what it is for', [up({ price: 120, per: 'per hour' }, { price: 100, per: 'per hour' }), up({ price: 80, per: 'per hour' }, { price: 100, per: 'per hour' })], [['price 100 120 (per hour/per hour)'], []]);
is('no price on one side: the unit says nothing by itself', up({ price: null, per: 'each' }, { price: null }), []);
is('an older page does not say what its price is for', up({ price: 100, per: 'per hour' }, { price: 150, per: null }), []);
is('the visit fee went up', up({ fee: 90 }), ['fee 60 90']);
is('a visit fee where there was none', [up({ fee: 45 }, { fee: 0 }), up({ fee: 45 }, { fee: null })], [['fee 0 45'], ['fee null 45']]);
is('"no visit fee" where nothing was said is good news', up({ fee: 0 }, { fee: null }), []);
is('the fee is not said any more', up({ fee: null }), ['fee 60 null']);
is('the extra for a visit of today', [up({ today: 50 }), up({ today: 90 }, { today: 50 }), up({ today: 0 }, { today: 50 })], [['today 0 50'], ['today 50 90'], []]);
is('another time was chosen: its extra stands on the page already', up({ today: 50, t: '2026-12-27T20:00:00.000Z' }), []);
is('another job was chosen: its price stands on the page already', up({ price: 400, job: 'toilet' }), []);
is('the smallest job went up, the price stands', up({ least: 250 }), ['least 100 250']);
is('both went up: the price says it', up({ price: 250, least: 250 }), ['price 180 250']);
is('a smallest job where there was none', up({ least: 120 }, { least: null }), ['least null 120']);
is('several at once', up({ price: 200, fee: 80, today: 40 }), ['price 180 200', 'fee 60 80', 'today 0 40']);

is('the field as the form writes it', costsRead(JSON.stringify(said)), said);
is('a page without it, or a broken one', [costsRead(''), costsRead('null'), costsRead('{'), costsRead('5')], [null, null, null, null]);
is('numbers only', costsRead('{"job":7,"t":null,"price":"180","fee":60,"today":null}'), { job: '7', t: '', price: null, per: null, fee: 60, today: null, least: null });
is('what a price is for', costsRead('{"job":"a","t":"","price":85,"per":"per hour"}')?.per, 'per hour');
console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the costs a booking form named passed`); process.exit(bad ? 1 : 0);
