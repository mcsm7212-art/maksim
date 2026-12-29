// The browser may not implement Object.hasOwn or Array.at. Exercise the same parsing paths as the mobile forms.
// Run from web: npx tsx tests/unit/older-browser.test.ts
import assert from 'node:assert/strict';
import { gasDanger } from '../../lib/danger';
import { placeIn } from '../../lib/who-asked';
import { friendSay } from '../../lib/friend-say';

const own = Object.getOwnPropertyDescriptor(Object, 'hasOwn');
const at = Object.getOwnPropertyDescriptor(Array.prototype, 'at');
try {
  Reflect.deleteProperty(Object, 'hasOwn');
  Reflect.deleteProperty(Array.prototype, 'at');
  assert.equal(gasDanger("We didn't just nick the gas pipe, it broke in half"), true);
  assert.equal(gasDanger('We did not just repaint the sink'), false);
  assert.equal(placeIn('clogged toilet in Martinez')?.loc, 'Martinez');
  assert.equal(placeIn('plumber San Mateo or Belmont')?.loc, 'Belmont');
  assert.equal(placeIn('clogged toilet'), null);
  assert.equal(friendSay('sent')?.ok, true);
  assert.equal(friendSay('constructor'), undefined);
} finally {
  if (own) Object.defineProperty(Object, 'hasOwn', own);
  if (at) Object.defineProperty(Array.prototype, 'at', at);
}
console.log('Older browser: 7 checks passed');
