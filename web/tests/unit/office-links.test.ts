// npx tsx --conditions=react-server tests/unit/office-links.test.ts
import assert from 'node:assert/strict';
import { extraOfficeJobs, officeTarget, timing } from '../../lib/office-day';
import { officeWaits } from '../../lib/order-filters';

let n = 0;
const check = (got: unknown, want: unknown, why: string) => { assert.deepEqual(got, want, why); n++; };
const id = 'd00d0000-4111-4000-8000-000000000051';
const recent = new Set(Array.from({ length: 50 }, (_, i) => 'demo-' + i));
check(officeTarget(id.toUpperCase()), id, 'use the ID as stored on the job card');
for (const bad of [undefined, null, '', 'abc', '-'.repeat(36), [id], id + ',' + id]) check(officeTarget(bad), null, 'ignore malformed link');
check(extraOfficeJobs(recent, [], officeTarget(id)), [id], 'open the 51st order even without an office request');
check(extraOfficeJobs(recent, [{ booking_id: 'demo-4' }, { booking_id: id }], id), [id], 'fetch the target only once');
check(extraOfficeJobs(recent, [{ booking_id: 'demo-4' }, { booking_id: 'other' }], id), ['other', id], 'keep other requests');
check(extraOfficeJobs(recent, [], null), [], 'normal page makes no extra query');
check(extraOfficeJobs(new Set([id]), [], id), [], 'an already loaded target makes no extra query');
const now = new Date('2026-12-28T19:00:00Z'), starts_at = '2026-12-28T20:00:00.000Z';
const job = { status: 'requested', starts_at, hours: null, pro_id: 'demo' };
check(timing(job, now.getTime() - 1).closed, false, 'still confirmable');
check(timing(job, now.getTime()).closed, true, 'one hour left, no confirmation');
check(officeWaits(now).includes('or(starts_at.is.null,starts_at.gt.' + starts_at + ')'), true, 'office badge uses the confirmation deadline too');
console.log(n, 'office link and deadline checks passed');
