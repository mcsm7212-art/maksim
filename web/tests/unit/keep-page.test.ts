// A refresh of the open page that fails changes nothing (lib/keep-page.ts): no signal, a site that is not there, a page that fails for a
// moment; after a while the page says from when it is. An answer that breaks off in the middle is no answer, also to a press and to another
// page that is opened. Everything else goes through untouched. Run: npx tsx tests/unit/keep-page.test.ts
import assert from 'node:assert/strict';
import { buildOf, keepPage, MISSED, pageFailed } from '../../lib/keep-page';

const enc = new TextEncoder(), b = (s: string) => enc.encode(s);
const hex = (s: string) => enc.encode(s).length.toString(16);
const GOOD = ':N1.5\n1:"$Sreact.fragment"\n2:I[45,["1"],"default"]\n0:{"b":"bld1","f":[["",{},"$2"]],"S":false}\n3:["$","p",null,{"children":"Hello"}]\n';
assert.equal(pageFailed(b(GOOD)), false, 'a good page');
assert.equal(pageFailed(b(GOOD + '4:E{"digest":"281474"}\n')), true, 'a row of a failure');
assert.equal(pageFailed(b(GOOD + '4:E{"digest":"NEXT_REDIRECT;replace;/login;307;"}\n')), false, 'a redirect is an answer');
assert.equal(pageFailed(b(GOOD + '4:E{"digest":"NEXT_HTTP_ERROR_FALLBACK;404"}\n')), false, 'so is "not found"');
const words = 'Привет\n9:E{"digest":"77"}\n'; // somebody's long message that looks like a row
assert.equal(pageFailed(b(`${GOOD}5:T${hex(words)},${words}6:["$","p",null,{}]\n`)), false, 'nobody’s words pass for a row');
assert.equal(pageFailed(b(`${GOOD}5:T${hex(words)},${words}6:E{"digest":"5"}\n`)), true, 'and the rows after them are read');
assert.equal(pageFailed(b(GOOD.slice(0, 30))), false); assert.equal(pageFailed(b('')), false); assert.equal(pageFailed(b('5:Txyz')), false);

// The build of the page: its row 0 stands alone in a script, or after others (between them an escaped line break)
const push = (rows: string) => `self.__next_f.push([1,${JSON.stringify(rows)}])`;
assert.equal(buildOf(push('0:{"P":null,"b":"bld-1_x","p":""}\n')), 'bld-1_x', 'alone in its script');
assert.equal(buildOf(push('1:"$Sreact.fragment"\n2:I[45,["1"],"default"]\n0:{"P":null,"b":"bld2","p":""}\n')), 'bld2', 'after other rows');
assert.equal(buildOf(GOOD), 'bld1', 'in an answer'); assert.equal(buildOf('var x=1'), undefined); assert.equal(buildOf(push('10:{"b":"no"}\n')), undefined, 'not of another row');

let now = 1e12; Date.now = () => now;
let due: { f: () => void; ms: number } | undefined; const g = globalThis as unknown as Record<string, unknown>;
g.setTimeout = (f: () => void, ms: number) => { due = { f, ms }; return 1; }; g.clearTimeout = () => { due = undefined; };
/** The next try, when it is due. */
const wait = () => { const d = due!; due = undefined; now += d.ms; d.f(); };
const listeners: Record<string, () => void> = {}; let asked = 0, busy = false; const said: (number | null)[] = []; let next: () => Promise<Response> = async () => new Response('');
const hears = { addEventListener: (k: string, f: () => void) => { listeners[k] = f; }, removeEventListener: (k: string) => { delete listeners[k]; } };
g.window = { fetch: () => next(), ...hears }; g.location = { pathname: '/orders/1', search: '' };
g.document = { visibilityState: 'visible', scripts: [{ textContent: 'var x=1' }, { textContent: push('0:{"P":null,"b":"bld1","p":""}') }], querySelector: () => (busy ? {} : null), ...hears };
const w = g.window as { fetch: typeof fetch }, doc = g.document as { visibilityState: string }, where = g.location as { pathname: string };
const before = w.fetch; const kept = keepPage(() => { asked++; }, (since) => { said.push(since); });
const tree = (mark: string | null) => encodeURIComponent(JSON.stringify(['', { children: [['id', '1', 'd'], {}] }, null, mark])); const refresh = { headers: { RSC: '1', 'Next-Router-State-Tree': tree('refetch') } };
const FLIGHT = { headers: { 'content-type': 'text/x-component' } }, same = '0:{"b":"bld1","f":[],"S":false}\n';
const says = async (init?: RequestInit) => (await w.fetch('/orders/1?_rsc=a', init)).text();
const good = async () => new Response(GOOD, FLIGHT), dead = async () => { throw new TypeError('Failed to fetch'); };

