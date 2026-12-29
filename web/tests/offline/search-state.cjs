// Run in web/ with jsdom on NODE_PATH. Keep the same React tree on navigation, like a search client component.
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const { window: w } = new (require('jsdom').JSDOM)('<div id="root"></div>', { url: 'https://demo.invalid/search' });
Object.assign(global, { window: w, document: w.document, localStorage: w.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
const { createElement: h, act, StrictMode } = require('react');
const root = require('react-dom/client').createRoot(document.querySelector('#root'));
const mount = (child) => act(async () => root.render(h(StrictMode, null, child)));
const load = require('./render.cjs')({
  'next/navigation': { usePathname: () => '/search', useSearchParams: () => new URLSearchParams(w.location.search), useRouter: () => ({}) },
  './I18n': { useT: () => (s, vars) => s.replace('{names}', vars?.names ?? '') },
});
const Search = load(resolve('components/SearchControls.tsx')).default;
const { CompareBar, CompareGone } = load(resolve('components/CompareToggle.tsx'));
const search = (loc) => {
  w.history.replaceState({}, '', '/search?loc='+encodeURIComponent(loc));
  return mount(h(Search, { loc, sort: 'best', place: false, filters: [], langs: [], lang: '', max: '', hasPrice: false, kinds: { all: 2, co: 1, solo: 1 } }));
};
(async () => {
  const input = () => document.querySelector('#where1-loc');
  await search('Unknown');
  input().value = 'Draft';
  await search('Unknown'); assert.equal(input().value, 'Draft');
  await search(''); assert.equal(input().value, '');
  const a = { slug: 'demo-a', name: 'Known' }, b = { slug: 'demo-b', name: 'Another' };
  const bar = h(CompareBar, { label: 'Compare', loc: 'San Jose', svc: 'clogged-toilet' });
  localStorage.setItem('nf_cmp', JSON.stringify([a, a]));
  await mount(bar); assert.equal(document.querySelector('.cmp-bar a'), null);
  localStorage.setItem('nf_cmp', JSON.stringify([a, a, a, b]));
  await act(async () => w.dispatchEvent(new w.StorageEvent('storage', { key: 'nf_cmp' })));
  const params = new URL(document.querySelector('.cmp-bar a').href).searchParams;
  assert.deepEqual(Object.fromEntries(params), { p: 'demo-a,demo-b', svc: 'clogged-toilet', loc: 'San Jose' });
  await mount(h(CompareGone, { slugs: [a.slug] }));
  assert.match(document.querySelector('[role=status]').textContent, /Known/);
  assert.deepEqual(JSON.parse(localStorage.getItem('nf_cmp')), [b]);
  await mount(h(CompareGone, { slugs: ['unseen'] }));
  assert.doesNotMatch(document.querySelector('[role=status]').textContent, /Known/);
  await act(async () => root.unmount());
  w.close();
  console.log('PASS search input on Back, draft, deduplicated comparison, job and city, unavailable profiles across links');
})().catch((e) => { console.error(e); process.exitCode = 1; });
