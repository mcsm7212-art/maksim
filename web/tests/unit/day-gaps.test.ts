// A day off inside a job of several days (lib/office-free.ts, lib/data.ts): from which days it is offered, which days off the two read about, and when it ends in a calendar.
// Run: npx tsx --conditions=react-server tests/unit/day-gaps.test.ts
import Module from 'node:module';
import { calendarEnd, restDays, restsIn, startsWell } from '../../lib/office-free';
import { atPacific, pacificParts } from '../../lib/time';
import { agreedLength } from '../../lib/visit-length';
// (lib/data.ts reads the database for the pages; its calendar only counts. The page parts of the framework stay out of here.)
const M = Module as unknown as { _load: (name: string, ...rest: unknown[]) => unknown }, load = M._load; M._load = (name, ...rest) => (name === 'next/navigation' ? {} : load(name, ...rest));
const { dayGrid, jobGaps, openSlots } = require('../../lib/data') as typeof import('../../lib/data');
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const WEEK = [1, 2, 3, 4, 5], ALL = [0, 1, 2, 3, 4, 5, 6], DAYS2 = 34, DAYS3 = 58, DAYS5 = 106, DAYS7 = 154, DAYS14 = 322;

is('two days, Monday to Friday: any day but Friday', ALL.filter((d) => startsWell(WEEK, d, DAYS2)), [1, 2, 3, 4]);
is('three days: Monday to Wednesday', ALL.filter((d) => startsWell(WEEK, d, DAYS3)), [1, 2, 3]);
is('five days: only a Monday', ALL.filter((d) => startsWell(WEEK, d, DAYS5)), [1]);
is('a visit of some hours begins on any working day', ALL.filter((d) => startsWell(WEEK, d, 6)), WEEK);
is('nobody rests: every day', ALL.filter((d) => startsWell(ALL, d, DAYS14)), ALL);
is('into which starts a day off falls', [[WEEK, 2], [WEEK, DAYS2], [WEEK, DAYS5], [WEEK, DAYS7], [ALL, DAYS14], [[2, 4], DAYS2], [[], DAYS3], [WEEK, null]].map(([d, h]) => restsIn(d as number[], h as number | null)), ['none', 'some', 'some', 'all', 'none', 'all', 'none', 'none']);

const thu = atPacific(2027, 1, 7, 8).getTime(); // a Thursday
const said = (l: string[]) => l.map((x) => { const p = pacificParts(new Date(x)); return `${p.m}/${p.d} ${p.h}`; });
is('the days off inside: three days from a Thursday run over the Saturday', said(restDays(thu, DAYS3, WEEK)), ['1/9 12']);
is('five days from a Thursday: Saturday and Sunday', said(restDays(thu, DAYS5, WEEK)), ['1/9 12', '1/10 12']);
is('no hours set at all: nothing is said', restDays(thu, DAYS5, []), []);
is('one day has no days inside', restDays(thu, 6, [1]), []);
is('over the change of the clocks (14 March 2027): still noon', said(restDays(atPacific(2027, 3, 12, 8).getTime(), DAYS3, [5, 1, 2, 3, 4])), ['3/13 12', '3/14 12']);

const end = (start: number, h: number | null) => { const p = pacificParts(calendarEnd(start, h)); return `${p.m}/${p.d} ${p.h}`; };
is('in a calendar a visit of two hours ends two hours later', end(thu, null), '1/7 10');
is('a job of two days begun at 4 PM ends at 6 PM of the second day', end(atPacific(2027, 1, 7, 16).getTime(), DAYS2), '1/8 18');
is('two weeks', end(thu, DAYS14), '1/20 18');
is('a job of three days that was done after 26 hours ended just then (0111 calendar_feed), and one done after 13', [end(thu, 26), end(thu, 13)], ['1/8 10', '1/7 21']);
is('over the change of the clocks', [end(atPacific(2027, 3, 13, 8).getTime(), DAYS3), end(atPacific(2027, 11, 6, 8).getTime(), DAYS3)], ['3/15 18', '11/8 18']);

