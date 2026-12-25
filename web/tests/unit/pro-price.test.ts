// The number that stands for a pro's own price: never under their smallest job, but a price per hour or per piece stays as it is.
// Run: npx tsx --conditions=react-server tests/unit/pro-price.test.ts
import { atLeast } from '../../lib/pro-price';
import { perPiece, SERVICES } from '../../lib/catalog';
const piece = SERVICES.find((s) => perPiece(s))!;
const rows: [string, number | null, number | null][] = [
  ['a job under the smallest one is raised', atLeast({ minJob: 300 }, 120, 'clogged-toilet'), 300], ['a dearer job stays', atLeast({ minJob: 300 }, 420, 'clogged-toilet'), 420],
  [`a price ${piece.unit} stays`, atLeast({ minJob: 300 }, 60, piece.id), 60], ['their own job is raised', atLeast({ minJob: 300 }, 90, null), 300],
  ['no smallest job', atLeast({}, 60, 'clogged-toilet'), 60], ['no price stays no price', atLeast({ minJob: 300 }, null, 'clogged-toilet'), null]];
let bad = 0; for (const [what, got, want] of rows) if (got !== want) { bad++; console.log('FAIL', what, got, want); }
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
