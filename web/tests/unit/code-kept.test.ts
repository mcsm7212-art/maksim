// A sign-in code that is on its way while the page is loaded again (lib/code-kept). Run: npx tsx --conditions=react-server tests/unit/code-kept.test.ts
import { dropSent, keepCut, keepSent, keepTick, keptSent, sentJustNow, tooManyCodes } from '../../lib/code-kept';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const store = () => {
  const s: Record<string, string> = {}, has = { getItem: (k: string) => (Object.keys(s).includes(k) ? s[k] : null), setItem: (k: string, v: string) => { s[k] = String(v); }, removeItem: (k: string) => { delete s[k]; } };
  for (const [k, value] of Object.entries(has)) Object.defineProperty(s, k, { value, enumerable: false });
  return s as unknown as Storage;
};
const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
put('document', { cookie: '' }); put('localStorage', store()); put('sessionStorage', store());
const at = Date.now(), email = 'ken@test.local';
/** Was this code sent before, without an answer? (asked without leaving a trace) */
const wasCut = (place: string, code: string) => { const x = keepCut(place, code); x.undo(); return x.again; };

is('nothing was sent', [keptSent('login'), wasCut('login', '123456')], [null, false]);
keepSent({ place: 'login', email, at, n: 1 }); is('the code of this form', keptSent('login'), { place: 'login', email, at, n: 1 }); is('and of no other', keptSent('/ask'), null);
is('no code has gone out yet', wasCut('login', '123456'), false);
is('the first time it is not', keepCut('login', '123456').again, false); is('a code whose answer never came is known again', [wasCut('login', '123456'), wasCut('login', '123457')], [true, false]);
keepCut('login', '555555').undo(); is('a code the site said no to leaves the one before it', wasCut('login', '123456'), true);
is('the code itself is not kept', sessionStorage.getItem('nf_code')!.includes('123456'), false);
is('many codes have the same check number', [...Array(1000).keys()].filter((i) => wasCut('login', String(100000 + i * 97 + (123456 - 100000) % 97))).length, 1000);
keepTick('login', false); is('the box that was unticked stays unticked, and the rest stays', [keptSent('login')?.off, wasCut('login', '123456')], [true, true]); keepTick('login', true); is('ticked again', keptSent('login')?.off, false);
keepCut('/book', '999999'); is('another form changes nothing', wasCut('login', '123456'), true);
keepSent({ place: 'login', email, at: at + 1, n: 2 }); is('a new code: the old one is forgotten', wasCut('login', '123456'), false);
keepSent({ place: 'login', email, at: Date.now() - 61 * 60_000, n: 1 }); is('a code works for an hour', keptSent('login'), null);
keepSent({ place: 'login', email, at, n: 1, hid: true }); localStorage.setItem('nf_out', 'somebody signed out in another tab'); is('a code of somebody who has signed out in another tab is nobody\'s', keptSent('login'), null);
keepSent({ place: 'login', email, at, n: 1 }); dropSent(); is('and after the sign-in none is left', keptSent('login'), null);
is('the last code went out 17 seconds ago', Math.round((Date.now() - sentJustNow('For security purposes, you can only request this after 43 seconds.')!) / 1000), 17);
is('too many', [tooManyCodes('email rate limit exceeded'), tooManyCodes('For security purposes, you can only request this after 43 seconds.'), sentJustNow('nothing')], [true, false, null]);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks of a code on its way passed`); process.exit(bad ? 1 : 0);