// the calendar a client sees (the days are counted from today: the names of the weekdays decide, not the dates)
const pro = (days: number[]) => ({ slug: 'x', status: 'verified', busy: [], busyUnknown: false, accepting: true, services: [{ id: 'faucet-replacement' }], availability: days.map((weekday) => ({ weekday, start: '08:00', end: '18:00' })) }) as any;
const grid = (days: number[], hours: number | null) => dayGrid(pro(days), 14, { existing: true, hours }).map((c) => ({ wd: pacificParts(new Date(c.iso)).weekday, state: c.state, n: c.slots.length }));
is('three days, Monday to Friday: Thursdays and Fridays are not offered', grid(WEEK, DAYS3).slice(1).filter((c) => c.state === 'gap').map((c) => c.wd).sort().join(), '4,4,5,5'.slice(0, grid(WEEK, DAYS3).slice(1).filter((c) => [4, 5].includes(c.wd)).length * 2 - 1));
is('and the weekend is a day off, not a gap', grid(WEEK, DAYS3).filter((c) => [0, 6].includes(c.wd)).every((c) => c.state === 'off'), true);
is('a week of work for somebody who rests on weekends: every working day is offered', [jobGaps(pro(WEEK), DAYS7), grid(WEEK, DAYS7).some((c) => c.state === 'gap')], ['all', false]);
is('a short visit: no gaps', grid(WEEK, 2).some((c) => c.state === 'gap'), false);
is('the open times begin on the offered days only', openSlots(pro(WEEK), 14, { existing: true, hours: DAYS3 }).every((x) => startsWell(WEEK, pacificParts(new Date(x)).weekday, DAYS3)), true);
// a visit that is moved: what the calendar keeps for it now is not in its way, also when the job takes longer by the accepted quote (another visit stood in the way of all of it)
const soon = dayGrid(pro(ALL), 14, { existing: true, hours: 2 })[3].slots[0], at = Date.parse(soon), later = new Date(at + 72 * 36e5).toISOString(); // (the first start of the third day from today)
const moved = { ...pro(ALL), busy: [{ start: soon, end: new Date(at + DAYS3 * 36e5).toISOString() }, { start: later, end: new Date(at + 74 * 36e5).toISOString() }] } as any;
const firsts = (hours: number, own?: { at: string | null; hours: number | null }) => openSlots(moved, 14, { existing: true, hours, own }).map((x) => (Date.parse(x) - at) / 36e5);
is('the days between it and the next visit hold no three days more', [firsts(DAYS3, { at: soon, hours: DAYS3 }).includes(0), firsts(DAYS3, { at: soon, hours: DAYS3 }).some((h) => h > 0 && h < 72)], [false, false]);
is('a shorter visit is offered inside the days it keeps now', [firsts(2, { at: soon, hours: DAYS3 }), firsts(2)].map((l) => l.some((h) => h > 0 && h < DAYS3)), [true, false]);
is('five days by the quote: only behind the visit that stands in the way', firsts(DAYS5, { at: soon, hours: DAYS3 }).every((h) => h < -DAYS5 || h >= 74), true);
is('and behind it they are offered', firsts(DAYS5, { at: soon, hours: DAYS3 }).some((h) => h >= 74), true);
is('how long the client reads', [agreedLength(DAYS3, DAYS5), agreedLength(DAYS5, DAYS3), agreedLength(null, 4), agreedLength(null, 2), agreedLength(4, null), agreedLength(null, null)], [DAYS5, DAYS5, 4, null, 4, null]);
const yes = { type: 'quote_accepted', created_at: '2026-12-27T20:09:00.512+00:00' }, set = (created_at: string) => ({ type: 'visit_hours', created_at });
is('a length set since the yes to the quote stands, one set before it does not', [[yes], [set('2026-12-27T20:09:00.5+00:00'), yes], [yes, set('2026-12-27T20:10:00+00:00')], [yes, set('2026-12-27T20:10:00+00:00'), { ...yes, created_at: '2026-12-28T08:00:00+00:00' }]].map((ev) => agreedLength(DAYS3, DAYS5, ev)), [DAYS5, DAYS5, DAYS3, DAYS5]);
console.log(`${n} checks of days off, ${bad} wrong`); if (bad) process.exit(1);
