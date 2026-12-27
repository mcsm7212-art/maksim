// What a request tells of danger (lib/request-danger.ts): the chosen job, the quick answers and the client's own words. "Any sparks or
// heat? No" is no alarm, "Burst pipe emergency" is one with no word typed. Run from web/: npx tsx tests/unit/request-danger.test.ts
import { JOB_DANGER, jobDanger, worst, type Danger } from '../../lib/job-danger';
import { requestDanger } from '../../lib/request-danger';
import { typedAndAnswered } from '../../lib/request-frame';
import { SERVICES } from '../../lib/catalog';
import { SVC_QUESTIONS } from '../../lib/svc-questions';

let bad = 0, n = 0; const ok = (what: string, good: boolean, got?: unknown) => { n++; if (!good) { bad++; console.log('FAIL', what, got === undefined ? '' : JSON.stringify(got)); } };
const cases: [string | null, string, Danger | null][] = [
  // the question's own words are no alarm; a "Yes" is one
  ['outlet-replacement', 'How many outlets? 1\nAny sparks or heat? No', null], ['outlet-replacement', 'How many outlets? 1\nAny sparks or heat? Yes', 'elec'],
  ['troubleshooting-tripping-breaker-partial-outage', 'What happens? One breaker keeps tripping\nAny burning smell? No', null], ['troubleshooting-tripping-breaker-partial-outage', 'Any burning smell? Yes', 'elec'],
  ['clogged-toilet', 'How many toilets? One\nIs it overflowing? No', null], ['clogged-toilet', 'Is it overflowing? Yes', 'flood'],
  // the job itself
  ['sparking-outlet-or-burning-smell', '', 'elec'], ['sparking-outlet-or-burning-smell', 'Is it happening right now? No, it stopped\nIs the outlet warm or dark? No', 'elec'],
  ['burst-pipe-emergency', '', 'flood'], ['burst-pipe-emergency', 'Is the water shut off? No', 'flood'], ['burst-pipe-emergency', 'Is the water shut off? I do not know where the valve is', 'flood'], ['burst-pipe-emergency', 'Is the water shut off? Yes', null],
  ['gas-leak-detection-and-repair', '', 'gas'], ['gas-leak-detection-and-repair', 'Is the gas shut off? Yes', 'gas'], ['faucet-replacement', '', null], [null, '', null], [null, 'the faucet drips', null],
  // the client's own words, beside answers
  ['outlet-replacement', 'I see sparks when I plug the lamp in\nAny sparks or heat? No', 'elec'], ['faucet-replacement', 'I smell gas in the kitchen\nWhere is the faucet? Kitchen', 'gas'], ['pipe-leak-repair', 'the pipe burst under the sink\nIs the water shut off? Yes', null], ['pipe-leak-repair', 'the pipe burst under the sink\nIs the water shut off? No', 'flood'],
  ['burst-pipe-emergency', 'water runs into the outlet and it sparks\nIs the water shut off? Yes', 'elec'], [null, 'прорыв трубы в ванной', 'flood'], [null, 'разрыв водопроводной трубы', 'flood'],
  // a request with a frame (an estimate request as a message)
  [null, '📋 Estimate request: Outlet replacement\nArea: San Mateo\nThe outlet is loose\nAny sparks or heat? No', null],
];
for (const [job, notes, want] of cases) { const got = requestDanger(job, notes); ok(`${job ?? '(no job)'} / ${notes.replace(/\n/g, ' | ')} → ${want}`, got === want, got); }
ok('worst: gas before fire before water', worst('flood', null, 'elec') === 'elec' && worst('flood', 'gas', 'elec') === 'gas' && worst(null, undefined) === null);
// Every dangerous job is in the list, and every answer that rings stands among the questions as it is written there.
for (const id of Object.keys(JOB_DANGER)) ok(`the job ${id} is in the list`, SERVICES.some((s) => s.id === id));
const rings = Object.entries(SVC_QUESTIONS).flatMap(([, qs]) => qs.flatMap(([q, opts]) => opts.map((o) => `${q} ${o}`))).filter((l) => jobDanger(null, [l]));
ok('seven answers ring', new Set(rings).size === 7, rings);
// No other quick answer rings by its own words any more, whatever the job.
for (const s of SERVICES) for (const [q, opts] of SVC_QUESTIONS[s.id] ?? []) for (const o of opts) { const l = `${q} ${o}`, got = requestDanger(s.id, l), want = jobDanger(s.id, [l]); ok(`${s.id}: ${l}`, got === want, got); }
ok('typed and answered lines apart', JSON.stringify(typedAndAnswered('It drips\nWhere is the faucet? Kitchen\n📞 650 555 0100')) === JSON.stringify({ typed: 'It drips\n📞 650 555 0100', answers: ['Where is the faucet? Kitchen'] }));
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`); process.exit(bad ? 1 : 0);
