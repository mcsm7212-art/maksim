// From web/: node tests/offline/role-social.cjs. Exercise each public screen with the same dual-role demo account.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { isValidElement } = require('react');
const renderer = require('./render.cjs');
const demo = { id: 'demo-person', pro: { slug: 'demo-person', status: 'verified' }, companies: [{ id: 'demo-office', role: 'owner' }] };
const profile = { id: 'demo-profile', slug: 'demo-profile', name: 'Demo Profile', trade: 'plumbing', accent: '#B57A50', accepting: true,
  area: '', skillTags: [], languages: [], services: [{id: 'demo-job', price: 125}], availability: [], photos: [], reviews: [], jobs: 0, reviewCount: 0, verified: {}, checkedAt: {} };
const company = { ...profile, id: 'demo-company', slug: 'demo-company', name: 'Demo Company' };
const post = { id: 'demo-post', pro: profile, tag: 'work', photos: [], audience: 'public' };
const question = { q: { id: 'demo-question', userId: 'demo-asker', title: 'Demo', body: '', photos: [] }, answers: [{ id: 1, pro: { ...profile, open: true }, proId: profile.id, name: profile.name }] };
let user, mode, tr, tab, conversations;
const nil = () => null, empty = () => [], map = () => new Map();
const query = data => {
  const chain = new Proxy({}, { get: (_, key) => key === 'then' ? done => done({ data }) : () => chain });
  return chain;
};
const load = renderer({
  'server-only': {}, 'next/link': 'Link', 'next/navigation': {}, 'next/headers': { cookies: async () => ({ get: () => ({ value: mode }) }) },
  '@/lib/auth': { getMe: async () => user }, '@/lib/i18n': { getLang: () => tr.lang, getT: () => tr, titled: nil },
  '@/lib/notes-seen': { notesSeen: nil, notesTo: empty }, '@/lib/notes-off': { notesOff: nil },
  '@/lib/supabase/config': { isLive: () => conversations !== undefined },
  '@/lib/supabase/server': { supabaseServer: async () => ({ from: table => query(table === 'conversations' ? conversations : null) }) },
  '@/lib/projects': { listProjects: empty }, '@/lib/danger': { worstDanger: nil }, '@/lib/areas': { CITIES: [] },
  '@/lib/community': { getQuestion: () => question, listQuestions: empty, waitingCount: () => 1 },
  '@/lib/social': { feed: value => { tab = value; return [post]; }, POST_TAGS: { work: 'Finished work', tip: 'Tip' }, mySaves: map, postById: () => post,
    closedToMe: () => ({ chat: new Set(), mate: new Set() }), colleaguesOf: empty, postsOf: () => [post], saveCount: () => 0, friendKinds: map, askedAfter: map,
    sendTargets: () => [{group: 'neighbors', key: 'neighbor'}, {group: 'friends', key: 'friend'}] },
  '@/lib/neighbors': { myNeighborhood: () => ({on: false}), neighborsOf: () => ({people: 0}) },
  '@/lib/list-saves': { listSaves: map, myBlocked: () => new Set() }, '@/lib/friend-say': { friendSay: nil }, '@/lib/job-invites': { mayInvite: () => 'yes' },
  '@/lib/theme': { getTheme: () => 'light' }, '@/lib/loc': { getLoc: () => ({}), placeForLink: () => '' },
  '@/lib/discovery': { alsoChosen: map }, '@/lib/data': { getPro: () => profile, getCompany: () => company, listPros: () => [profile], openSlots: empty, withBusy: x => x },
  '@/lib/catalog': { TRADES: {plumbing:{name:'Plumbing'}}, TRADE_KEYS: ['plumbing'], tradeLabel: () => 'Plumbing', usd: String, priceUnit: nil, serviceById: id => id ? { id, trade:'plumbing', name:'Demo job' } : null },
  '@/lib/pro-price': { minBars: () => false, takesVisits: pro => pro.accepting }, '@/lib/display-name': { callName: s => s, tradeLine: () => ({key:'Plumbing'}) },
  '@/lib/calls': { callHoursText: nil, callsOpenNow: nil }, '@/lib/geo': {}, '@/lib/office': {}, '@/lib/results': {}, '@/lib/service-info': {},
  '@/lib/job-name': {}, '@/lib/seo': {}, '@/lib/refusal': { refusalOf: nil },
  '@/components/LineCard': { inTurn: x => x }, '@/components/ProCard': { __esModule:true, default:'ProCard', mayTake: () => true, lowestOffer: nil, ownOffered: empty, proPrice: () => 125, atLeast: (_, x) => x },
  './QuestionForm': 'QuestionForm',
}, (path, name) => path.includes('/components/') || name.startsWith('@/app/') ? name : undefined);
const { makeT } = load(resolve('lib/i18n-core.ts'));
const page = path => load(resolve('app/' + path + '/page.tsx')).default;
const PostCard = load(resolve('components/PostCard.tsx')).default;
const walk = x => Array.isArray(x) ? x.flatMap(walk) : isValidElement(x) ? [x, ...walk(x.type === '@/components/PostCard' ? PostCard(x.props) : x.props.children)] : [];
const screen = async (path, sp = {}, slug = profile.slug) => walk(await page(path)({searchParams:Promise.resolve(sp), params:Promise.resolve({slug, id:post.id})}));
const has = (els, component) => els.some(el => el.type === '@/components/' + component);
const canOpenChat = els => els.some(el => el.props['data-again'] === 'message');
const links = (els, prefix) => els.some(el => el.props.href?.startsWith(prefix));
(async () => {
  for (const lang of ['en','ru','es']) {
    tr = makeT(lang);
    for (mode of ['guest','hire','pro','company','client']) {
      user = mode === 'guest' ? null : mode === 'client' ? { id: 'demo-client', companies: [], pro: null } : demo;
      const hiring = ['guest','hire','client'].includes(mode), working = mode === 'pro';
      const feed = await screen('feed', {tab:'following', new:'1'});
      assert.equal(has(feed, 'PostForm'), working);
      assert.equal(links(feed,'/projects/new'), mode === 'client');
      assert.equal(tab === 'following', mode === 'hire' || mode === 'client');
      assert.equal(links(feed,'/book?'), hiring);
      assert.equal(links(await screen('feed/[id]'), '/book?'), hiring);
      assert.equal(links(await screen('questions'), '/questions?show=trade'), working);
      const thread = await screen('questions/[id]');
      assert.equal(thread.some(x => x.type === 'textarea'), working);
      assert.equal(links(thread,'/book?'), hiring);
      const pro = await screen('pro/[slug]');
      assert.equal(has(pro, 'SaveButton'), hiring);
      assert.equal(canOpenChat(pro), ['guest','client','pro'].includes(mode));
      assert.equal(has(pro, 'FriendButtons'), working);
      assert.equal(links(pro, '/friends/invite'), working);
      assert.equal(links(pro, '/book?'), hiring);
      assert.equal(links(pro, '/callback?'), hiring);
      assert.equal(pro.some(x => x.type === 'option' && x.props.value === 'friend'), working);
      assert.equal(pro.some(x => x.type === 'option' && x.props.value === 'neighbor'), hiring && !!user);
      for (const sub of ['jobs','passport']) assert.equal(links(await screen('pro/[slug]/' + sub), '/book?'), hiring);
      const co = await screen('company/[slug]', {}, company.slug);
      assert.equal(links(co,'/book?'), hiring);
      assert.equal(co.some(x => x.type === 'ProCard' && x.props.showNext), hiring);
    }
  }
  // A plain chat between two checked pros is a colleague conversation. Start with a
  // client request unless there is already a client thread to continue.
  mode = 'hire'; user = demo;
  for (conversations of [[], [{id: 'work', between_pros: true}]]) {
    for (profile.accepting of [false, true]) {
      const view = await screen('pro/[slug]');
      assert.equal(canOpenChat(view), false);
      assert.equal(links(view, '/messages/work'), false);
      assert.equal(view.filter(x => x.props.href === '/book?pro=demo-profile&estimate=1').length >= 3, true);
      assert.equal(view.some(x => x.props.href === '/book?pro=demo-profile'), profile.accepting);
    }
  }
  conversations = [{id: 'client-thread', between_pros: false}];
  const existing = await screen('pro/[slug]');
  assert.equal(canOpenChat(existing), false);
  assert.equal(links(existing, '/messages/client-thread'), true);
  conversations = []; profile.unchecked = true;
  assert.equal(canOpenChat(await screen('pro/[slug]')), true);
  profile.unchecked = false; conversations = undefined;
  // A dual-role owner in client mode doesn't see their work tools or get to hire themselves.
  user = demo; profile.id = demo.id; company.id = demo.companies[0].id; post.audience = 'friends';
  for (mode of ['hire','pro','company']) {
    const own = await screen('pro/[slug]');
    assert.equal(links(own, '/account/profile'), mode === 'pro');
    assert.equal(links(own, '/book?'), false);
    const office = await screen('company/[slug]', {}, company.slug);
    assert.equal(links(office, '/messages'), mode === 'company');
    assert.equal(links(office, '/book?'), false);
    assert.equal(has(await screen('feed/[id]'), 'RolePrompt'), mode !== 'pro');
  }
  console.log('PASS social feed, questions, pro and company pages in 15 language/role combinations');
})().catch(e => { console.error(mode, e); process.exitCode=1; });
