// From web/: node tests/offline/quote-parts.cjs. All values are synthetic.
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {JSDOM} = require('jsdom');
const win = new JSDOM('<main></main>', {url:'https://demo.invalid/'}).window;
Object.assign(global,{window:win, document:win.document, IS_REACT_ACT_ENVIRONMENT:true});
global.fetch = async () => {throw new Error('No network')};
const {createElement,act} = require('react');
const {createRoot} = require('react-dom/client');
let lang = 'en';
const load = require('./render.cjs')({
  'next/link': 'a', '@/app/orders/actions': {}, './Press': {__esModule:true,default:()=>null, PressStep:()=>null},
  './InPlace': ()=>null, './LicenseTag': ()=>null, './Disclaimer': ()=>null,
  './I18n': {useLang:()=>lang,useT:()=>k=>k},
});
const {quoteParts} = load(resolve('lib/quote-parts.ts'));
const QuoteCard = load(resolve('components/QuoteCard.tsx')).default;
const line = (label, amount=10, kind='material') => ({label,amount,kind});
const tank = 'tank-water-heater-replacement', sink = 'under-sink-leak-repair';
const lines = [line('Tank water heater replacement',1750,'labor'),line('Drain pan',50),line('Water heater hoses',30),
  line('Gas sediment trap',80),line('Drain pan',20,'labor'),line('Drain pan',10,'discount'),line('P-trap',15),line('Delivery',15,'trip')];
const q = {id:'test',conv:'test',title:'Demo',version:2,service:tank,lines,total:1950,status:'sent',includes:'Example scope',notes:'Extra only by agreement',
  prev:{lines,version:1,total:1940.01}};
assert.deepEqual(quoteParts(tank,lines).byLine,['heater','pan','connectors','sediment','pan',null,null,null]);
for (const service of [undefined,null,'water-heater-repair','tankless-water-heater-installation','']) {
  assert.equal(quoteParts(service,[line('Drain pan')]),null);
}
assert.equal(quoteParts('water-heater-repair',[line('Накопительный водонагреватель')]).fixture,'tank');
assert.equal(quoteParts(tank,[line('No drain pan'),line('Drain pan OR hose'),line('Drain pan',55,'discount')]),null);
assert.deepEqual(quoteParts(sink,[line(' P‑TRAP '),line('Sífon'),line('сифон'),line('Смеситель'),line('angle stop'),line('garbage disposal')]).parts,
  ['trap','faucet','valve','disposal']);
const root = createRoot(document.querySelector('main'));
const all = sel=>[...document.querySelectorAll(sel)];
const render = (quote,role='client')=>act(async()=>root.render(createElement(QuoteCard,{q:quote,role,today:'2026-12-29'})));
(async()=>{
  await render(q);
  assert.equal(all('.qtable tr').length,lines.length+1);
  assert.ok(document.querySelector('.qdiff').textContent.includes('+$9.99'));
  assert.ok(document.querySelector('.qtable').textContent.includes('−$10.00'));
  assert.ok(document.body.textContent.includes(q.includes) && document.body.textContent.includes(q.notes));
  const opener = document.querySelector('[aria-expanded]');
  assert.equal(opener.getAttribute('aria-expanded'),'false');
  const panel = document.getElementById(opener.getAttribute('aria-controls'));
  await act(async()=>all('.qtable button')[1].click());
  assert.ok(panel.textContent.includes('$50.00') && panel.textContent.includes('$20.00'));
  assert.ok(!panel.textContent.includes('$10.00'));
  assert.equal(panel.querySelectorAll('button').length,4);
  assert.ok(all('button').every(b=>b.type==='button'));
  await act(async()=>panel.querySelectorAll('button')[3].click());
  assert.ok(panel.textContent.includes('Gas sediment trap') && !panel.textContent.includes('Drain pan'));
  assert.equal(document.querySelector('.qtable .tot .r').textContent,'$1,950.00');
  await act(async()=>opener.click());
  assert.equal(panel.hidden,true);
  for (const [lc,text] of [['en','Drain trap'],['es','Sifón'],['ru','Сифон']]){
    lang=lc;
    await render({...q,id:lc,service:sink,lines:[line('P-trap',70)],total:70,prev:null});
    await act(async()=>document.querySelector('.qtable button').click());
    assert.ok(document.querySelector('[aria-live]').textContent.includes(text));
  }
  await render({...q,service:null});
  assert.equal(all('.qtable button').length,0);
  await render(q,'pro');
  assert.equal(all('.qtable button').length,0);
  await act(async()=>root.unmount());
  console.log('Quote parts: 3 languages, duplicate lines, exclusions, discounts, revisions and read-only selection passed');
})().catch(e=>{ console.error(e); process.exitCode=1; });
