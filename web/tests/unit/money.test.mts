// Amounts as people type them in quotes and invoices: a typo is a question ("type it like 12.50"), never a bigger sum.
// Run from web/:  node --experimental-strip-types tests/unit/money.test.mts
import { parseMoney, parseQty, typedPrice } from '../../lib/money.ts';

let bad = 0;
const cases: [string, number][] = [
  ['12.50', 12.5], ['12,50', 12.5], ['$12.50', 12.5], ['$ 12.50', 12.5], ['12.50$', 12.5], [' 12.50 ', 12.5], ['.5', 0.5],
  ['1,250', 1250], ['$1,250.50', 1250.5], ['1 250', 1250], ['1 250.50', 1250.5], ['1 250,50', 1250.5], ['1\u00a0250', 1250],
  ['12 345 678', 12345678], ['', 0], ['$', 0],
  // a space or a dollar sign inside is not a thousands group: NaN, never $1,250 or $100,200 (Codex Part 6 review 16)
  ['12 50', NaN], ['12$50', NaN], ['$100 $200', NaN], ['1 25', NaN], ['12 .50', NaN], ['$12.50$', NaN], ['1, 250', NaN],
  ['12.505', NaN], ['1.2.3', NaN], ['-5', NaN], ['12a', NaN], ['12,5,0', NaN],
  // a thousands group never follows a lone 0 (Codex Part 6 review 21)
  ['0,250', NaN], ['0 250', NaN], ['0,25', 0.25],
];
for (const [s, want] of cases) {
  const got = parseMoney(s);
  if (!(Object.is(got, want) || got === want)) { bad++; console.log(`FAIL ${JSON.stringify(s)}: got ${got}, want ${want}`); }
}
// Quantities in invoice lines: "1,000" is a thousand, never 1; an empty box or a typo is a question (Codex Part 6 review 21).
const qty: [string, number][] = [
  ['2', 2], ['1.5', 1.5], ['1,5', 1.5], ['1,25', 1.25], ['.5', 0.5], ['12.', 12], [' 3 ', 3], ['1,000', 1000], ['1 000', 1000],
  ['1,250', 1250], ['1,000.5', 1000.5], ['1 000,5', 1000.5],
  ['', NaN], ['  ', NaN], ['0,250', NaN], ['1.255', NaN], ['1.000', NaN], ['$2', NaN], ['-1', NaN], ['1,2,3', NaN], ['2 x', NaN],
];
for (const [s, want] of qty) {
  const got = parseQty(s);
  if (!(Object.is(got, want) || got === want)) { bad++; console.log(`FAIL qty ${JSON.stringify(s)}: got ${got}, want ${want}`); }
}
// A price of the list, a photo or the terms: whole dollars, null for "no price", NaN for what cannot be read ("450,00" was once $45,000).
const list: [unknown, number | null][] = [
  ['450,00', 450], ['450.00', 450], ['450', 450], ['$450', 450], ['215,50', 216], ['49,5', 50], ['1250,50', 1251], ['1,250', 1250], ['1 250', 1250], ['0,40', 1], [' 95 ', 95],
  ['', null], ['   ', null], ['0', null], ['0,00', null], [null, null], [undefined, null], [180, 180], [200.5, 201],
  ['abc', NaN], ['$', NaN], ['-50', NaN], ['45o', NaN], ['12 50', NaN], ['0,250', NaN], ['от 100', NaN],
];
for (const [s, want] of list) {
  const got = typedPrice(s);
  if (!Object.is(got, want)) { bad++; console.log(`FAIL price ${JSON.stringify(s)}: got ${got}, want ${want}`); }
}
console.log(bad ? `${bad} FAILED` : `all ${cases.length + qty.length + list.length} passed`);
process.exit(bad ? 1 : 0);
