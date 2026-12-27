// Settings that were pressed and never answered (lib/kept-words.ts): which kept words still wait to be saved, by what the page says now, before the press and after it.
// Run: npx tsx --conditions=react-server tests/unit/kept-settings.test.ts
import { settled, stillOpen, through, type Went } from '../../lib/kept-words';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const at = (p: Record<string, unknown>) => (k: string) => p[k]; const open = (kept: Record<string, unknown>, page: Record<string, unknown>, w: Went | null = null) => stillOpen(kept, at(page), w);
const fee: Went = { f: { fee: ['50', '75'] } }, two: Went = { f: { fee: ['50', '75'], min: ['100', '120'] } };

is('typed, never pressed: it waits', open({ fee: '75' }, { fee: '50' }), { fee: '75' });
is('the page says the same: nothing waits', open({ fee: '75' }, { fee: '75' }), {});
is('typed, never pressed, and the page was changed elsewhere since: the own words wait', open({ fee: '75' }, { fee: '90' }), { fee: '75' });
is('pressed and saved', open({ fee: '75' }, { fee: '75' }, fee), {});
is('pressed, and the page says what it said before: it never went through', open({ fee: '75' }, { fee: '50' }, fee), { fee: '75' });
is('pressed, saved and changed on another device since: the older words do not come back', open({ fee: '75' }, { fee: '90' }, fee), {});
is('pressed, and other words typed after it: those wait', open({ fee: '80' }, { fee: '75' }, fee), { fee: '80' });
is('one field proves the press: the other, changed back elsewhere, does not come back', open({ fee: '75', min: '120' }, { fee: '75', min: '100' }, two), {});
is('no such field on the page yet (it opens with a tick): it waits', open({ box: '1' }, { fee: '50' }), { box: '1' });
is('no such field any more, and that press went through with it', open({ fee: '75', box: '1' }, { fee: '75' }, { f: { fee: ['50', '75'], box: [null, '1'] } }), {});
is('no such field, and the press never went through', open({ fee: '75', box: '1' }, { fee: '50' }, { f: { fee: ['50', '75'], box: [null, '1'] } }), { fee: '75', box: '1' });
is('ticks: true and false', open({ sun: true, mon: false }, { sun: true, mon: true }), { mon: false });

is('went through: the page says what was sent', through(at({ fee: '75' }), fee), true);
is('not known to have gone through', [through(at({ fee: '50' }), fee), through(at({ fee: '90' }), fee), through(at({ fee: '75' }), null)], [false, false, false]);
is('a field sent as it was proves nothing', through(at({ fee: '50', min: '100' }), { f: { fee: ['50', '50'] } }), false);

is('settled: went through, or every field says something else than before', [settled(at({ fee: '75' }), fee), settled(at({ fee: '90' }), fee), settled(at({ fee: '90', min: '130' }), two)], [true, true, true]);
is('not settled: a field still says what it said before the press, or is not there', [settled(at({ fee: '50' }), fee), settled(at({ fee: '90', min: '100' }), two), settled(at({ min: '130' }), two), settled(at({}), { f: {} })], [false, false, false, false]);
console.log(`${n} checks of kept settings, ${bad} wrong`); if (bad) process.exit(1);
