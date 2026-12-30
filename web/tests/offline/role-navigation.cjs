// From web/: node tests/offline/role-navigation.cjs. Use the real menu, account, settings and contact pages.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { createElement: h } = require('react');
const { renderToStaticMarkup: render } = require('react-dom/server');
const renderer = require('./render.cjs');
const client = { id: 'demo', name: 'Demo', role: 'client', pro: null, companies: [] };
const pro = { ...client, role: 'pro', pro: { id: 'demo', slug: 'demo', status: 'verified' } };
const office = { ...client, companies: [{ id: 'demo-office', role: 'manager', name: 'Demo team' }] };
let me = null, hire = false, path = '/', tr;
const tables = new Set();
const db = { from(table) {
  tables.add(table);
  const record = table === 'pros' ? { colleague_chat: 'contacts', status: 'verified', trade: 'plumbing' }
    : table === 'profiles' ? { phone: '555-0100' } : [];
  const result = { data: record, count: 3 };
  const query = new Proxy({}, { get: (_, name) => name === 'then' ? fn => Promise.resolve(fn(result)) : () => query });
  return query;
}, rpc: async name => ({ data: name === 'blocked_people' ? [] : 1 }) };
const none = () => null;
const children = ({ children }) => children;
const current = () => tr;
const login = { getMe: async () => me };
const load = renderer({
  'server-only': {}, 'next/link': 'a',
  'next/navigation': { usePathname: () => path, useRouter: () => ({}), useSearchParams: () => new URLSearchParams(), redirect: href => { throw Error(href); } },
  'next/headers': { cookies: async () => ({ get: name => name === 'nf_mode' && hire ? { value: 'hire' } : undefined }) },
  '@/lib/auth': login, '@/lib/supabase/config': { isLive: () => true }, '@/lib/supabase/server': { supabaseServer: async () => db },
  '@/lib/i18n': { getT: current, getLang: () => tr.lang, titled: none },
  './I18n': { useT: current, useLang: () => tr.lang }, '@/lib/theme': { getThemeChoice: () => 'light' },
  '@/lib/site-state': { siteState: () => ({ show: { questions: true, online: true, companies: true, feed: true } }) },
  '@/lib/unread': { inboxBadge: () => 2, unread: () => ({ any: 9, msgs: 2 }) }, '@/app/admin/data': { adminWaitingCount: async () => 4 },
  './RouteMemory': none, './NavProgress': none, './SignOut': ({icon, label}) => h('button', {}, icon, label),
  '@/components/SignOut': none, './actions': {}, '../actions': {}, '@/app/friends/actions': {}, '@/app/account/actions': {},
  '@/components/ActionForm': children, '@/components/Press': children, './Press': children, '@/components/SubmitButton': 'button',
  '@/lib/money-view': { moneyHidden: () => false }, '@/lib/vision': { visionEnabled: () => false },
  '@/lib/order-count': { clientActCount: () => 2 }, '@/lib/calendar-sync': { syncBusyLater: none },
  '@/lib/areas': {}, '@/lib/catalog': { SERVICES: [] }, '@/lib/orders': {}, '@/lib/photo-info': {}, '@/lib/photos': {},
  '@/lib/time': { todayWords: () => 'Today', pacificToday: () => '2026-01-01', clockText: String },
  '@/lib/license-of': { licenseOf: () => ({}) }, '@/lib/pro-price': { minBars: () => false }, '@/lib/shown-name': {},
  '@/components/ProDesk': { __esModule: true, default: none, DeskTop: none, DeskStats: none },
}, (_, name) => /^@\/components\/(PhotoPicker|PhotoDetailsForm|PhotoCopies|ProToday|ProChecks|NotesBox|StartHere|Begun|DeleteLater)$/.test(name) ? none : undefined);
const { makeT } = load(resolve('lib/i18n-core.ts'));
const { navKind } = load(resolve('lib/mode.ts'));
const component = name => load(resolve(name + '.tsx')).default;
const Header = component('components/Header'), Bottom = component('components/BottomNav');
const Settings = component('app/account/settings/page'), Contact = component('app/account/contact/page'), Account = component('app/account/page');
const props = { searchParams: Promise.resolve({}) };
const links = html => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(x => x[1]);
const noHome = html => assert.doesNotMatch(html, /href="\/(my-home|my-pros|neighbors|account\/bills)"/);
(async () => {
  tr = makeT('en');
  await assert.rejects(Settings(props), /login\?next=\/account\/settings/);
  assert.match(render(await Header()), /href="\/login"/);
  for (const lang of ['ru','en','es']) {
    tr = makeT(lang);
    for (const [user, hiring, kind] of [[client,false,'client'],[pro,true,'client'],[pro,false,'pro'],
      [{...pro,companies:[{role:'technician'}]},false,'pro'],[office,false,'company'],[{...office,pro:pro.pro},false,'company'],
      [office,true,'client'],[{...pro,role:'admin'},false,'pro']]) {
      me = user; hire = hiring; path = '/account';
      assert.equal(await navKind(me), kind);
      const header = render(await Header());
      assert.ok(links(header).includes('/account/settings'));
      assert.equal(links(header).includes('/admin'), user.role === 'admin');
      assert.doesNotMatch(header, /href="\/account\/(contact|work|privacy)"|class="ico soundbtn"|class="acct themesel"/);
      const menu = header.split('class="acct-menu">')[1].split('</details>')[0];
      for (const row of menu.matchAll(/<(a|button)\b[^>]*>(.*?)<\/\1>/g)) assert.match(row[2], /<svg/);
      assert.doesNotMatch(header, /href="\/join"|action="\/mode"/);
      if (kind !== 'company') assert.doesNotMatch(header, /href="\/business/);
      if (kind !== 'pro') assert.doesNotMatch(header, /href="\/(lounge|account\/(clients|profile|invoices|calendar|projects))/);
      if (kind === 'company') assert.match(header, /href="\/business\/team"/);
      tables.clear();
      const page = render(await Account(props));
      assert.equal(tables.has('pro_photos'), kind === 'pro');
      assert.equal(tables.has('invoices'), kind === 'client');
      const settings = render(await Settings(props)), contact = render(await Contact());
      for (const anchor of ['email','notes','blocked']) {
        assert.ok(links(settings).includes('/account/contact#' + anchor));
        assert.ok(contact.includes('id="' + anchor + '"'));
      }
      assert.match(settings, /id="out-all"/); assert.match(settings, /class="ico soundbtn"/);
      assert.equal(links(settings).includes('/account/work#terms'), kind === 'pro');
      assert.equal(links(settings).includes('/account/work#urgent'), kind === 'pro' && !me.companies.some(c => c.role === 'technician'));
      assert.equal(contact.includes('name="mode"'), kind === 'pro');
      if (kind === 'client') {
        assert.match(page, /href="\/my-home"/); assert.match(header, /href="\/my-home"/);
        assert.doesNotMatch(header + page, /href="\/(friends|lounge|account\/clients)"/);
        assert.match(contact, /value="home"/); assert.match(settings, /name="my_name"/);
      } else {
        noHome(header + page + settings + contact);
        assert.doesNotMatch(contact, /value="home"/);
        if (kind === 'pro') assert.match(contact, /checked="" value="contacts"/);
      }
      if (kind === 'pro') {
        path = '/account/settings';
        assert.doesNotMatch(render(h(Bottom, { kind, act: 3, msgs: 4 })), /aria-current/);
      }
      if (kind === 'pro') for (const section of ['/lounge', '/friends/job/7', '/account/calendar', '/orders/10']) {
        path = section;
        const bottom = render(h(Bottom, { kind, act: 3, msgs: 4 }));
        assert.deepEqual(links(bottom), ['/account','/orders','/account/calendar','/messages','/lounge']);
        assert.equal((bottom.match(/aria-current/g) ?? []).length, 1);
        assert.equal((bottom.match(/<svg/g) ?? []).length, 5);
        if (section.startsWith('/friends')) assert.match(bottom, /href="\/lounge" aria-current="true"/);
      }
    }
  }
  const failure = render(await Settings({ searchParams: Promise.resolve({ out: 'failed' }) }));
  assert.match(failure, /id="out-all" open=""/); assert.match(failure, /role="alert"/);
  console.log('PASS 24 role and language combinations, contact preferences, icons, work tabs and sign-out recovery');
})().catch(e => { console.error(String(e).slice(0,400), e.stack?.slice(-700)); process.exitCode = 1; });
