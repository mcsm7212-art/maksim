// A sign-in code the link of the same letter has used up (lib/code-msg). Run: npx tsx --conditions=react-server tests/unit/code-msg.test.ts
import { linkUsed, verifyError } from '../../lib/code-msg';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
type Sb = Parameters<typeof linkUsed>[0]; const t = (x: string) => x;
/** A browser in which this person is signed in (null: nobody). */
const browser = (email: string | null) => ({ auth: { getUser: async () => ({ data: { user: email === null ? null : { id: 'u1', email } }, error: null }) } }) as unknown as Sb;
const id = async (sb: Sb, email: string) => (await linkUsed(sb, email))?.id ?? null;
(async () => {
  is('the link signed this very address in', await id(browser('nora@test.local'), 'nora@test.local'), 'u1');
  is('typed with capitals and a space', await id(browser('nora@test.local'), ' Nora@Test.local '), 'u1');
  is('nobody is signed in: the code was wrong', await id(browser(null), 'nora@test.local'), null);
  is('somebody else is signed in', await id(browser('olga@test.local'), 'nora@test.local'), null);
  is('an account without an address is nobody', await id(browser(''), ''), null);
  is('no answer', await id({ auth: { getUser: async () => { throw new Error('Failed to fetch'); } } } as unknown as Sb, 'nora@test.local'), null);
  is('a wrong code is still called wrong', verifyError({ status: 403, message: 'Token has expired or is invalid' }, Date.now(), 1, t), 'That code is not right. Check the 6 digits and try again.');
  console.log(bad ? `${bad} of ${n} WRONG` : `all ${n} right`); process.exit(bad ? 1 : 0);
})();
