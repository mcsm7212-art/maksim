// From web/: node tests/offline/pro-network.cjs. No account, cookies or live database needed.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { createElement: h } = require('react');
const { renderToStaticMarkup: render } = require('react-dom/server');
const renderer = require('./render.cjs');

const queries = [];
const db = {
  from(table) {
    const query = { table, where: {}, steps: [] };
    queries.push(query);
    return {
      select() { return this; }, single() { return this; }, neq() { return this; }, order() { return this; }, is() { return this; }, or() { return this; },
      limit(size) { query.steps.push('limit'); query.size = size; return this; },
      eq(k, v) { query.steps.push(k); query.where[k] = v; return this; },
      then(done) { return done({ data: [], count: 1 }); },
    };
  },
};
const config = { isLive: () => true }, server = { supabaseServer: async () => db };
const loadDb = renderer({
  'server-only': {}, './auth': {}, './data': {}, './photos': {}, './read': { read: r => r.data },
  './supabase/config': config, './supabase/server': server, './time': { pacificToday: () => '2026-01-01' },
});
const { loungeFeed } = loadDb(resolve('lib/community.ts'));
let user = null;
let fetched, friendQuery;
const hide = () => null;
const passthrough = ({ children }) => children;
const tr = Object.assign(s => s, { lang: 'en' });
const load = renderer({
  'next/headers': { cookies: async () => ({ get: () => undefined }) },
  '@/components/RolePrompt': ({ kind }) => h('p', null, kind),
  'next/link': 'a', 'next/navigation': { redirect: href => { throw Error(href); } },
  '@/app/messages/actions': {}, '@/app/community/actions': {}, '@/lib/auth': { getMe: async () => user },
  '@/lib/areas': { CITIES: [] }, '@/lib/catalog': { TRADES: {}, TRADE_KEYS: [], tradeLabel: () => 'Plumbing' },
  '@/lib/community': {
    loungeFeed: async (...args) => {
      fetched = args;
      return Array.from({ length: 11 }, (_, i) => ({
        id: 'demo-' + i, proId: 'demo-user', name: 'Demo Pro', kind: 'talk', body: 'Demo post', photos: [], replyCount: 1,
      }));
    },
    loungeOpen: () => true,
  },
  '@/lib/i18n': { getT: () => tr, getLang: () => tr.lang, titled: () => null },
  '@/lib/job-invites': { mayInvite: async () => 'yes', myInvites: () => ({ open: [] }) },
  '@/lib/social': {
    closedToMe: async () => ({ chat: new Set() }),
    myFriends: () => ['friend', 'incoming', 'outgoing', 'declined'].map(kind => ({ id: kind, kind })),
    myPostCounts: () => ({ posts: 0, friendPhotos: [] }), askedAfter: () => new Map(),
    friendsFeed: (...args) => { friendQuery = args; return []; },
  },
  '@/lib/notes-seen': { notesSeen: hide }, '@/lib/notes-off': {}, '@/lib/read': { read: r => r.data },
  '@/lib/friend-say': {}, '@/lib/find-pros': {}, './actions': {}, './FindPro': hide,
  './FriendsTab': { ChatButton: hide }, './Person': hide, './Said': hide,
  '@/components/ActionForm': hide, '@/components/Figure': hide, '@/components/ConfirmStep': hide,
  '@/components/PostCard': hide, '@/components/PostForm': ({ friends }) => friends ? 'Friends composer' : 'Public composer',
  '@/lib/supabase/config': config, '@/lib/supabase/server': server,
  '@/lib/time': { pacificToday: hide, pacificDayPlus: hide }, '@/lib/text-lang': { textLang: () => 'en' },
  '@/lib/display-name': {}, '@/components/OpenText': hide, '@/components/RulesLine': hide,
  '@/components/PhotoPicker': hide, '@/components/Press': hide, './NewPost': passthrough,
  './ActionForm': hide, './Ago': hide, './ConfirmStep': hide, './NoMessages': hide, './Press': hide,
  './ReportLink': hide, '@/components/MoreLink': ({ href, more }) => more && h('a', { href }, 'Show more'),
});
const Lounge = load(resolve('app/lounge/page.tsx')).default;
const Friends = load(resolve('app/friends/page.tsx')).default;
const Network = load(resolve('app/lounge/Network.tsx')).default;
const page = async searchParams => render(await Lounge({ searchParams: Promise.resolve(searchParams) }));

