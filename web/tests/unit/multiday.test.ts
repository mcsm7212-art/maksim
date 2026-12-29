// npx tsx --conditions=react-server tests/unit/multiday.test.ts
import assert from 'node:assert/strict';
import { makeT } from '../../lib/i18n-core';
import { dayNo, lateness, standsFrom, timing } from '../../lib/office-day';
import { calendarEnd, freeAt } from '../../lib/office-free';
import { orderPhrase, requestClosing, visitPassed, visitUnclosed } from '../../lib/orders';
import { agreedLength, jobHours, shortSlotWords, visitDays, visitEndMs } from '../../lib/visit-length';

let checked = 0;
function check(got: unknown, want: unknown, label: string) {
  assert.deepEqual(got, want, label);
  checked++;
}

// Q3 / bE(2) in 01_rules_test.sql. Only three hours fit before the next customer.
const accepted = { type: 'quote_accepted', created_at: '2026-02-09T16:00:00Z' };
const base = { status: 'confirmed', pro_id: 'demo-pro', hours: 3, job_hours: agreedLength(3, 58, [accepted]) };
check(shortSlotWords(base, makeT('en')), 'about 3 days · Kept in the calendar: 3 hours', 'the team sees both lengths');
check(shortSlotWords(base, makeT('en'), true), 'Kept in the calendar: 3 hours', 'no repeated duration next to a day count');
check(shortSlotWords(base, makeT('ru'))?.includes('Занято в календаре: 3 часа'), true, 'Russian slot label');
check(shortSlotWords(base, makeT('es'))?.includes('Reservado en el calendario: 3 horas'), true, 'Spanish slot label');
check(shortSlotWords({ hours: null, job_hours: 58 }, makeT('en')), 'about 3 days · Kept in the calendar: 2 hours', 'default slot');
check(shortSlotWords({ hours: 58, job_hours: 58 }, makeT('en')), null, 'no warning when all days fit');
check(visitDays(jobHours(base)), 3, 'the accepted quote covers three days');
for (const [start, firstAfter, clientDay] of [
  ['2026-03-07T16:00:00Z', '2026-03-10T07:00:00Z', '2026-03-11T07:00:00Z'], // Pacific spring forward
  ['2026-10-31T15:00:00Z', '2026-11-03T08:00:00Z', '2026-11-04T08:00:00Z'], // Pacific fall back
  ['2026-12-30T16:00:00Z', '2027-01-02T08:00:00Z', '2027-01-03T08:00:00Z'],
]) {
  const b = { ...base, starts_at: start };
  const end = Date.parse(firstAfter), client = Date.parse(clientDay), middle = Date.parse(start) + 864e5;
  for (const now of [middle, end - 1]) {
    for (const role of ['pro', 'office', 'client'] as const) {
      check(orderPhrase(b, role, now).tone, 'ok', role + ' sees a scheduled visit through day three');
    }
    check(timing(b, now).begun, true, 'the office can keep the original time');
    check(visitUnclosed({ ...b, status: 'on_the_way' }, now), false, 'a pro on the way keeps the same deadline');
  }
  check(visitUnclosed(b, end), true, 'the last Pacific day has ended');
  check(orderPhrase(b, 'pro', end).tone, 'act', 'the pro goes first');
  check(orderPhrase(b, 'office', end).tone, 'act', 'the office can give the result');
  check(orderPhrase(b, 'client', client - 1).tone, 'wait', 'the client waits one local day');
  check(orderPhrase(b, 'client', client).tone, 'act', 'client action starts at the following midnight');
  check(timing(b, end).begun, false, 'the job is no longer on the office day');
  check(lateness(b, end), null, 'a closed day is no longer late');
  for (const status of ['in_progress', 'done', 'cancelled']) {
    check(visitUnclosed({ ...b, status }, client), false, status + ' has its own workflow');
  }
}
const b = { ...base, starts_at: '2026-03-07T16:00:00Z' };
const dayTwo = Date.parse('2026-03-08T15:00:00Z');
check([6, 7, 8, 9, 10].map(d => dayNo(b, 2026, 3, d)), [0, 1, 2, 3, 0], 'the office shows the correct days');
check(dayNo({ ...b, status: 'done', done_at: b.starts_at }, 2026, 3, 8), 0, 'finished early');
check(standsFrom(new Date('2026-03-08T08:00:00Z')).includes('last_day.gte."2026-03-08T08:00:00.000Z"'), true, 'include a job with a short slot that began earlier');
const changed = { type: 'visit_hours', created_at: '2026-02-10T18:30:00Z' };
const shorter = { ...b, job_hours: agreedLength(b.hours, 58, [accepted, changed]) };
check(jobHours(shorter), 3, 'explicit choice of the original slot replaces the quote');
check(visitUnclosed(shorter, dayTwo), true, 'the new duration counts');
check(dayNo(shorter, 2026, 3, 8), 0, 'the shortened job is off the board');
check(agreedLength(3, 58, [changed, { ...accepted, created_at: '2026-02-11T12:00:00Z' }]), 58, 'a later accepted quote counts again');
check(visitPassed({ ...b, starts_at: null }, 0, dayTwo), false, 'no start, no deadline');
check(visitPassed({ starts_at: b.starts_at, hours: null }, 0, dayTwo), true, 'an ordinary slot without a quote lasts one day');
check(visitPassed({ starts_at: b.starts_at, hours: 58 }, 0, dayTwo), false, 'legacy rows retain their own duration');
check(visitPassed({ ...b, starts_at: '2026-03-08T15:00:00Z' }, 0, Date.parse('2026-03-10T07:00:00Z')), false, 'moving the job moves the deadline');
const at = Date.parse(b.starts_at), end = visitEndMs(at, b.hours);
const tech = { visits: [{ id: 'demo-job', at, hours: b.hours, status: b.status }], busy: [], hours: [], until: end + 864e5 };
check(calendarEnd(b.starts_at, jobHours(b)).toISOString(), '2026-03-10T01:00:00.000Z', 'client calendar ends at 6 PM Pacific on day three');
check(calendarEnd(b.starts_at, b.hours).getTime(), end, 'pro calendar keeps just the reserved time');
check(end - at, 3 * 36e5, 'the actual reservation is unchanged');
check(freeAt(tech, end - 36e5, 1), 'visit', 'inside the reserved slot');
check(freeAt(tech, end, 1), 'free', 'the following hour stays free');
check(requestClosing({ ...b, status: 'requested' }, at - 36e5), true, 'unconfirmed requests still expire an hour before arrival');
console.log(checked, 'multiday checks passed');
