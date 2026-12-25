// The order of the list of companies and pros (lib/rank.ts). Run: npx tsx tests/unit/rank.test.ts
import { comesTo, inOrder, shownStars, step, type Ranked } from '../../lib/rank';

let bad = 0; const ok = (name: string, x: boolean, more = '') => { if (!x) bad++; console.log(`${x ? 'ok  ' : 'FAIL'} ${name}${x ? '' : ` ${more}`}`); };
const care = (stars: number[]) => (3 * 4.2 + stars.reduce((a, b) => a + b, 0)) / (3 + stars.length); // migration 0077
const r = (id: string, x: Partial<Ranked> & { stars?: number[] } = {}): Ranked => {
  const s = x.stars ?? []; return { id, demo: false, open: true, comes: true, mi: 5, soon: null, price: null,
    rating: s.length ? s.reduce((a, b) => a + b, 0) / s.length : null, reviewCount: s.length, counted: s.length, rankScore: care(s), ...x };
};
const by = (sort: Parameters<typeof inOrder>[0], rows: Ranked[], day = '2026-12-24') => [...rows].sort(inOrder(sort, day)).map((x) => x.id).join(' ');
const good = [5, 5, 5], soso = [4, 4, 5, 4], poor = [3, 4, 3];

ok('no reviews: middle', step(r('a')) === 2);
ok('not checked yet: below checked ones, whatever the reviews', step(r('a', { unchecked: true })) === 1 && step(r('a', { unchecked: true, stars: good })) === 1 && step(r('a', { unchecked: true, stars: poor })) === 0);
ok('one 5-star review: middle, not "well rated"', step(r('a', { stars: [5] })) === 2);
ok('one 1-star review: below a new checked pro, not yet "badly rated"', step(r('a', { stars: [1] })) === 1 && by('best', [r('one-bad', { mi: 0, stars: [1] }), r('new', { mi: 9 }), r('poor', { mi: 0, stars: poor })]) === 'new one-bad poor');
ok('two bad first reviews: the same step', step(r('a', { stars: [1, 2] })) === 1);
ok('one 3-star review: middle', step(r('a', { stars: [3] })) === 2);
ok('three 5-star reviews: well rated', step(r('a', { stars: good })) === 3);
ok('4.46 is shown as 4.5 and counts as 4.5', shownStars(r('a', { rating: 4.46, reviewCount: 9, counted: 9 })) === 4.5 && step(r('a', { rating: 4.46, reviewCount: 9, counted: 9 })) === 3);
ok('4.44 is shown as 4.4: middle', step(r('a', { rating: 4.44, reviewCount: 9, counted: 9 })) === 2);
ok('3.3 of 3 reviews: low', step(r('a', { stars: poor })) === 0);
ok('three reviews of which two do not count: no stars', shownStars(r('a', { rating: 5, reviewCount: 3, counted: 1 })) === null);

ok('best: reputation first, then the nearest', by('best', [r('new-near', { mi: 1 }), r('good-far', { mi: 9, stars: good }), r('good-near', { mi: 3, stars: good }), r('low-near', { mi: 0, stars: poor }), r('soso', { mi: 2, stars: soso })]) === 'good-near good-far new-near soso low-near');
ok('best: 4.5 at 2 mi before 4.9 at 6 mi (both well rated: the nearest)', by('best', [r('far49', { mi: 6, rating: 4.9, reviewCount: 40, counted: 40, rankScore: 4.85 }), r('near45', { mi: 2, rating: 4.5, reviewCount: 10, counted: 10, rankScore: 4.43 })]) === 'near45 far49');
ok('best: inside one mile the better rating first', by('best', [r('a', { mi: 2.4, rating: 4.6, reviewCount: 10, counted: 10, rankScore: 4.5 }), r('b', { mi: 2.1, rating: 5, reviewCount: 30, counted: 30, rankScore: 4.92 })]) === 'b a');
ok('best: nobody has reviews yet: the nearest first', by('best', [r('c', { mi: 12 }), r('a', { mi: 1 }), r('b', { mi: 7 })]) === 'a b c');
ok('best: a checked pro 9 mi away before an unchecked one next door', by('best', [r('new', { mi: 0, unchecked: true }), r('checked', { mi: 9 })]) === 'checked new');
ok('best: an unknown distance after the known ones', by('best', [r('x', { mi: null }), r('a', { mi: 20 })]) === 'a x');
ok('those who come to the place before the rest, in every order', (['best', 'near', 'soon', 'price'] as const).every((s) => by(s, [r('no', { comes: false, mi: 1, soon: 1, price: 10, stars: good }), r('yes', { mi: 20, soon: 9, price: 99 })]) === 'yes no'));
ok('paused after those taking jobs; demo last', by('best', [r('demo', { demo: true, stars: good }), r('paused', { open: false, stars: good, mi: 0 }), r('open', { mi: 30 })]) === 'open paused demo');
ok('nearest: miles, then reputation', by('near', [r('b', { mi: 4 }), r('good', { mi: 4.3, stars: good }), r('a', { mi: 1, stars: poor })]) === 'a good b');
ok('soonest: time, then reputation; no time last', by('soon', [r('none', { stars: good }), r('b', { soon: 200, stars: good }), r('a', { soon: 100 }), r('c', { soon: 200 })]) === 'a b c none');
ok('cheapest: own price; no price last', by('price', [r('none', { stars: good }), r('b', { price: 150 }), r('a', { price: 90, stars: poor })]) === 'a b none');
ok('equal pros take turns: another day, another first', new Set(Array.from({ length: 12 }, (_, i) => by('best', [r('a'), r('b'), r('c')], `2026-12-${10 + i}`))).size > 1);
ok('the turn stays the same during a day', by('best', [r('a'), r('b'), r('c')]) === by('best', [r('c'), r('a'), r('b')]));
ok('comes: area covers it, or not drawn within 25 miles, or no place given; an unknown distance does not come', comesTo(true, 40, true) && comesTo(null, 20, true) && !comesTo(null, null, true) && !comesTo(null, 30, true) && !comesTo(false, 1, true) && comesTo(false, 1, false));
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
