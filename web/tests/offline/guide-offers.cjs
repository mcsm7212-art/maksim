// Run in web/ with Node. Synthetic fixtures only, no DB, storage or network.
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const react = require('react');
global.fetch = () => { throw Error('Network off'); };
process.env.NEXT_PUBLIC_NF_GUIDE = '1';

let query, pros, loc, redirected, lang = 'en';
global.document = { cookie: '' };
const db = {
  listPros: async o => pros.filter(p => !o.serviceId || p.services.some(s => s.id === o.serviceId)),
  withBusy: async ps => ps, companyScores: async () => new Map(), openSlots: p => p.busyUnknown ? [] : p.slots,
};
const stubs = {
  react: { ...react, useState: x => [typeof x === 'function' ? x() : x, () => {}], useEffect() {}, useRef: () => ({ current: null }) },
  'server-only': {}, 'next/link': 'Link', 'next/headers': { cookies: async () => ({ get: k => k === 'nf_sf' ? { value: document.cookie.slice(6).split(';')[0] } : undefined }) },
  'next/navigation': { useRouter: () => ({ replace: url => { redirected = new URL(url, 'https://demo.invalid').searchParams; } }), usePathname: () => '/search', useSearchParams: () => query },
  './I18n': { useT: () => Object.assign(s => s, { lang }) },
  '@/app/social/actions': {}, '@/lib/auth': { getMe: async () => null }, '@/lib/loc': { getLoc: async () => loc },
  '@/lib/i18n': { getLang: async () => lang }, '@/lib/notes-off': {}, '@/lib/vision': { visionEnabled: () => false },
  '@/lib/ask-reach': { askReaches: async () => false }, '@/lib/ask-who': { canAsk: () => true },
  '@/lib/own-pros': { ownPros: async () => [] }, '@/lib/names-index': { findByName: async () => [] },
  '@/lib/list-saves': { listSaves: async () => new Map(), myBlocked: async () => new Set() },
  '@/lib/supabase/config': { isLive: () => false }, '@/lib/supabase/server': {}, './data': db, '@/lib/data': db,
  '@/components/guide/GuidePanel': { GuidePanel: 'Panel' }, '@/components/guide/GuideReview': { GuideReview: 'Review' },
  '@/components/CompareToggle': { __esModule: true, default: 'Toggle', CompareBar: 'Bar' },
};
const load = require('./render.cjs')(stubs, (path, name) => {
  if (path.endsWith('/components/ProCard')) return proCard;
  if (path.includes('/components/') && !path.endsWith('SearchControls') || path.endsWith('/AlertAnswer')) return name;
});
const { atLeast } = load(resolve('lib/pro-price.ts'));
const proPrice = (p, id) => p.services.find(s => s.id === id)?.price ?? null;
const proCard = { __esModule: true, default: 'ProCard', atLeast, jobPrice: proPrice, proPrice };
const Search = load(resolve('app/search/page.tsx')).default;
const Controls = load(resolve('components/SearchControls.tsx')).default;
const { atPacific, pacificParts } = load(resolve('lib/time.ts'));
const { startLimit, slotPicker, offerDifference } = load(resolve('lib/guide-offers.ts'));
const { candidate, toLines } = load(resolve('lib/results.ts'));

const svc = 'sink-tub-or-shower-drain-clearing', h = 'kitchen.sink.clog';
const city = { text: 'San Jose', city: 'San Jose', pt: { lat: 37.33, lng: -121.9 } };
const pro = (id, price, slots) => ({
  id, name: 'Demo ' + id, slug: 'demo-' + id, trade: 'plumbing', area: city.text, accepting: true, slots,
  services: [{ id: svc, price }], photos: [], languages: [], verified: {}, checkedAt: {}, jobs: 0, reviewCount: 0, rating: null,
});
const walk = x => Array.isArray(x) ? x.flatMap(walk) : react.isValidElement(x) ? [x, ...walk(x.props.children)] : [];
const find = (tree, type) => walk(tree).filter(node => node.type === type).map(node => node.props);
async function page(extra = {}) {
  const params = { svc, h, loc: city.text, ...extra };
  query = new URLSearchParams(params);
  const tree = await Search({ searchParams: Promise.resolve(params) });
  const [props] = find(tree, Controls);
  return { tree, props, ui: Controls(props), cards: find(tree, 'ProCard') };
}

