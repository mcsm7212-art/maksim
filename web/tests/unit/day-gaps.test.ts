// A day off inside a job of several days (lib/office-free.ts, lib/data.ts): from which days it is offered, which days off the two read about, and when it ends in a calendar.
// Run: npx tsx --conditions=react-server tests/unit/day-gaps.test.ts
import Module from 'node:module';
import { calendarEnd, restDays, restsIn, startsWell } from '../../lib/office-free';
import { atPacific, pacificParts } from '../../lib/time';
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
is('over the change of the clocks', [end(atPacific(2027, 3, 13, 8).getTime(), DAYS3), end(atPacific(2027, 11, 6, 8).getTime(), DAYS3)], ['3/15 18', '11/8 18']);

// the calendar a client sees (the days are counted from today: the names of the weekdays decide, not the dates)
const pro = (days: number[]) => ({ slug: 'x', status: 'verified', busy: [], busyUnknown: false, accepting: true, services: [{ id: 'faucet-replacement' }], availability: days.map((weekday) => ({ weekday, start: '08:00', end: '18:00' })) }) as any;
const grid = (days: number[], hours: number | null) => dayGrid(pro(days), 14, { existing: true, hours }).map((c) => ({ wd: pacificParts(new Date(c.iso)).weekday, state: c.state, n: c.slots.length }));
is('three days, Monday to Friday: Thursdays and Fridays are not offered', grid(WEEK, DAYS3).slice(1).filter((c) => c.state === 'gap').map((c) => c.wd).sort().join(), '4,4,5,5'.slice(0, grid(WEEK, DAYS3).slice(1).filter((c) => [4, 5].includes(c.wd)).length * 2 - 1));
is('and the weekend is a day off, not a gap', grid(WEEK, DAYS3).filter((c) => [0, 6].includes(c.wd)).every((c) => c.state === 'off'), true);
is('a week of work for somebody who rests on weekends: every working day is offered', [jobGaps(pro(WEEK), DAYS7), grid(WEEK, DAYS7).some((c) => c.state === 'gap')], ['all', false]);
is('a short visit: no gaps', grid(WEEK, 2).some((c) => c.state === 'gap'), false);
is('the open times begin on the offered days only', openSlots(pro(WEEK), 14, { existing: true, hours: DAYS3 }).every((x) => startsWell(WEEK, pacificParts(new Date(x)).weekday, DAYS3)), true);
console.log(`${n} checks of days off, ${bad} wrong`); if (bad) process.exit(1);
