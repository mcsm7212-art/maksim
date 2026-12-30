// Run from web/: node tests/offline/registration.cjs. No real sign-ins, emails or database changes.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { renderToStaticMarkup: render } = require('react-dom/server');
let tr, form, mode, fail = false;
const auth = async () => fail ? { error: { status: 400 } } : { data: { user: {} } };
const load = require('./render.cjs')({
  'next/link': 'a', 'next/navigation': { redirect: path => { throw new Error(path); } },
  'next/headers': { cookies: async () => ({ set: (k,v) => { assert.equal(k, 'nf_mode'); mode = v; } }) },
  'next/server': { NextResponse: { redirect: u => u } },
  '@/lib/auth': { getMe: () => null }, '@/lib/read': {}, '@/lib/first-lang': { keepFirstLang: () => {} },
  '@/lib/i18n': { getT: () => tr, getLang: () => tr.lang, titled: () => null },
  '@/lib/supabase/config': { isLive: () => false },
  '@/lib/supabase/server': { supabaseServer: () => ({ auth: { exchangeCodeForSession: auth, verifyOtp: auth }, rpc() {} }) },
  '@/lib/legal-short': {}, '@/lib/lost': {}, './LoginForm': props => { form = props; return null; },
});
const { makeT } = load(resolve('lib/i18n-core.ts'));
const login = load(resolve('app/login/page.tsx')).default;
const { GET } = load(resolve('app/auth/callback/route.ts'));
const { confirmSignIn } = load(resolve('app/auth/confirm/actions.ts'));
const { entryQuery } = load(resolve('app/login/entry.ts'));
const page = async params => render(await login({ searchParams: Promise.resolve(params) }));
const callback = params => GET({ url: 'https://demo.invalid/auth/callback?' + params });
(async () => {
  for (const lang of ['ru','en','es']) {
    tr = makeT(lang);
    const html = await page({});
    assert.equal(form.existingOnly, true);
    const choices = [...html.matchAll(/<a href="\/login\?([^"]+)"[^>]*>(.*?)<\/a>/g)];
    assert.equal(choices.length, 3);
    for (const [i,[,query,row]] of choices.entries()) {
      assert.match(row, /<svg/);
      assert.ok(row.includes(tr(['Client','Independent pro','Company'][i])));
      await page(Object.fromEntries(new URLSearchParams(query.replaceAll('&amp;', '&'))));
      assert.equal(form.existingOnly, false);
      assert.equal(form.entry, ['client','pro','company'][i]);
      assert.equal(form.next, ['/account','/join/pro','/join/company'][i]);
    }
  }
  const office = await page({ next: '/business/team' });
  assert.match(office, /next=%2Faccount&amp;as=client/);
  assert.equal(form.next, '/business/team');
  await page({ as: 'client', next: '//example.org' });
  assert.equal(form.next, '/account');
  for (const [next, as, expected] of [
    ['/search?svc=repair&city=Hayward#name','client','hire'], ['/join/pro?trade=plumbing',undefined,'pro'],
    ['/join/company?trade=plumbing',undefined,'company'], ['/join/pro?invite=demo',undefined,'pro'],
    ['/invite/demo',undefined,undefined], ['/join/by/demo',undefined,'pro'], ['/pro/demo/confirm',undefined,'hire'],
    ['/orders?page=2',undefined,undefined], ['/messages','admin',undefined],
  ]) {
    mode = undefined;
    await page({ next, as });
    assert.equal(form.next, next);
    const query = entryQuery(form.next, form.entry);
    const confirm = await callback(query + '&token_hash=demo&type=email');
    assert.equal(mode, undefined);
    assert.equal(confirm.pathname, '/auth/confirm');
    await assert.rejects(confirmSignIn(undefined, confirm.searchParams), e => e.message === next);
    assert.equal(mode, expected);
    mode = undefined;
    const dest = await callback(query + '&code=demo');
    assert.equal(dest.pathname + dest.search + dest.hash, next);
    assert.equal(mode, expected);
  }
  mode = undefined; fail = true;
  const retry = await callback('next=/account&as=client&code=demo');
  assert.equal(retry.pathname, '/login');
  assert.equal(retry.searchParams.get('as'), 'client');
  assert.equal(mode, undefined);
  console.log('PASS: registration choices in 3 languages, safe returns, invites, both email paths and retries');
})().catch(e => { console.error(e); process.exitCode = 1; });
