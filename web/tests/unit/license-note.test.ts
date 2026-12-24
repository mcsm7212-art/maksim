// The "this job needs a contractor license" note in a talk with one pro (lib/license-note.ts).
// Run: npx tsx tests/unit/license-note.test.ts
import { licenseNeeded, SERVICES } from '../../lib/catalog';
import { askedBeyond, type Asked } from '../../lib/license-note';

const free: Asked = { trade: 'plumbing', license: null }, lic: Asked = { trade: 'plumbing', license: '1099871' };
let bad = 0; const fail = (what: string) => { bad++; console.log('FAIL', what); };
// 1) The catalog's own names, in three languages: a note for every job that needs a license, none for the others.
let miss = 0, wrong = 0;
for (const s of SERVICES) for (const n of [s.name, s.ru, s.es]) {
  const hit = askedBeyond(n, free); const need = licenseNeeded(s, null);
  if (need && !hit) { miss++; if (process.argv[2]) console.log('  no note:', n); }
  if (!need && hit) { wrong++; console.log('  wrong note:', n, '→', hit.id); }
}
console.log(`names: ${miss} license jobs without a note, ${wrong} wrong notes`);
if (wrong) fail('a note on a job that needs no license');
if (miss > 12) fail('too many license jobs without a note');
// 2) What people write.
const yes: [string, string][] = [
  ['Can you also change the water heater?', 'tank-water-heater-replacement'], ['заодно поменяйте вотер хитер', 'tank-water-heater-replacement'], ['и водонагреватель поменять', 'tank-water-heater-replacement'],
  ['Fix the toilet and replace the water heater please', 'tank-water-heater-replacement'], ['Además cambiar el calentador de agua', 'tank-water-heater-replacement'], ['нужно заменить бойлер', 'tank-water-heater-replacement'],
  ['Install a tankless water heater', 'tankless-water-heater-installation'], ['установить проточный водонагреватель', 'tankless-water-heater-installation'], ['instalar un calentador sin tanque', 'tankless-water-heater-installation'],
  ['new electrical panel 200 amp', 'panel-upgrade-100a-to-200a'], ['поменять щиток на 200 ампер', 'panel-upgrade-100a-to-200a'], ['install an EV charger in the garage', 'level-2-ev-charger-installation'], ['поставить зарядку для теслы', 'level-2-ev-charger-installation'], ['instalar cargador para carro eléctrico', 'level-2-ev-charger-installation'],
  ['remodel the bathroom', 'bathroom-remodel'], ['ремонт ванной под ключ', 'bathroom-remodel'], ['remodelación de cocina', 'kitchen-remodel'], ['remove a wall between kitchen and living room', 'interior-wall-removal'], ['repipe the whole house', 'whole-house-repipe-pex-copper'], ['заменить все трубы в доме', 'whole-house-repipe-pex-copper'],
  ['build a deck', 'deck-building'], ['построить террасу', 'deck-building'], ['new gas line for the stove', 'gas-line-installation-extension'], ['провести газ к плите', 'gas-line-installation-extension'], ['replace the sewer line', 'sewer-line-repair-replacement'],
];
const no = ['Can you fix the toilet?', 'Капает кран на кухне', 'gotea el grifo de la cocina', 'I shut off the water at the meter', 'выключил воду на счётчике', 'cerré la llave principal', 'The water heater makes noise', 'вотер хитер шумит', 'el calentador no enciende', 'нет горячей воды', 'no hot water',
  'What time can you come tomorrow?', 'Во сколько вы завтра приедете?', '¿A qué hora puede venir mañana?', 'I am in San Mateo near the park', 'Estoy cerca de San Mateo', 'Спасибо, жду вас', 'The code of the gate is 1234', 'у нас есть собака', 'парковка у дома', 'Please replace the kitchen faucet', 'заменить унитаз', 'cambiar el inodoro', 'new garbage disposal', 'mount a TV on the wall', 'повесить телевизор на стену', 'hang shelves', 'change the light switch', 'поменять розетку', 'the bathroom door sticks', 'дверь в ванной не закрывается', 'clogged kitchen sink', 'засор в ванной',
  'I have a 2 bedroom house', 'the pipe under the sink leaks', 'труба под мойкой течёт', 'patch a hole in the wall', 'заделать дыру в стене', 'paint the bedroom wall', 'smell of gas near the stove', 'пахнет газом'];
for (const [w, id] of yes) { const h = askedBeyond(w, free); if (!h) fail(`no note: ${w}`); else if (h.id !== id) console.log(`  other job: ${w} → ${h.id} (expected ${id})`); }
for (const w of no) { const h = askedBeyond(w, free); if (h) fail(`wrong note: ${w} → ${h.id}`); }
for (const [w] of yes) if (askedBeyond(w, lic)) fail(`a licensed pro got a note: ${w}`);
// 3) The pro's own price and smallest job count, as in the search list.
if (!askedBeyond('replace the kitchen faucet', { ...free, prices: { 'faucet-replacement': 1200 } })) fail('own price of $1,200: a note');
if (askedBeyond('replace the kitchen faucet', { ...free, prices: { 'faucet-replacement': 210 } })) fail('own price of $210: no note');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
