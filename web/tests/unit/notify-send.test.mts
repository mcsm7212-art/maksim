// How an email is handed to the mail service: the key really goes with the request, and each answer of the service is
// passed on to the database as it should be (Codex Part 6 review 14). The service is a stand-in: nothing is sent.
// Run from web/:  node --experimental-strip-types tests/unit/notify-send.test.mts
import { deliver, mailKey } from '../../lib/notify-send.ts';

let fail = 0;
const ok = (cond: unknown, what: string) => { if (!cond) { fail++; console.log('FAIL', what); } else console.log('ok  ', what); };

// the key: the notes, in any order; never the words or the address (each note is one person's: an email sent again
// after the person changed their address keeps its key, Codex Part 6 review 16)
const k = mailKey([7, 3]);
ok(/^nf-[0-9a-f]{48}$/.test(k ?? ''), 'the key is nf- and 48 hex digits');
ok(k === mailKey([3, 7, 7]) && k === mailKey(['7', 3]), 'the same notes give the same key, in any order');
ok(k !== mailKey([3]), 'other notes give another key');
ok(mailKey([]) === null && mailKey(undefined) === null && mailKey(['x', -1, 1.5]) === null, 'no notes, no key');

type Call = { url: string; init: RequestInit };
// a stand-in for the mail service: answers in turn, and keeps each request
function service(...answers: (number | [number, unknown] | 'down')[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const a = answers.shift() ?? 200;
    if (a === 'down') throw new TypeError('fetch failed');
    const [status, body] = Array.isArray(a) ? a : [a, {}];
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];
const mail = { from: 'NovaFides <notify@novafides.pro>', to: ['ann@example.com'], subject: 'Hi', text: 'Hi', html: '<p>Hi</p>' };

{
  const s = service(200);
  const d = await deliver(mail, k, 'test-key', s.f);
  ok(d.status === 200 && !d.already, 'an email the service took: 200');
  ok(s.calls.length === 1 && s.calls[0].url === 'https://api.resend.com/emails' && s.calls[0].init.method === 'POST', 'one request to the mail service');
  ok(header(s.calls[0], 'Idempotency-Key') === k, 'the key goes with the request');
  ok(header(s.calls[0], 'Authorization') === 'Bearer test-key', 'with the service key');
  ok(s.calls[0].init.body === JSON.stringify(mail), 'the email goes as written');
}
{
  const s = service(200);
  await deliver(mail, null, 'test-key', s.f);
  ok(header(s.calls[0], 'Idempotency-Key') === undefined, 'no notes: no key header');
}
for (const st of [504, 524]) {
  const s = service(st);
  ok((await deliver(mail, k, 'test-key', s.f)).status === 504, `the service's gateway gave up (${st}): 504, not sent again`);
}
{
  const s = service('down');
  ok((await deliver(mail, k, 'test-key', s.f)).status === 504, 'no answer at all (the line broke or timed out): 504');
}
for (const st of [500, 502, 503, 429, 422]) {
  const s = service(st);
  ok((await deliver(mail, k, 'test-key', s.f)).status === 502, `an answer with an error (${st}): 502, sent again`);
}
{
  const s = service([400, { name: 'invalid_idempotency_key' }], 200);
  const d = await deliver(mail, k, 'test-key', s.f);
  ok(d.status === 200 && s.calls.length === 2 && header(s.calls[1], 'Idempotency-Key') === undefined,
    'a key the service does not take: sent again without it');
}
for (const second of [500, 502, 503, 'down'] as const) {
  // without a key the service cannot drop a second copy: an unclear answer is not sent again (Codex Part 6 review 15)
  const s = service([400, { name: 'invalid_idempotency_key' }], second);
  const d = await deliver(mail, k, 'test-key', s.f);
  ok(d.status === 504 && s.calls.length === 2, `sent without the key and answered ${second}: 504, not sent again`);
}
for (const second of [[429, { name: 'rate_limit_exceeded' }], [422, { name: 'validation_error' }]] as [number, unknown][]) {
  // a clear refusal sent nothing: the database may send it again (Codex Part 6 review 16)
  const s = service([400, { name: 'invalid_idempotency_key' }], second);
  const d = await deliver(mail, k, 'test-key', s.f);
  ok(d.status === 502 && d.detail === second[0] && s.calls.length === 2, `sent without the key and refused (${second[0]}): 502, sent again later`);
}
{
  const s = service([400, { name: 'validation_error' }]);
  ok((await deliver(mail, k, 'test-key', s.f)).status === 502 && s.calls.length === 1, 'another 400: 502, not sent again at once');
}
{
  const s = service([409, { name: 'invalid_idempotent_request' }]);
  const d = await deliver(mail, k, 'test-key', s.f);
  ok(d.status === 200 && d.already === true, 'the key was used before with other words: it went out then, 200');
}
{
  const s = service([409, { name: 'concurrent_idempotent_requests' }]);
  ok((await deliver(mail, k, 'test-key', s.f)).status === 502, 'the first request with the key is still running: 502, sent again later with the same key');
}
{
  // a service that never answers: the wait ends within the time given
  const f = ((_: string, init: RequestInit) => new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch;
  // (the service's own wait does not keep node running, as a server would be: this timer does)
  const alive = setTimeout(() => {}, 5000);
  const t0 = Date.now(); const d = await deliver(mail, k, 'test-key', f, 300);
  clearTimeout(alive);
  ok(d.status === 504 && Date.now() - t0 < 2000, 'a service that never answers: 504 when the wait is over');
}
{
  // one wait for both tries: a slow "key not taken" and a second try that never answers end with the time given
  // (Codex Part 6 review 15)
  let n = 0;
  const f = ((_: string, init: RequestInit) => new Promise((res, rej) => {
    init.signal?.addEventListener('abort', () => rej(new Error('aborted')));
    if (n++ === 0) setTimeout(() => res(new Response(JSON.stringify({ name: 'invalid_idempotency_key' }), { status: 400 })), 230);
  })) as unknown as typeof fetch;
  const alive = setTimeout(() => {}, 5000);
  const t0 = Date.now(); const d = await deliver(mail, k, 'test-key', f, 300); const took = Date.now() - t0;
  clearTimeout(alive);
  ok(d.status === 504 && n === 2 && took < 450, `both tries share the wait: done in ${took} ms of 300`);
}
console.log(fail ? `${fail} FAILED` : 'all passed');
process.exit(fail ? 1 : 0);