(async () => {
  const opened = now; next = dead;
  assert.equal(await says(refresh), same, 'no signal: nothing changes');
  await assert.rejects(says({ headers: { RSC: '1', 'Next-Router-State-Tree': tree(null) } }), 'another page is left to the browser');
  await assert.rejects(says({ method: 'POST', headers: refresh.headers }), 'a press says itself that it did not go');
  const stop = new AbortController(); stop.abort(); await assert.rejects(says({ ...refresh, signal: stop.signal }), 'the page is being left');
  next = async () => ({ status: 200, ok: true, headers: new Headers(), arrayBuffer: async () => { throw new TypeError('network error'); } }) as unknown as Response;
  assert.equal(await says(refresh), same, 'cut in the middle of the answer');
  await assert.rejects(says({ method: 'POST', headers: { 'Next-Action': 'x' } }), 'the answer of a press, cut in the middle, is no answer'); await assert.rejects(says({ headers: { RSC: '1', 'Next-Router-State-Tree': tree(null) } }), 'nor is that of another page');
  const other = await next(); assert.equal(await w.fetch('/api/x').then((x) => x.status), other.status, 'a plain question goes through untouched');
  next = async () => new Response('Bad gateway', { status: 502 }); assert.equal(await says(refresh), same, 'the site is not there');
  assert.deepEqual(said, [], 'a hiccup is not spoken of');
  now += 46e3; assert.equal(await says(refresh), same); assert.deepEqual(said, [opened], 'after 45 seconds the page says from when it is');
  next = async () => { const r = new Response(GOOD, FLIGHT); Object.defineProperties(r, { url: { value: 'https://x/login?next=1&_rsc=a' }, redirected: { value: true } }); return r; };
  const r = await w.fetch('/orders/1', refresh); assert.deepEqual([r.url, r.redirected, r.status, r.headers.get('content-type'), await r.text()], ['https://x/login?next=1&_rsc=a', true, 200, 'text/x-component', GOOD], 'a good answer goes through as it is');
  assert.deepEqual(said, [opened, null], 'and the page is renewed'); assert.equal(due, undefined, 'nothing is asked any more');

  // A page that fails on and on: kept for five minutes, then it says so itself.
  const BROKEN = `${GOOD}4:E{"digest":"281474"}\n`, from = now; next = async () => new Response(BROKEN, FLIGHT); said.length = 0;
  for (let i = 0; i < 6; i++) assert.equal(await says(refresh), same, `the page failed ${i + 1} times`);
  now = from + 299e3; assert.equal(await says(refresh), same); now = from + 301e3; assert.equal(await says(refresh), BROKEN, 'a page that fails on and on says so');
  assert.deepEqual(said, [from], 'until then the page says from when it is'); next = good; await says(refresh); assert.equal(said.at(-1), null);

  // It asks again by itself: sooner, then later; not while a press is on its way, and not in a hidden tab.
  next = dead; await says(refresh); asked = 0; assert.equal(due!.ms, 3000); wait(); assert.equal(asked, 1);
  await says(refresh); assert.equal(due!.ms, 6000); busy = true; wait(); assert.equal(asked, 1, 'a press is on its way'); assert.equal(due!.ms, 5000); busy = false; wait(); assert.equal(asked, 2);
  await says(refresh); listeners.input(); wait(); assert.equal(asked, 2, 'something is being typed'); now += 121e3; wait(); assert.equal(asked, 3);
  await says(refresh); doc.visibilityState = 'hidden'; wait(); assert.equal(asked, 3, 'nobody looks at it'); assert.equal(due, undefined);
  doc.visibilityState = 'visible'; listeners.visibilitychange(); assert.equal(due!.ms, 1500, 'in sight again'); wait(); assert.equal(asked, 4);
  await says(refresh); listeners.online(); assert.equal(due!.ms, 0, 'the signal is back'); next = good; wait(); assert.equal(asked, 5); await says(refresh); assert.equal(due, undefined);
  listeners.online(); assert.equal(due, undefined, 'a page that is up to date is left alone');

  // Come back to an old page without a signal: AutoRefresh does not ask, and the page says at the second miss from when it is.
  const old = now; said.length = 0; now += 3600e3; listeners[MISSED](); assert.deepEqual(said, []); wait(); next = dead; await says(refresh); assert.deepEqual(said, [old], 'an old page says so sooner');
  // Another page: from the site it is of now; from the router's memory nobody knows from when.
  next = good; await says({ headers: { RSC: '1', 'Next-Router-State-Tree': tree(null) } }); await Promise.resolve(); const seen = now; now += 50; where.pathname = '/orders/2'; kept.opened(); assert.deepEqual(said, [old, null]);
  next = dead; await says(refresh); now += 46e3; await says(refresh); assert.equal(said.at(-1), seen, 'from the moment the router got it');
  where.pathname = '/orders/1'; kept.opened(); await says(refresh); now += 46e3; await says(refresh); assert.equal(said.at(-1), 0, 'back to the page of before');
  // A press that drew the page again renews it as well.
  next = async () => new Response('0:{}', { headers: { 'x-action-revalidated': '[[],1,0]' } }); await says({ method: 'POST', headers: { 'Next-Action': 'x', 'Next-Router-State-Tree': tree(null) } }); await Promise.resolve();
  assert.equal(said.at(-1), null); const pressed = now; next = dead; await says(refresh); now += 46e3; await says(refresh); assert.equal(said.at(-1), pressed);
  // So does one that leads to another page (its answer, a 303, brings that page), and an answer without a body goes through.
  next = async () => new Response(GOOD, { status: 303, headers: { 'x-action-redirect': '/orders/3;push' } }); const led = await w.fetch('/orders/1', { method: 'POST', headers: { 'Next-Action': 'x' } }); assert.deepEqual([led.status, await led.text()], [303, GOOD]);
  const then = now; now += 20; where.pathname = '/orders/3'; kept.opened(); next = dead; await says(refresh); now += 46e3; await says(refresh); assert.equal(said.at(-1), then, 'the page a press led to is from the press');
  next = async () => new Response(null, { status: 204 }); assert.equal((await w.fetch('/x', { method: 'POST', headers: { 'Next-Action': 'x' } })).status, 204);

  kept.stop(); assert.equal(w.fetch, before); assert.deepEqual(listeners, {});
  console.log('keep-page: all passed');
})();
