// The number that stands for a pro's own price: never under their smallest job, but a price per hour or per piece stays as it is.
// And the pro who can take no visit: a smallest job of $1,000 or more without a license that counts, with the reason said.
// Run: npx tsx --conditions=react-server tests/unit/pro-price.test.ts
import { atLeast, minBars, minOwn, minSet, minWhy, takesVisits } from '../../lib/pro-price';
import { perPiece, SERVICES } from '../../lib/catalog';
import ES from '../../lib/i18n-es';
import RU from '../../lib/i18n-ru';
const piece = SERVICES.find((s) => perPiece(s))!;
const rows: [string, number | null, number | null][] = [
  ['a job under the smallest one is raised', atLeast({ minJob: 300 }, 120, 'clogged-toilet'), 300], ['a dearer job stays', atLeast({ minJob: 300 }, 420, 'clogged-toilet'), 420],
  [`a price ${piece.unit} stays`, atLeast({ minJob: 300 }, 60, piece.id), 60], ['their own job is raised', atLeast({ minJob: 300 }, 90, null), 300],
  ['no smallest job', atLeast({}, 60, 'clogged-toilet'), 60], ['no price stays no price', atLeast({ minJob: 300 }, null, 'clogged-toilet'), null]];
// (trade, license, smallest job) → nobody can book them
const bars: [string, string, string | null, number | null, boolean][] = [
  ['a plumber without a license, $1,500', 'plumbing', null, 1500, true], ['$1,000 is the line', 'plumbing', null, 1000, true], ['$999 is under it', 'plumbing', null, 999, false],
  ['no smallest job', 'plumbing', null, null, false], ['a plumber with a checked license', 'plumbing', '1066518', 1500, false],
  ['a handyman without a license', 'handyman', null, 1500, true], ['a handyman with a license: it does not count', 'handyman', '1066518', 1500, true], ['a handyman, $300', 'handyman', '1066518', 300, false]];
let bad = 0; const no = (what: string, got: unknown, want: unknown) => { bad++; console.log('FAIL', what, got, want); };
for (const [what, got, want] of rows) if (got !== want) no(what, got, want);
for (const [what, trade, license, minJob, want] of bars) {
  const pro = { trade, license, minJob };
  if (minBars(pro) !== want) no(what, minBars(pro), want);
  if (takesVisits({ ...pro, accepting: true }) === want) no(`${what}: takes visits`, !want, want);
  if (takesVisits({ ...pro, accepting: false })) no(`${what}: paused`, true, false);
}
// Nobody whose license is checked reads that there is none; every sentence stands in the three languages.
for (const say of [minWhy, minOwn, minSet]) {
  if (!/CSLB/.test(say({ license: null })) || /no license|[Ww]ithout a checked/.test(say({ license: '1066518' })) || !/handyman/.test(say({ license: '1066518' }))) no('the sentence', say({ license: '1066518' }), '');
  for (const license of [null, '1066518']) if (!ES[say({ license })] || !RU[say({ license })]) no('not translated', say({ license }), '');
}
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
