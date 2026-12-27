// Settings that were pressed and never answered (lib/kept-words.ts): which kept words still wait to be saved, by what the page says now, before the press and after it.
// Run: npx tsx --conditions=react-server tests/unit/kept-settings.test.ts
import { PROFILE_STEPS, settled, stillOpen, through, type Went } from '../../lib/kept-words';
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
// a profile is saved step by step: texts, jobs taken off, jobs with prices, own jobs, hours
const all: Went = { f: { bio: ['a', 'b'], svc_old: [true, false], svc_new: [false, true], price_new: ['', '180'], _custom: ['[]', '[{"name":"x"}]'], day_6: [false, true], start_6: ['08:00', '09:00'] } };
const typed = Object.fromEntries(Object.entries(all.f).map(([k, [, sent]]) => [k, sent])), was = Object.fromEntries(Object.entries(all.f).map(([k, [before]]) => [k, before]));
const left = (page: Record<string, unknown>) => Object.keys(stillOpen(typed, at({ ...was, ...page }), all, PROFILE_STEPS)).join(), done = (page: Record<string, unknown>) => settled(at({ ...was, ...page }), all, PROFILE_STEPS);
is('only the texts were saved: everything after them waits', [left({ bio: 'b' }), done({ bio: 'b' })], ['svc_old,svc_new,price_new,_custom,day_6,start_6', false]);
is('stopped after the jobs were taken off', [left({ bio: 'b', svc_old: false }), done({ bio: 'b', svc_old: false })], ['svc_new,price_new,_custom,day_6,start_6', false]);
is('stopped before the own jobs', left({ bio: 'b', svc_old: false, svc_new: true, price_new: '180' }), '_custom,day_6,start_6');
is('stopped before the hours', left({ bio: 'b', svc_old: false, svc_new: true, price_new: '180', _custom: all.f._custom[1] }), 'day_6,start_6');
is('the hours are saved, so everything was; a price changed elsewhere since does not come back', [left({ bio: 'b', svc_old: false, svc_new: true, price_new: '200', _custom: all.f._custom[1], day_6: true, start_6: '09:00' }), done({ price_new: '200', day_6: true, start_6: '09:00' })], ['', true]);
is('the hours are saved, the texts were changed back elsewhere since', left({ day_6: true, start_6: '09:00' }), '');
is('nothing was saved', [left({}), done({})], [Object.keys(typed).join(), false]);
is('a part of the prices was changed elsewhere, and nothing says that the press went through that far', left({ bio: 'b', price_new: '90' }), 'svc_old,svc_new,_custom,day_6,start_6');
is('a form saved in one step: one field proves them all', Object.keys(stillOpen(typed, at({ ...was, bio: 'b' }), all)).join(), '');
console.log(`${n} checks of kept settings, ${bad} wrong`); if (bad) process.exit(1);
