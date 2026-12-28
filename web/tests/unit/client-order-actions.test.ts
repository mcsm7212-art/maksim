// npx tsx --conditions=react-server tests/unit/client-order-actions.test.ts
import assert from 'node:assert/strict';
import { makeT } from '../../lib/i18n-core';
import { clientActs, quoteOnly } from '../../lib/order-filters';
import { clientOrderStep, clientResultDue, inviteDayOpen, orderPhrase, swapWaiting, visitUnclosed, worksAtCompany } from '../../lib/orders';

let n = 0;
const check = (got: unknown, want: unknown, why: string) => { assert.deepEqual(got, want, why); n++; };
const base = { id: 'demo', status: 'in_progress', hours: 3, job_hours: 58 };
for (const [starts_at, due] of [
  ['2026-03-07T16:00:00Z', '2026-03-11T07:00:00Z'],
  ['2026-10-31T15:00:00Z', '2026-11-04T08:00:00Z'],
  ['2026-12-30T16:00:00Z', '2027-01-03T08:00:00Z'],
]) {
  const b = { ...base, starts_at }, now = Date.parse(due);
  check(orderPhrase(b, 'client', now - 1).tone, 'ok', 'one full Pacific day to report the result');
  check(clientOrderStep(b, false, now - 1), null, 'no premature button');
  check(clientResultDue(b, now), true, 'the client can now confirm a job still marked started');
  check(orderPhrase(b, 'client', now).tone, 'act', 'Needs your action, matching the detail page');
  check(clientOrderStep(b, false, now)?.href, '/orders/demo#how', 'link to outcome');
  check(visitUnclosed(b, now), false, 'a started job cannot become a missed visit');
  for (const role of ['office', 'pro'] as const) check(orderPhrase(b, role, now).text, 'Work in progress', 'no change to the work side');
  for (const status of ['confirmed', 'on_the_way']) {
    const visit = { ...b, status };
    check(clientOrderStep(visit, false, now - 1), null, 'no early result action');
    check(clientOrderStep(visit, true, now - 1)?.href, '/orders/demo#quote', 'a pending quote is still actionable during the wait');
    check(clientOrderStep(visit, false, now)?.href, '/orders/demo#how', 'same deadline as a started job');
  }
}
const now = Date.parse('2027-01-03T08:00:00Z');
const proposal = { ...base, status: 'requested', starts_at: '2027-01-03T09:00:00Z', swap_proposed_pro: 'demo-tech' };
check(orderPhrase(proposal, 'client', now - 1).tone, 'act', 'the office needs consent');
check(orderPhrase(proposal, 'pro', now - 1).text, 'Confirm the visit', 'the proposed technician is a client decision');
check(clientOrderStep(proposal, true, now - 1)?.href, '/orders/demo#technician-change', 'decision before quote');
check(clientOrderStep(proposal, false, now), null, 'one hour left, proposal closed');
check(clientOrderStep(proposal, true, now)?.href, '/orders/demo#quote', 'closed proposal no longer hides a quote');
check(clientOrderStep({ ...proposal, status: 'needs_time', starts_at: null }, false, now)?.href, '/orders/demo#technician-change', 'review a change before picking a time');
check(clientOrderStep({ ...proposal, status: 'needs_time', swap_proposed_pro: null }, false, now)?.label, 'Pick a time', 'then choose a time');
check(clientOrderStep({ ...proposal, status: 'confirmed' }, false, now)?.href, '/orders/demo#technician-change', 'an already confirmed visit can have a proposal');
check(clientOrderStep({ ...proposal, status: 'done' }, false, now)?.href, '/orders/demo#rate', 'normal confirmation when the pro already marked it done');
for (const status of ['on_the_way', 'in_progress', 'done', 'cancelled']) check(swapWaiting({ ...proposal, status }, now - 1), false, 'no stale proposal after ' + status);
for (const lang of ['ru', 'es'] as const) for (const key of ['Review technician change', 'The office proposed another technician', 'Is the work finished?']) {
  check(makeT(lang)(key) !== key, true, lang + ' uses a translated action');
}
const cut = new Date(now), counted = clientActs(cut), [noResult, noSwap] = quoteOnly(cut);
check(counted.includes('status.in.(confirmed,on_the_way,in_progress),last_day.lt.2027-01-02T08:00:00.000Z'), true, 'badge includes late started jobs');
check(noResult.includes('last_day.gte.2027-01-02T08:00:00.000Z') && !noResult.includes('in_progress'), true, 'a quote on such a job adds no duplicate');
check(counted.includes('swap_proposed_pro.not.is.null') && counted.includes('starts_at.gt.2027-01-03T09:00:00.000Z'), true, 'badge counts open proposals');
check(noSwap.includes('swap_proposed_pro.is.null') && noSwap.includes('starts_at.lte.2027-01-03T09:00:00.000Z'), true, 'a quote counts separately only if no proposal waits');
check(worksAtCompany({ companies: [{ id: 'demo-co' }] }, 'demo-co'), true, 'a manager cannot rebook or rate their own team');
check(worksAtCompany({ companies: [], pro: { company_id: 'demo-co' } }, 'demo-co'), true, 'a technician cannot rate their team');
check(worksAtCompany({ companies: [{ id: 'demo-co' }] }, 'other'), false, 'another company is unaffected');
check(worksAtCompany({ companies: [] }, null), false, 'an independent pro can still be rated');
check(inviteDayOpen('2026-12-30T16:00:00Z', Date.parse('2026-12-31T07:59:59Z')), true, 'first Pacific day is still open');
check(inviteDayOpen('2026-12-30T16:00:00Z', Date.parse('2026-12-31T08:00:00Z')), false, 'no unusable helper link on day two');
check(inviteDayOpen(null, now), false, 'no helper before choosing a day');
console.log(n, 'client order action checks passed');
