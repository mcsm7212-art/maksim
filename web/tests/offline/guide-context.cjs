// Run from web/. No accounts, uploads or network.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const win = new JSDOM('', { url: 'https://demo.invalid' }).window;
for (const k of ['window', 'document', 'location', 'sessionStorage', 'localStorage']) global[k] = win[k];
const render = () => require('./render.cjs')({})(resolve('lib/guide-context.ts'));
process.env.NEXT_PUBLIC_NF_GUIDE = '1';
const g = render(), k = 'nf_book_guide_context';
localStorage.setItem('nf_owner', 'demo-a');
const rooms = new Set(), cases = new Set();
for (const r of require('../../lib/house.json').rooms) for (const z of r.z) for (const p of z.p ?? []) {
  const key = r.id + '.' + z.id + '.' + p.id;
  const en = g.guideQuestion(key, 'en');
  if (!en) continue;
  assert.equal(g.guideKey(p.s, key), key, key);
  assert.equal(g.guideKey('different', key), undefined);
  rooms.add(r.id); cases.add(key);
  for (const l of ['en','es','ru']) {
    const q = g.guideQuestion(key, l);
    assert.equal(q.svc, p.s);
    assert.ok(q.question && q.name);
    assert.equal(new Set(q.choices.map(c=>c.label)).size, 3);
    for (const c of q.choices) {
      assert.ok(g.saveGuide(key,c.id));
      const stored = JSON.parse(sessionStorage.getItem(k));
      assert.deepEqual(Object.keys(stored).sort(), ['_uid','answer','at','key','svc']);
      assert.equal(stored._uid,'demo-a');
      assert.ok(g.guideSummary(g.readGuide(),l).includes(c.label));
    }
  }
}
assert.equal(rooms.size, 5);
assert.equal(cases.size, 13);
const key = 'garage.heater.little';
assert.equal(g.saveGuide(key,'arbitrary text'),false);
assert.equal(g.saveGuide('__proto__','first'),false);
assert.equal(g.guideKey('water-heater-replacement',key),undefined);
for (const extra of [{at: Date.now()-1800001},{at:Date.now()+60000},{key:'unknown'},{svc:'unknown'},{answer:'n/a'},{_uid:'demo-b'}]) {
  assert.ok(g.saveGuide(key,'first'));
  sessionStorage.setItem(k,JSON.stringify({...g.readGuide(),...extra}));
  assert.equal(g.readGuide(),null);
  assert.equal(sessionStorage.getItem(k),null);
}
sessionStorage.setItem(k, '{');
assert.equal(g.readGuide(),null);
g.saveGuide(key,'first');
process.env.NEXT_PUBLIC_NF_GUIDE = '0';
const off = render();
assert.equal(off.readGuide(),null);
assert.equal(off.guideQuestion(key,'en'),null);
assert.equal(off.saveGuide(key,'first'),false);
console.log('PASS guide matches 13 catalog symptoms in 5 rooms, 3 languages, all choices, invalid records, owner, timeout and disabled mode');
