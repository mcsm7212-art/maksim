// Run from web/. The helper may speak the static script, never a user's fields.
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const panel = () => null;
function hint(enabled) {
  process.env.NEXT_PUBLIC_NF_GUIDE = enabled ? '1' : '0';
  return require('./render.cjs')({ '@/components/guide/GuidePanel': {GuidePanel: panel}, './drafts': {} })(resolve('components/guide/StepHint.tsx')).default;
}
const on = hint(true), off = hint(false);
const scripts = new Set();
for (const step of ['shortlist','sameJob','compare','compareJobs','profile','priceMissing','trade','ask','estimate','visit','noTimes','office']) {
  const english = on({lang:'en',step}).props.text;
  assert.ok(english && english.length < 150);
  assert.ok(!scripts.has(english));
  scripts.add(english);
  const labels = new Set();
  for (const lang of ['en', 'es', 'ru']) {
    const fields = {lang, step, name:'Private Name', notes:'Private Notes', text:'Private Text', english: 'Private Voice'};
    const el = on(fields);
    assert.equal(el.type, panel);
    assert.equal(el.props.lang,lang);
    assert.equal(el.props.autoSpeak,true);
    assert.equal(el.props.english,english);
    assert.ok(!JSON.stringify(el.props).includes('Private'));
    assert.ok(el.props.text.length > 20);
    labels.add(el.props.text);
    assert.equal(off(fields),null);
  }
  assert.equal(labels.size,3);
}
console.log('PASS 12 guide steps, EN/ES/RU, English scripts, no user fields, feature off');
