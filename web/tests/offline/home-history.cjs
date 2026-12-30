// From web/: node tests/offline/home-history.cjs. In-memory demo records only.
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { window: w } = new JSDOM('<main></main>',{url:'https://demo.invalid/my-home'});
Object.assign(global,{window:w,document:w.document,IS_REACT_ACT_ENVIRONMENT:true});
global.fetch = async()=>{throw new Error('No network')};
const { createElement:h, act } = require('react');
const root = require('react-dom/client').createRoot(document.querySelector('main'));
const load = require('./render.cjs')({});
const History = load(resolve('app/my-home/HistoryFilter.tsx')).default;
const data = [['Water heaters',2026], ['Sinks',2025], ['Water heaters',2024], [null,null]].map(([category,year],i)=>({
  id:String(i), category, year,
  card:h('article',null,h('a',{href:'/book?demo='+i},'Book again'),h('details',null,h('summary',null,'More'),h('input')))
}));
const mount = (items, lang) => act(async()=>root.render(h(History,{items,lang})));
const all = sel=>Array.from(document.querySelectorAll(sel));
const visible = ()=>all('.list > :not([hidden]) a').map(a=>a.getAttribute('href'));
const change = (i,value)=>act(async()=>{
  const box=all('select')[i];
  box.value=value;box.dispatchEvent(new w.Event('change',{bubbles:true}));
});
(async()=>{
  await mount(data,'en');
  const details = document.querySelector('details');
  details.open=true;document.querySelector('input').value='demo';
  await change(0,'Sinks');assert.deepEqual(visible(),['/book?demo=1']);
  await change(1,'2024');assert.equal(visible().length,0);
  assert.match(document.querySelector('[role=status]').textContent,/No matching/);
  await change(0,'Water heaters');assert.deepEqual(visible(),['/book?demo=2']);
  await act(async()=>document.querySelector('button').click());
  assert.equal(visible().length,4);
  assert.equal(document.querySelector('details'),details);
  assert.ok(details.open);assert.equal(document.querySelector('input').value,'demo');
  await change(0,'_');assert.deepEqual(visible(),['/book?demo=3']);
  await mount(data.slice(0,3),'es');assert.equal(visible().length,3);
  assert.ok(document.querySelector('label').textContent.startsWith('Tipo de trabajo'));
  await mount(data,'ru');assert.ok(document.querySelector('label').textContent.startsWith('Вид работ'));
  await mount(data.slice(0,1),'en');assert.equal(all('select').length,0);
  assert.deepEqual(visible(),['/book?demo=0']);
  await mount([],'en');assert.equal(visible().length,0);
  await act(async()=>root.unmount());
  console.log('My home filters: category, year, uncategorized, no matches, reset, preserved cards, empty, EN/ES/RU passed');
})().catch(e=>{console.error(e);process.exitCode=1});
