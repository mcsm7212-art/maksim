// How a job ended and what may still be said about it (lib/orders.ts), the client's own words of a request apart from the ready-made answers
// (lib/request-frame.ts), the first name of a person in a sentence (lib/shown-name.ts).
//   npx tsx --conditions=react-server tests/unit/order-end.test.ts
import assert from 'node:assert/strict';
import { makeT, type Lang } from '../../lib/i18n-core';
import { cancelStep, doneUntil, lately, orderEnd, orderPhrase, orderSteps, PRESSED } from '../../lib/orders';
import { callBody, estimateBody, notesText, ownWords } from '../../lib/request-frame';
import { firstShown, nameForms } from '../../lib/shown-name';
import { SVC_QUESTIONS } from '../../lib/svc-questions';

let n = 0; const is = (got: unknown, want: unknown, words: string) => { assert.deepEqual(got, want, words); n++; };
const st = (payload: object) => ({ type: 'status', payload: { status: 'cancelled', ...payload } });

// how it ended: the last step that closed it says so
is(orderEnd('done', [st({ undone: true })]), null, 'done after all: it did not end otherwise');
is(orderEnd('cancelled', [st({ undone: true })]), 'undone', 'a started job closed as not done');
is(orderEnd('cancelled', [st({ missed: true })]), 'missed', 'a visit that did not take place');
is(orderEnd('cancelled', [st({ declined: true })]), 'declined', 'a request declined');
is(orderEnd('cancelled', [st({ undone: true, stopped: true })]), 'stopped', 'NovaFides stopped the page: that comes first');
is(orderEnd('cancelled', [st({})]), null, 'simply cancelled');
is(orderEnd('cancelled', [{ type: 'expired' }]), 'expired', 'nobody confirmed it');
is(orderPhrase({ status: 'cancelled', hours: null, end: 'undone' }, 'client').text, 'The work was not done', 'the phrase of it');

// the client's last word: 30 days
const now = Date.UTC(2026, 11, 26, 9), day = 864e5, at = (d: number) => new Date(now - d * day).toISOString();
const job = { client_id: 'c', pro_id: 'p', starts_at: at(2) }, by = (who: string | null, d: number) => ({ actor_id: who, created_at: at(d) });
is(doneUntil(job, 'undone', by('p', 0), now), at(-30), 'closed today: a month from now');
is(doneUntil(job, 'undone', by('p', 29.9), now) !== null, true, 'nearly a month later'); is(doneUntil(job, 'undone', by('p', 30), now), null, 'a month later it is over');
is([doneUntil(job, 'missed', by('p', 1), now), doneUntil(job, 'missed', by('boss', 1), now)], [at(-29), at(-29)], 'closed as a visit that did not take place, by the pro or the office');
is([doneUntil(job, 'missed', by('c', 1), now), doneUntil(job, null, by('c', 1), now)], [null, null], 'the client closed it: nobody to contradict');
is([doneUntil(job, null, by('p', 1), now), doneUntil(job, null, by('p', 2), now), doneUntil(job, null, by('p', 2.1), now)], [at(-29), at(-28), null], 'cancelled after its hour, at its hour, before it');
is([doneUntil({ ...job, starts_at: null }, null, by('p', 1), now), doneUntil({ ...job, pro_id: null }, 'missed', by('boss', 1), now)], [null, null], 'no hour, no pro');
is([doneUntil(job, 'declined', by('p', 1), now), doneUntil(job, 'stopped', by(null, 1), now), doneUntil(job, 'expired', null, now), doneUntil(job, 'undone', { actor_id: 'p' }, now)], [null, null, null, null], 'declined, stopped, not confirmed, a day nobody knows');
is(cancelStep([{ ...st({ missed: true }), actor_id: 'p' }, { type: 'client_confirmed', actor_id: 'c' }])?.actor_id, 'p', 'the step that closed it');
is([lately(at(1), now), lately(at(29.9), now), lately(at(30), now), lately(null, now)], [true, true, false, false], 'a new chat after a job');
is([PRESSED.indexOf('done') > PRESSED.indexOf('in_progress'), PRESSED.indexOf('in_progress') > PRESSED.indexOf('on_the_way'), PRESSED.includes('cancelled')], [true, true, false], 'the steps in their order');

// the words of a request for the form that asks again
const [q1, o1] = SVC_QUESTIONS['faucet-replacement'][0], [q2, o2] = SVC_QUESTIONS['faucet-replacement'][1]; const a1 = `${q1} ${o1[0]}`, a2 = `${q2} ${o2[1]}`;
is(ownWords(`The tap drips.\nSince Monday.\n${a1}\n${a2}`), { words: 'The tap drips.\nSince Monday.', qa: `${a1}\n${a2}` }, 'words and answers');
is(ownWords(`The tap drips.\n${a1}\n📞 (650) 555-0100`), { words: 'The tap drips.', qa: a1 }, 'the phone has a field of its own');
is(ownWords(`${a1}\n${a2}`), { words: '', qa: `${a1}\n${a2}` }, 'only answers'); is(ownWords('Only words'), { words: 'Only words', qa: '' }, 'only words'); is(ownWords(''), { words: '', qa: '' }, 'nothing');
is(ownWords(`${a1}\nbut it moved since`), { words: `${a1}\nbut it moved since`, qa: '' }, 'an answer in the middle of the words was typed by the client');
is(ownWords(estimateBody({ svc: null, area: 'Oakland', words: 'x' })), { words: '', qa: '' }, 'a request with a frame is no form'); is(ownWords(callBody({ phone: '1', when: [], part: 'any time', problem: 'y' })), { words: '', qa: '' }, 'nor a call-back');
is(notesText(ownWords(`The tap drips.\n${a1}`).qa, makeT('ru'), 'ru') !== a1, true, 'an answer reads in the reader’s language');

// a finished order whose client closed the account waits for nobody's word
is([true, false].map((gone) => { const x = orderSteps({ status: 'done', hours: null, client_name: gone ? 'Former client' : 'Ken T.' }, false); return [x.steps.length, x.at]; }), [[3, 3], [4, 3]], 'the steps end at "Work done"');
is(orderSteps({ status: 'done', hours: null, client_name: 'Former client', client_confirmed_at: '2026-12-01' }, true).steps.length, 5, 'a confirmation that was given stays');

// a first name, and the site's own words where a name would be
const t = (l: Lang) => makeT(l);
is([firstShown('Dana Lee', t('ru'), 'ru'), firstShown(' Ken ', t('en')), firstShown('', t('es'), 'es'), firstShown(null, t('en'))], ['Dana', 'Ken', '', ''], 'a first name');
is([firstShown('Former client', t('en')), firstShown('Former client', t('es')), firstShown('Former client', t('ru'))], ['Former client', t('es')('Former client'), t('ru')('Former client')], 'whole, in the reader’s language');
is(firstShown('Former client', t('es'), 'es').startsWith('un '), true, 'inside a Spanish sentence'); is(nameForms(`Отзыв от ${firstShown('Former client', t('ru'), 'ru')}`, 'ru'), 'Отзыв от бывшего клиента', 'inside a Russian one');
is([nameForms('о проблеме по заказу с клиентом бывший клиент.', 'ru'), nameForms('ваш заказ от клиента участник NovaFides открыт', 'ru'), nameForms('по заказу с клиентом Cora W.', 'ru')], ['О проблеме по заказу с бывшим клиентом.', 'Ваш заказ от участника NovaFides открыт', 'По заказу с клиентом Cora W.'], 'the word "client" stands once');
console.log(`order-end: ${n} passed`);
