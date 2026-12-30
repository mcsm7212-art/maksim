// Run in web/ with node tests/offline/nearby.cjs. No network, real account or database required.
// Use the production route + search page, replacing persistence and hiding visual card rendering.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const react = require('react');
let live = true, cookie = '', me = null, hide = new Map(), profiles = [], own = [], broken = false;
let readers = 0, calendars = 0;
const svc = 'clogged-toilet', h = 'bathroom.toilet.clog';
const pro = (id, extra = {}) => ({
  id, slug: id, name: 'Example ' + id, trade: 'plumbing', accepting: true,
  services: [{ id: svc, price: 165 }], area: 'Mountain View', verified: {}, languages: [], photos: [],
  ...extra,
});
const db = {
  async listPros({ serviceId, online }) {
    readers++;
    if (broken) throw Error('Unavailable');
    return profiles.filter(p => (!serviceId || p.services.some(s => s.id === serviceId)) && (!online || p.online));
  },
  openSlots: () => [], withBusy: async rows => { calendars++; return rows; }, companyScores: async () => new Map(),
};
const stubs = {
  'server-only': {}, 'next/link': 'Link', 'next/navigation': { redirect(url) { throw Error(url); } },
  'next/headers': { cookies: async () => ({ get: key => ({ value: key === 'nf_loc' ? cookie : key === 'nf_mode' ? 'hire' : 'f=mine' }) }) },
  '@/lib/auth': { getMe: async () => me },
  '@/lib/i18n': { getLang: async () => 'en' }, '@/lib/supabase/config': { isLive: () => live },
  '@/lib/list-saves': { listSaves: async () => hide, myBlocked: async () => new Set() },
  '@/lib/own-pros': { ownPros: async () => own }, '@/lib/names-index': { findByName: async () => [] },
  '@/lib/ask-reach': { askReaches: async () => false }, '@/lib/ask-who': { canAsk: () => true, askJob: () => null },
  '@/lib/notes-off': {}, '@/lib/vision': { visionEnabled: () => false }, '@/lib/supabase/server': {},
  '@/app/social/actions': {}, '@/app/messages/actions': {}, './data': db, '@/lib/data': db,
};
global.fetch = async () => { throw Error('Unexpected network request'); };
const load = require('./render.cjs')(stubs, (path, name) => {
  if (path.endsWith('/components/ProCard')) return {
    default: 'ProCard', __esModule: true, atLeast: (_, n) => n, jobPrice: () => 165, lowestOffer: () => null, proPrice: () => 165,
  };
  if (path.includes('/components/') || path.endsWith('/AlertAnswer')) return name;
});
const { GET } = load(resolve('app/api/house/matches/route.ts'));
const Search = load(resolve('app/search/page.tsx')).default;
const walk = x => Array.isArray(x) ? x.flatMap(walk) : react.isValidElement(x) ? [x, ...walk(x.props.children)] : [];
const find = (x, type) => walk(x).filter(n => n.type === type);
async function preview(loc, service = svc, status = 200) {
  const q = new URLSearchParams({svc: service});
  if (loc !== undefined) q.set('loc', loc);
  const response = await GET(new Request('https://demo.invalid/api/house/matches?' + q));
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  const v = await response.json();
  assert.deepEqual(Object.keys(v).sort(), ['count','loc','location','reason']);
  if (v.reason !== 'ok') assert.equal(v.count, null);
  return v;
}
const view = (extras = {}) => Search({ searchParams: Promise.resolve({svc, h, nearby: '1', loc: '94040', ...extras}) });
const ids = jsx => find(jsx, 'ProCard').map(n => n.props.pro.id).sort();
(async () => {
  assert.equal((await preview()).reason, 'location');
  assert.equal((await preview('Not an address')).reason, 'location');
  assert.equal((await preview('10001')).reason, 'outside');
  assert.equal((await preview('94040', 'missing-service', 400)).reason, 'unavailable');
  live = false;
  assert.equal((await preview('94040')).reason, 'demo');
  assert.equal(readers, 0);
  live = true;
  cookie = '94040';
  assert.deepEqual(await preview(), {reason: 'ok', count: 0, loc: '94040', location: 'Mountain View'});
  broken = true;
  assert.equal((await preview(undefined, svc, 503)).reason, 'unavailable');
  broken = false;
  const co = {id: 'co1', name: 'Example company', license: 'demo'};
  const a = pro('a', {company: co, online: true}), b = pro('b', {company: co});
  const circ = {lat: 37.38, lng: -122.08, radius: 10};
  profiles = [a, b, a, pro('blocked'), pro('closed', {closed: true}), pro('paused', {accepting: false}), pro('demo', {isDemo: true}),
    pro('hidden'), pro('unknown', {area: ''}), pro('far', {area: 'Sacramento'}),
    pro('unchecked-price', {services: [{id: svc, price: 1001}]}),
    pro('small-job', {minJob: 1100}), pro('demo-team', {company: {...co, isDemo:true}}), pro('other-service', {services: []}),
    pro('off', {servicesOff: [svc]}), pro('outside-circle', {serviceArea: {lat: 37.77, lng: -122.41, radius: 1}}),
    pro('in-circle', {area: 'Sacramento', serviceArea: circ}),
    pro('out-of-polygon', {serviceArea: {...circ, polygon: [[38,-121],[38,-120],[39,-121]]}}),
    pro('in-polygon', {serviceArea: {...circ, polygon: [[37,-123],[37,-121],[38,-121],[38,-123]]}}),
    pro('online-here', {area: 'Sacramento', onlineSpot: circ, serviceArea: {lat: 40, lng: -121, radius: 1}})];
  const job = {name: 'Toilet unclogging', price: 130};
  const custom = pro('custom', {services: [], company: co});
  own = [{p: custom, job}, {p: a, job}, {p: custom, job}, {p: pro('removed', {services: [], servicesOff: [svc]}), job}];
  hide = new Map([['hidden', 'hidden'], ['blocked', 'hidden']]);
  const expected = ['a','b','custom','in-circle','in-polygon','online-here'];
  const previewResult = await preview('Example Street 94040');
  assert.deepEqual(previewResult, {reason: 'ok', count: expected.length, loc: '94040', location: 'Mountain View'});
  cookie = '94566';
  assert.deepEqual(await preview(), {reason:'ok', count:4, loc:'94566', location:'Pleasanton'});
  assert.equal((await preview('94040')).count, expected.length);
  assert.equal(calendars, 0);
  const page = await view({loc: previewResult.loc});
  assert.deepEqual(ids(page), expected);
  assert.ok(find(page,'Link').some(n => n.props.href === '/?h=bathroom.toilet&loc=94040#house'));
  assert.ok(find(page,'Link').some(n => n.props.href.startsWith('/search?svc=') && !n.props.href.includes('nearby=')));
  const controls = find(page, '@/components/SearchControls')[0].props;
  assert.equal(controls.kinds.all, expected.length);
  assert.equal(controls.kinds.co, 3);
  assert.equal(controls.kinds.solo, 3);
  assert.deepEqual(ids(await view({f:'co'})), ['a','b','custom']);
  assert.deepEqual(ids(await view({online:'1'})), ['a']);
  assert.deepEqual(ids(await view({sort:'near'})), expected);
  assert.equal((await preview('Mountain View')).location, 'Mountain View');
  me = {id:'in-circle', companies:[{id:'co1'}]};
  assert.equal((await preview('94040')).count, 2);
  me = null; own = []; profiles = [a,b];
  assert.equal((await preview('94040')).count, 2);
  const grouped = await view({nearby: undefined});
  assert.equal(find(grouped, '@/components/CompanyCard').length, 1);
  assert.deepEqual(ids(await view()), ['a', 'b']);
  console.log('PASS nearby preview, unknown/zero/error/demo, ZIP and area, personal exclusions, duplicates, company grouping, list parity and return link');
})().catch(e => { console.error(e); process.exitCode = 1; });
