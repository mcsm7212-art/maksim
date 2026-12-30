// From web/ with jsdom on NODE_PATH. No accounts, network, storage uploads or real requests.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const win = new JSDOM('<div id="root"></div>', { url: 'https://demo.invalid/book' }).window;
Object.assign(global, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });
for (const k of ['location', 'sessionStorage', 'localStorage', 'HTMLElement', 'HTMLSelectElement', 'FormData', 'Event', 'CustomEvent', 'File']) global[k] = win[k];
global.fetch = async () => { throw Error('Network off'); };
const { act, createElement: h } = require('react'), { createRoot } = require('react-dom/client');
const root = createRoot(document.getElementById('root'));
let lang = 'en', submitted = 0, changes = 0;
const add = [], i18n = { useLang: () => lang, useT: () => s => s };
const load = require('./render.cjs')({
  '@/components/I18n': i18n, './I18n': i18n, './Undo': { UndoBar: () => null },
  '@/lib/supabase/config': { isLive: () => true },
  '@/lib/upload': { uploadEach: async files => { add.push(...files); return [{ url: 'https://demo.invalid/copy.jpg' }]; } },
});
const guide = load(resolve('lib/guide-context.ts'));
const GuideDraft = load(resolve('components/guide/GuideDraft.tsx')).default;
const GuidePhotos = load(resolve('components/guide/GuidePhotos.tsx')).default;
const key = 'garage.heater.little', svc = 'water-heater-repair';
const find = sel => document.querySelector(sel);
const button = label => Array.from(document.querySelectorAll('button')).find(b => b.textContent === label);
const click = el => act(async () => el.click());
const submit = e => { e.preventDefault(); submitted++; };
const show = async (field, houseKey = key, limit = 2000) => {
  await act(async () => root.render(null));
  await act(async () => root.render(h('form', { onSubmit: submit },
    h('select', { name: 'svc', defaultValue: svc }, h('option', { value: svc }, svc), h('option', { value: 'other' }, 'Other')),
    h('input', { type: 'checkbox', name: 'recipient', value: 'chosen', defaultChecked: true }),
    h(GuideDraft, { field, svc, houseKey, limit }),
    h('textarea', { name: field, defaultValue: 'Draft', onInput: () => changes++ }))));
};
const job = async value => act(async () => {
  find('select').value = value;
  find('select').dispatchEvent(new Event('change', { bubbles: true }));
});
async function answers() {
  for (const [language, label, field] of [['en', 'Add to description', 'text'], ['ru', 'Добавить в описание', 'notes'], ['es', 'Añadir a la descripción', 'notes']]) {
    lang = language;
    assert.ok(guide.saveGuide(key, 'second'));
    const summary = guide.guideSummary(guide.readGuide(), lang);
    await show(field);
    assert.equal(find('textarea').value, 'Draft');
    assert.ok(find('[role=group]').textContent.includes(summary));
    assert.equal(new FormData(find('form')).get(field), 'Draft');
    await click(button(label));
    assert.equal(find('textarea').value, 'Draft\n' + summary);
    assert.equal(new FormData(find('form')).get('recipient'), 'chosen');
    assert.equal(guide.readGuide(), null);
    assert.equal(find('button'), null);
  }
  assert.equal(changes, 3);
  lang = 'en';
  guide.saveGuide(key, 'first');
  await show('text', 'garage.heater.cold');
  assert.equal(find('button'), null, 'Another symptom for the same service stays hidden');
  await show('notes');
  await job('other');
  assert.equal(find('button'), null);
  await job(svc);
  guide.saveGuide(key, 'second');
  await click(button('Add to description'));
  assert.equal(find('textarea').value, 'Draft', 'A newly replaced answer needs a fresh review');
  await click(button('Dismiss'));
  assert.equal(guide.readGuide(), null);
  assert.equal(find('textarea').value, 'Draft');
  guide.saveGuide(key, 'first');
  await show('text', key, 10);
  await click(button('Add to description'));
  assert.ok(find('[role=alert]'));
  assert.equal(find('textarea').value, 'Draft', 'No silent truncation');
  assert.ok(guide.readGuide());
  guide.clearGuide();
  await click(button('Add to description'));
  assert.equal(find('textarea').value, 'Draft');
  assert.equal(find('button'), null, 'No stale inserts after expiry or sign-out');
  localStorage.setItem('nf_owner', 'demo-left');
  guide.saveGuide(key, 'first');
  await show('notes');
  localStorage.setItem('nf_owner', 'demo-next');
  await act(async () => win.dispatchEvent(new win.StorageEvent('storage', { key: 'nf_owner' })));
  assert.equal(find('button'), null);
  assert.equal(guide.readGuide(), null);
  console.log('PASS en/es/ru opt-in handoff, recipient, draft, service, account, expiry and limits');
}
async function photo() {
  const original = new File(['mock'], 'original.png', { type: 'image/png' });
  const arcs = [], revoked = [];
  global.Image = class {
    naturalWidth = 2400; naturalHeight = 1200;
    removeAttribute() {}
    set src(url) { queueMicrotask(() => this.onload?.()); }
  };
  URL.createObjectURL = f => 'blob:' + f.name;
  URL.revokeObjectURL = url => revoked.push(url);
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  win.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage() {}, beginPath() {}, arc: (...v) => arcs.push(v), stroke() {} });
  win.HTMLCanvasElement.prototype.toBlob = cb => cb(new win.Blob(['canvas'], { type: 'image/jpeg' }));
  await act(async () => root.render(h('form', { onSubmit: submit }, h(GuidePhotos, { name: 'photo_url', max: 1, prefix: 'request', label: 'Photo' }))));
  const open = () => act(async () => {
    const picker = find('input[type=file][hidden]');
    Object.defineProperty(picker, 'files', { value: [original], configurable: true });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await open();
  assert.equal(find('canvas').width, 1600);
  assert.ok(button('Add marked copy').disabled);
  await click(find('canvas'));
  assert.equal(arcs.length, 1);
  await click(button('Remove mark'));
  assert.ok(button('Add marked copy').disabled);
  await click(button('Cancel'));
  assert.equal(find('dialog'), null);
  assert.deepEqual(add, []);
  assert.ok(revoked.includes('blob:original.png'));
  await open();
  const encode = win.HTMLCanvasElement.prototype.toBlob;
  win.HTMLCanvasElement.prototype.toBlob = () => { throw Error('Cannot encode'); };
  await click(find('canvas'));
  await click(button('Add marked copy'));
  assert.ok(find('[role=alert]'));
  assert.deepEqual(add, []);
  await click(button('Cancel'));
  win.HTMLCanvasElement.prototype.toBlob = encode;
  await open();
  await act(async () => find('canvas').parentElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  assert.ok(arcs.at(-1)[0] > 800);
  assert.deepEqual(add, []);
  await click(button('Add marked copy'));
  assert.equal(add.length, 1);
  assert.notEqual(add[0], original);
  assert.equal(add[0].type, 'image/jpeg');
  assert.equal(add[0].name, 'marked-copy.jpg');
  assert.equal(find('dialog'), null);
  assert.equal(find('input[type=file][hidden]'), null, 'No extra copy when the picker is full');
  assert.equal(new FormData(find('form')).get('photo_url'), 'https://demo.invalid/copy.jpg');
  console.log('PASS local mark, keyboard, remove, cancel and explicit copy through picker');
}
(async () => {
  await answers(); await photo();
  process.env.NEXT_PUBLIC_NF_GUIDE = '0';
  guide.saveGuide(key, 'first');
  await show('text');
  assert.equal(find('button'), null);
  await act(async () => root.render(h(GuidePhotos, { name: 'photo_url', prefix: 'request', label: 'Photo' })));
  assert.equal(find('input[type=file][hidden]'), null);
  assert.ok(find('input[type=file]'));
  assert.equal(submitted, 0);
  await act(async () => root.unmount()); win.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