(async () => {
  const sat = slotPicker(atPacific(2026, 3, 7, 8)), sun = slotPicker(atPacific(2026, 3, 8, 8));
  const at = (day, hour, min = 0) => atPacific(2026, 3, day, hour, min).toISOString();
  assert.equal(startLimit('15'), '15');
  for (const value of ['15:00', '00', '24', 'abc', undefined]) assert.equal(startLimit(value), '');
  assert.equal(sat([at(7, 16), at(8, 10)], 'today', '15'), null);
  assert.equal(sat(['bad', at(7, 16), at(8, 15)], 'tomorrow', '15'), at(8, 15));
  assert.equal(sat([at(8, 15, 1)], 'weekend', '15'), null);
  assert.equal(sun([at(9, 10), at(14, 10)], 'weekend'), null);
  console.log('PASS Pacific day and latest start use the same slot, including DST and Sunday');

  loc = city;
  const { y, m, d } = pacificParts(new Date());
  const tomorrow = (hr, min = 0) => atPacific(y, m, d + 1, hr, min).toISOString();
  const low = { ...pro('A', 90, [tomorrow(15)]), minJob: 110 };
  const fast = pro('B', 150, [tomorrow(11, 30)]);
  const late = pro('C', 180, [tomorrow(15, 1), atPacific(y, m, d + 2, 9).toISOString()]);
  pros = [low, fast, late];
  const params = { f: 'tomorrow', sort: 'soon', until: '15' };
  for (const locale of ['en', 'ru', 'es']) {
    lang = locale;
    const { tree, ui, props, cards } = await page(params);
    assert.deepEqual(props.timeCounts, { 12: 1, 15: 2, 18: 3 });
    assert.deepEqual(cards.map(c => c.pro.id), ['B', 'A']);
    assert.equal(cards[0].next, tomorrow(11, 30));
    assert.match(props.difference, /Demo A.*\$40.*Demo B.*3 .*30/);
    assert.ok(find(ui, 'Panel')[0].text.includes(props.difference));
    const [panel] = find(ui, 'Panel');
    assert.equal(panel.lang, locale);
    assert.equal(panel.autoSpeak, true);
    assert.match(panel.spokenStep, /earliest openings/);
    assert.equal(panel.english, panel.spokenStep);
    assert.doesNotMatch(panel.english, /Demo|San Jose|\$|[0-9]/);
    if (locale !== 'en') assert.ok(!panel.text.includes(panel.english));
    for (const type of ['Bar', 'Review', 'ProCard']) assert.equal(find(tree, type)[0].houseKey, h);
    const ask = find(tree, 'Link').find(x => x.href.startsWith('/ask?'));
    assert.equal(new URL(ask.href, 'https://demo.invalid').searchParams.get('h'), h);
    const orders = find(ui, 'a').filter(a => a.onFocus && a.onMouseEnter);
    assert.equal(orders.length, 4);
    for (const order of orders) {
      const p = new URL(order.href, 'https://demo.invalid').searchParams;
      for (const k of ['svc', 'h', 'f', 'loc', 'until']) assert.equal(p.get(k), query.get(k));
    }
    const clear = find(ui, 'a').find(a => a.children === 'Clear filters');
    assert.ok(!new URL(clear.href, 'https://demo.invalid').searchParams.has('until'));
    assert.ok(find(ui, 'button').some(b => b.name === 'until' && b['aria-pressed'] && b.value === ''));
  }
  assert.deepEqual((await page({ ...params, sort: 'price' })).cards.map(c => c.pro.id), ['A', 'B']);
  assert.deepEqual((await page({ ...params, until: '12' })).cards.map(c => c.pro.id), ['B']);
  assert.equal((await page({ ...params, until: '21' })).cards.length, 3);
  assert.equal((await page({ h: h + '.other' })).cards[0].houseKey, undefined);
  assert.equal((await page({ h: 'kitchen.sink.under' })).cards[0].houseKey, undefined);
  console.log('PASS real page, all locales, counts, rankings, service handoff, four choices and clearing');

  const script = async p => find((await page(p)).ui, 'Panel')[0].spokenStep;
  assert.equal(await script({}), 'What matters most to you? Someone nearby, the earliest visit, a lower price, or the best match?');
  assert.match(await script({ sort: 'best' }), /reviews/);
  assert.match(await script({ sort: 'price' }), /lowest listed price/);
  assert.match(await script({ sort: 'near' }), /closest/);
  assert.match(await script({ ...params, until: '12' }), /one result/);
  assert.match(await script({ f: 'today' }), /filters/);
  pros = [];
  assert.match(await script({}), /No matches yet/);
  pros = [low, fast, late];
  console.log('PASS English voice scripts for each priority, single result, filters and no matches');
  const capped = await page(params);
  find(capped.ui, 'button').find(b => b.name === 'until' && b.value === '12').onClick({ preventDefault() {} });
  assert.equal(redirected.get('until'), '12');
  assert.equal(redirected.get('f'), 'tomorrow');
  assert.equal(redirected.get('h'), h);
  assert.doesNotMatch(decodeURIComponent(document.cookie), /until|tomorrow/);
  const restored = await page({ h: '' });
  assert.equal(restored.props.restored, true);
  assert.equal(restored.props.sort, 'soon');
  assert.equal(restored.props.until, '');
  assert.deepEqual(restored.props.filters, []);
  find(restored.ui, 'button').find(b => b.children === 'Reset').onClick();
  assert.equal(redirected.get('sort'), null);
  assert.equal((await page({ h: '' })).props.restored, false);
  console.log('PASS only lasting choices return on a new search, Reset clears the sort');

  loc = { text: '', pt: null, city: null };
  assert.equal((await page(params)).props.difference, undefined);
  loc = city;
  pros = [low, { ...fast, busyUnknown: true }];
  const unavailable = await page(params);
  assert.equal(unavailable.props.dayDoubt, true);
  assert.deepEqual(unavailable.props.timeCounts, {});
  assert.deepEqual(unavailable.cards.map(c => c.pro.id), ['A']);
  const line = p => toLines([candidate(p, { pt: city.pt, svc, fav: false, pick: s => s[0] ?? null })], new Map(), { place: true })[0];
  const check = (a, b, unit = 'job') => offerDifference({ id: svc, unit }, a, b, 'en');
  const cheap = line(low), early = line(fast);
  assert.match(check(cheap, early, 'visit'), /\$40/);
  assert.equal(check(cheap, early, 'hour'), undefined);
  assert.equal(check(cheap, cheap), undefined);
  for (const bad of [
    { ...cheap, co: {}, kind: 'co' }, { ...cheap, team: [...cheap.team, ...early.team] },
    { ...cheap, comes: false }, { ...cheap, busyUnknown: true }, { ...cheap, open: false }, { ...cheap, demo: true },
    line({ ...low, slots: [] }), line({ ...low, slots: ['bad'] }), line({ ...low, slots: [new Date(0).toISOString()] }),
    line({ ...low, services: [{ id: svc, price: null }] }), line({ ...low, services: [{ id: 'other', price: 90 }] }),
  ]) assert.equal(check(bad, early), undefined);
  console.log('PASS no invented savings across companies, services, units, missing prices or unverified openings');
})().catch(e => { console.error(e); process.exitCode = 1; });
