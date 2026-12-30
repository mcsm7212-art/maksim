// From web/: node tests/offline/preferences.cjs. Exercise the server actions, with no connected account or database.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
let me = { id: 'demo', pro: { status: 'verified' } };
let off = ['home', 'newpros'];
const updates = [], paths = [], notices = [];
const db = {
  from(table) {
    if (table === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { notes_off: off }, error: null }) }) }) };
    assert.equal(table, 'pros');
    return { update: values => ({ eq: async (field, id) => {
      assert.equal(id, 'demo');
      assert.equal(field, 'id');
      updates.push(values);
      return { error: null };
    } }) };
  },
  async rpc(action, args) {
    notices.push([action, args]);
    if (action === 'set_notes_off') off = args.kinds;
    return { error: null };
  },
};
const load = require('./render.cjs')({
  'next/cache': { revalidatePath: path => paths.push(path) }, 'next/navigation': {},
  '@/lib/auth': { getMe: async () => me }, '@/lib/supabase/config': { isLive: () => true },
  '@/lib/supabase/server': { supabaseServer: async () => db }, '@/lib/signed-out': { SIGNED_OUT: 'signed-out' },
  '@/lib/lost': {}, '@/lib/social': {}, '@/lib/clean-words': {}, '@/lib/again': {}, '@/lib/form-words': {},
});
const { saveChatMode } = load(resolve('app/friends/actions.ts'));
const { setNotes, setQuiet } = load(resolve('app/account/contact/actions.ts'));
const save = (action, fields) => action(undefined, new URLSearchParams(fields));
(async () => {
  for (const mode of ['all', 'contacts', 'off']) {
    assert.ok((await save(saveChatMode, { mode })).ok);
    assert.deepEqual(updates.at(-1), { colleague_chat: mode });
    assert.deepEqual(paths.slice(-2).sort(), ['/account/contact', '/friends']);
  }
  assert.ok((await save(saveChatMode, { mode: 'unknown' })).error);

  // Working mode sends only the settings it shows. Switching off friend requests must keep the home settings.
  assert.ok((await save(setNotes, { kind: 'friends', was: 'friends' })).ok);
  assert.deepEqual(off, ['home', 'newpros', 'friends']);
  // The hiring form should preserve those work preferences too.
  assert.ok((await save(setNotes, { kind: 'home', on: 'home' })).ok);
  assert.deepEqual(off, ['newpros', 'friends']);
  assert.ok((await save(setQuiet, { from: '22', to: '7' })).ok);
  assert.deepEqual(notices.at(-1), ['set_quiet_hours', { h_from: 22, h_to: 7 }]);

  me = { id: 'demo', pro: null };
  assert.ok((await save(saveChatMode, { mode: 'all' })).error);
  me = null;
  assert.ok((await save(saveChatMode, { mode: 'contacts' })).error);
  assert.equal(updates.length, 3);
  console.log('PASS colleague chat modes, switching roles, quiet hours, client and signed-out saves');
})().catch(e => { console.error(e); process.exitCode = 1; });
