// Exercise the same write and read sequence as the Save and Hide buttons, without a server.
// Run from web: npx tsx tests/unit/pro-save.test.ts
import assert from 'node:assert/strict';
import { saveProChoice } from '../../lib/pro-save';
import { LOST_PRESS } from '../../lib/lost';

type Mark = 'saved' | 'hidden';
type Pair = { user_id: string; pro_id: string };
const key = (p: Pair) => JSON.stringify([p.user_id, p.pro_id]);
const rows = new Map<string, Mark>();
let readFails = false;
const db = { from(table: string) {
  assert.equal(table, 'pro_saves');
  return {
    async upsert(row: Pair & { status: Mark }, options: { onConflict: string; ignoreDuplicates?: boolean }) {
      assert.equal(options.onConflict, 'user_id,pro_id');
      if (!options.ignoreDuplicates || !rows.has(key(row))) rows.set(key(row), row.status);
      return { error: null };
    },
    delete: () => ({ async match(row: Pair & { status: Mark }) {
      if (rows.get(key(row)) === row.status) rows.delete(key(row));
      return { error: null };
    } }),
    select: () => ({ match: (pair: Pair) => ({ async maybeSingle() {
      const status = rows.get(key(pair));
      return readFails ? { error: { code: '08006' } } : { data: status ? { status } : null, error: null };
    } }) }),
  };
} } as unknown as Parameters<typeof saveProChoice>[0];

const press = (to: Mark | '', was?: Mark, user = 'a', pro = '1') => saveProChoice(db, user, pro, to, was);
const current = () => rows.get(key({ user_id: 'a', pro_id: '1' }));
const changed = 'Changed in another tab meanwhile. The button shows how it stands now.';
async function run() {
  for (const first of ['hidden', 'saved'] as const) {
    const second = first === 'saved' ? 'hidden' : 'saved';
    rows.clear();
    assert.deepEqual(await Promise.all([press(first), press(second)]), [null, changed]);
    assert.equal(current(), first);
    assert.equal(await press(first), null);
    assert.equal(await press('', second), changed);
    assert.equal(await press(''), changed);
    assert.equal(current(), first);
    await press(second, undefined, 'b');
    await press(second, undefined, 'a', '2');
    assert.equal(await press('', first), null);
    assert.equal(await press('', first), null);
    assert.equal(current(), undefined);
    assert.equal(rows.size, 2);
    readFails = true;
    assert.equal(await press(second), LOST_PRESS);
    readFails = false;
    assert.equal(await press(second), null);
    assert.equal(current(), second);
  }
  console.log('Save and Hide: 26 checks passed');
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