(async () => {
  for (const kind of [null, 'talk', 'idea', 'help', 'handoff']) {
    queries.length = 0;
    await loungeFeed(kind, 'demo-user', 21, true);
    assert.equal(queries.length, ['help', 'handoff'].includes(kind) ? 2 : 1);
    for (const q of queries) {
      assert.equal(q.where.pro_id, 'demo-user');
      assert.ok(q.steps.indexOf('pro_id') < q.steps.indexOf('limit'));
      assert.equal(q.size, kind === 'idea' ? 201 : 21);
      assert.equal(q.where.kind, kind ?? undefined);
    }
  }
  queries.length = 0;
  assert.deepEqual(await loungeFeed('talk', null, 11, true), []);
  assert.equal(queries.length, 0);
  await loungeFeed('talk', 'demo-user');
  assert.equal(queries[0].where.pro_id, undefined);

  await assert.rejects(page({ view: 'mine', kind: 'help' }), /login\?next=%2Flounge%3Fkind%3Dhelp%26view%3Dmine/);
  await assert.rejects(Friends({ searchParams: Promise.resolve({ v: 'photos' }) }), /login\?next=%2Ffriends%3Fv%3Dphotos/);
  await assert.rejects(page({ id: 'demo-1' }), /\/lounge\/demo-1/);
  user = { id: 'demo-user', role: 'client', pro: null, companies: [] };
  assert.doesNotMatch(await page({ view: 'mine' }), /Demo post|tab=friends|New post/);
  await assert.rejects(Friends({ searchParams: Promise.resolve({}) }), /join\/pro/);
  user.pro = { status: 'pending' };
  assert.doesNotMatch(await page({}), /Demo post|New post/);
  assert.equal(fetched, undefined);
  user.pro.status = 'verified';
  const friendsHTML = render(await Friends({ searchParams: Promise.resolve({}) }));
  assert.deepEqual(friendQuery, [['demo-user', 'friend'], 11]);
  assert.match(friendsHTML, /Friends composer/);
  assert.doesNotMatch(friendsHTML, /Public composer/);
  await Friends({ searchParams: Promise.resolve({ v: 'mine', n: '20' }) });
  assert.deepEqual(friendQuery, [['demo-user'], 21]);
  const html = await page({ view: 'mine', kind: 'talk' });
  assert.deepEqual(fetched, ['talk', 'demo-user', 11, true]);
  assert.match(html, /kind=talk&amp;view=mine&amp;n=20/);
  assert.match(html, /kind=help&amp;view=mine/);
  assert.match(html, /href="\/friends\?v=mine"/);
  assert.match(html, /href="\/friends\?v=photos"/);
  assert.equal((html.match(/<article/g) || []).length, 10);
  assert.match(html, /href="\/lounge\/demo-0#replies"/);
  for (const view of ['lounge','friends','feed','mine','posts','photos','helpers','stores','tools']) {
    const nav = render(h(Network, { tr, view, verified: true }));
    assert.equal((nav.match(/aria-current="true"/g) || []).length, 1);
    assert.equal((nav.match(/aria-current="page"/g) || []).length, view === 'lounge' ? 0 : 1);
    assert.equal((nav.match(/<svg/g) || []).length, (nav.match(/<a /g) || []).length);
    assert.match(nav, /href="\/friends\?tab=friends#find"/);
  }
  console.log('Pro network: post ownership, access, pagination, replies and all nine views passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
