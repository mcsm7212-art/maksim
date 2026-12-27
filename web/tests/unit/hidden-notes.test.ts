// "Hide amounts" on the notes (lib/notes hiddenText): dots for the sums of one's own work, never for what one was asked to pay as a client.
// Run: npx tsx --conditions=react-server tests/unit/hidden-notes.test.ts
import { makeT } from '../../lib/i18n-core';
import { hiddenText, noteText } from '../../lib/notes';
import type { Lang } from '../../lib/i18n-base';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const DOTS = '$ •••', LANGS: Lang[] = ['en', 'es', 'ru'], shown = (body: string) => LANGS.map((l) => hiddenText(body, noteText(body, makeT(l), l)));
// what the database writes to the pro and to the office about their work (0109)
for (const body of ['Cora Hill accepted your quote ($1,255.50).', 'Cora Hill accepted the quote of Tim Lee ($340.00).', 'Cora Hill says they paid invoice NF-2093 ($1,000.00) by Zelle. Check and mark it paid.', 'Mila Ortiz sent invoice NF-2093 to Cora Hill ($240.00).',
  'Mila Ortiz marked invoice NF-2093 to Cora Hill ($240.00) as paid.', 'Mila Ortiz cancelled invoice NF-2093 to Cora Hill ($240.00).'])
  is(body, shown(body).map((x) => [x.includes(DOTS), /\$\d/.test(x)]), LANGS.map(() => [true, false]));
// what somebody reads as a client
for (const body of ['New invoice NF-2093 from Lena Park: $240.00.', 'New invoice NF-2093 from Lena Park: $240.00 — New outlets. It is $40.00 more than the agreed price.', 'Invoice NF-2093 ($240.00) is marked paid.', 'Invoice NF-2093 ($240.00) was cancelled: no payment is due.',
  'Reminder: invoice NF-2093 from Lena Park ($240.00) is waiting for payment.', 'New quote from Lena Park: $240.00 — New outlets.', 'Updated quote from Lena Park: $240.00 (was $200.00) — New outlets.', 'Lena Park withdrew the quote for “New outlets” ($240.00).'])
  is(body, shown(body).map((x) => [x.includes(DOTS), x.includes('$240.00')]), LANGS.map(() => [false, true]));
is('the limit of the law', shown('Your license is not confirmed. For now you take jobs under $1,000 without a permit.').every((x) => x.includes('$1,000')), true);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks of hidden sums in notes passed`); process.exit(bad ? 1 : 0);
