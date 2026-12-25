// A place named among the words of a search: what is a place, and what only looks like one ("800 sf", "Moen 87233").
import { placeIn } from '../../lib/who-asked';
import { cityOf, locCity } from '../../lib/areas';
const rows: [string, string | null, string?][] = [
  ['paint 800 sf', null], ['tile floor 200 sf', null], ['roof 2000 sf', null], ['paint 800sf', null], ['tile 1,200 sf san mateo', 'San Mateo'], ['flooring 1500 sf 94010', '94010'],
  ['clogged toilet sf', 'San Francisco', 'clogged toilet'], ['clogged toilet 94110 sf', '94110', 'clogged toilet'], ['SF 800 tile', 'San Francisco'], ['plumber in SF', 'San Francisco'],
  ['Moen 87233 faucet repair', null], ['replace GE 45606 dimmer', null], ['model 94401 water heater', null], ['faucet model 94401', null], ['clogged toilet 94401', '94401', 'clogged toilet'], ['toilet near 10001', '10001', 'toilet'], ['clogged toilet zip 94010', '94010', 'clogged toilet'], ['засор унитаза 94010', '94010', 'засор унитаза'],
  ['clogged toilet Richmond District San Francisco', 'San Francisco', 'clogged toilet'], ['clogged toilet in the Richmond District', 'San Francisco', 'clogged toilet'], ['outer richmond electrician', 'San Francisco', 'electrician'], ['Richmond SF plumber', 'San Francisco', 'plumber'], ['clogged toilet in Richmond', 'Richmond', 'clogged toilet'],
  ['faucet repair Noe Valley', 'San Francisco', 'faucet repair'], ['faucet repair in Noe Valley, San Francisco', 'San Francisco', 'faucet repair'], ['сантехник ричмонд сан-франциско', 'San Francisco', 'сантехник'],
  ['clogged toilet in Montara', 'Montara', 'clogged toilet'], ['clogged toilet Emerald Hills', 'Emerald Hills', 'clogged toilet'], ['toilet for Byron', null], ['toilet in Byron', 'Byron', 'toilet'], ['cross brace for deck', null], ['clogged toilet south san francisco', 'South San Francisco', 'clogged toilet'],
  ['sunset lamp', null], ['mission style door', null], ['marina dock light', null], ['toilet in San Jose', 'San Jose', 'toilet'], ['install 3 sconces sj', 'San Jose', 'install 3 sconces'],
];
let bad = 0;
for (const [q, loc, rest] of rows) { const r = placeIn(q); const ok = (r?.loc ?? null) === loc && (rest === undefined || r?.rest === rest); if (!ok) { bad++; console.log('FAIL', q, '->', r, 'wanted', loc, rest); } }
if (cityOf('94110 SF') !== 'San Francisco' || locCity('SF') !== 'San Francisco' || cityOf('near sf') !== 'San Francisco') { bad++; console.log('FAIL cityOf', cityOf('94110 SF'), locCity('SF')); }
console.log(bad ? `${bad} failed` : `${rows.length} places read rightly`); process.exit(bad ? 1 : 0);
