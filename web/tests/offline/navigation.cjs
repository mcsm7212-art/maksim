// Run from web/ with jsdom on NODE_PATH. Exercise real React event handlers and measured nav logic.
// Widths are fixture values. These are not pixel or native device tests.
const { JSDOM } = require('jsdom');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { window: w } = new JSDOM(`<header class="bar"><div><nav class="nav">
  <a href="/search">Find a pro</a><a href="/join" aria-current="page">Join</a>
  </nav><span class="hdr-me"></span></div></header><div id="root"></div><div class="bnav"></div>`,
  { url: 'https://demo.invalid/search?svc=faucet-replacement&loc=94566#main', pretendToBeVisual: true });
Object.assign(global, { window: w, document: w.document, MutationObserver: w.MutationObserver, location: w.location,
  getComputedStyle: w.getComputedStyle, requestAnimationFrame: w.requestAnimationFrame.bind(w),
  cancelAnimationFrame: w.cancelAnimationFrame.bind(w), IS_REACT_ACT_ENVIRONMENT: true });
const { createElement: h, act } = require('react');
const { createRoot } = require('react-dom/client');
const load = require('./render.cjs')({
  'next/navigation': { usePathname: () => location.pathname, useSearchParams: () => ({ toString: () => location.search.slice(1) }) },
  './I18n': { useLang: () => 'en' },
});
const get = (name) => load(resolve('components/' + name + '.tsx')).default;
const nav = document.querySelector('nav'), bar = document.querySelector('header');
let available = 130;
Object.defineProperties(nav, {
  clientWidth: { get: () => available },
  scrollWidth: { get: () => nav.querySelectorAll('a:not([data-hid])').length * 120 },
});
const app = createRoot(document.querySelector('#root'));
(async () => {
  const NavFit = get('NavFit'), Languages = get('LangSwitch'), FootLine = get('FootLine');
  await act(() => app.render(h('div', null, h(NavFit), h(Languages), h(FootLine, null, 'Retry'))));
  assert.equal(bar.dataset.navhid, '/join');
  assert.equal(bar.dataset.navcur, '');
  available = 300;
  w.dispatchEvent(new w.Event('resize'));
  await new Promise(f => w.requestAnimationFrame(f));
  assert.equal(bar.dataset.navhid, '');
  assert.equal(bar.dataset.navcur, undefined);
  const choice = document.querySelector('a[lang="ru"]');
  document.addEventListener('click', e => e.preventDefault(), { once: true });
  choice.click();
  assert.equal(new URL(choice.href).searchParams.get('back'), '/search?svc=faucet-replacement&loc=94566');
  assert.equal(choice.hash, '#main');
  const note = document.querySelector('.again'), bottom = document.querySelector('.bnav');
  const rect = (height) => ({ height, left: 0, right: 375, top: w.innerHeight-height, bottom: w.innerHeight });
  bottom.getBoundingClientRect = () => rect(54);
  note.getBoundingClientRect = () => rect(38);
  w.dispatchEvent(new w.Event('resize'));
  assert.equal(note.style.bottom, '62px');
  bottom.remove();
  await new Promise(f => w.queueMicrotask(f));
  assert.equal(note.style.bottom, '');
  await act(() => app.unmount());
  console.log('8 navigation checks passed without ResizeObserver or searchParams.size');
})().catch(e => { console.error(e); process.exitCode = 1; });
