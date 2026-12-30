// Run from web/: node tests/offline/return-lists.cjs. Simulate expiration on an older list, then sign-in.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
class Redirect extends Error {}
let me;
const translate = (s) => s;
const load = require('./render.cjs')({
  'next/link': 'a',
  '@/lib/mode': { otherRole: async () => false },
  'next/navigation': { redirect(href) { throw new Redirect(href); } },
  '@/lib/supabase/config': { isLive: () => true },
  '@/lib/auth': { getMe: async () => me },
  '@/lib/i18n': { getLang: async () => 'en', getT: async () => translate, titled: () => async () => ({}) },
  '@/lib/i18n-core': { makeT: () => translate },
}, (file) => /\/lib\/(more|safe-path)$/.test(file) ? undefined : {});
async function follow(path, params) {
  const page = load(resolve('app' + path + '/page.tsx')).default;
  try {
    await page({ searchParams: Promise.resolve(params) });
    assert.fail('No redirect from ' + path);
  } catch (err) {
    if (!(err instanceof Redirect)) throw err;
    return new URL(err.message, 'https://demo.invalid');
  }
}
async function check(path, params, expected) {
  me = null;
  const login = await follow(path, params);
  assert.equal(login.pathname, '/login');
  assert.deepEqual([...login.searchParams.keys()], ['next']);
  me = {};
  const next = await follow('/login', Object.fromEntries(login.searchParams));
  assert.equal(next.pathname, path);
  assert.deepEqual(Object.fromEntries(next.searchParams), expected, path + ' ' + JSON.stringify(params));
}
(async () => {
  await check('/orders', { page: '2', saved: '1' }, { page: '2' });
  await check('/orders', { page: '-1' }, {});
  await check('/orders', { page: '2000' }, { page: '1000' });
  for (const path of ['/account/invoices', '/business/invoices']) {
    await check(path, { d: '200', p: '300', v: '400', ok: '1' }, { d: '200', p: '300', v: '400' });
    await check(path, { p: '9999', v: 'abc', d: '100' }, { p: '1000' });
    await check(path, {}, {});
  }
  const cursor = { before: '2026-06-25T09:18:02.654321+00:00', bid: '123456789012345678' };
  await check('/account/notifications', { ...cursor, gone: '1' }, cursor);
  await check('/account/notifications', { before: cursor.before }, {});
  await check('/account/notifications', { before: 'old', bid: '25' }, {});
  console.log('PASS: 12 sign-in return checks for orders, invoices and older notifications');
})().catch((err) => { console.error(err); process.exitCode = 1; });
