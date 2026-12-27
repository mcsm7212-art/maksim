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
  ['remodel the bathroom', 'bathroom-remodel'], ['ремонт ванной под ключ', 'bathroom-remodel'], ['remodelación de cocina', 'kitchen-remodel'], ['remove a wall between kitchen and living room', 'interior-wall-removal'], ['repipe the whole house', 'whole-house-repipe-pex-copper'], ['replace all pipes in the house', 'whole-house-repipe-pex-copper'], ['cambiar toda la tubería de la casa', 'whole-house-repipe-pex-copper'], ['cambiar las tuberías de la casa', 'whole-house-repipe-pex-copper'], ['заменить трубы в доме', 'whole-house-repipe-pex-copper'], ['repipe', 'whole-house-repipe-pex-copper'], ['replace the knob and tube wiring', 'knob-and-tube-wiring-replacement'], ['заменить все трубы в доме', 'whole-house-repipe-pex-copper'],
  ['заменить электрощиток', 'panel-upgrade-100a-to-200a'], ['новый электрощит', 'panel-upgrade-100a-to-200a'], ['replace breaker panel', 'panel-upgrade-100a-to-200a'], ['change my fuse box', 'panel-upgrade-100a-to-200a'], ['cambiar el tablero eléctrico', 'panel-upgrade-100a-to-200a'],
  // a bigger panel FOR an oven or a tub (the oven's own panel is below)
  ['upgrade my panel for a new oven', 'panel-upgrade-100a-to-200a'], ['panel upgrade for hot tub', 'panel-upgrade-100a-to-200a'], ['need a bigger panel for my electric oven', 'panel-upgrade-100a-to-200a'], ['main panel upgrade for new range', 'panel-upgrade-100a-to-200a'], ['I want to upgrade my main panel because of a hot tub', 'panel-upgrade-100a-to-200a'],
  ['ampliar el panel para un horno nuevo', 'panel-upgrade-100a-to-200a'], ['necesito un panel más grande para el horno', 'panel-upgrade-100a-to-200a'], ['увеличить щиток для новой духовки', 'panel-upgrade-100a-to-200a'], ['замена щитка для джакузи и ванны', 'panel-upgrade-100a-to-200a'],
  ['replace the panel', 'panel-upgrade-100a-to-200a'], ['need a new panel in the garage', 'panel-upgrade-100a-to-200a'], ['replace my Zinsco panel', 'panel-upgrade-100a-to-200a'], ['cambiar el panel de la casa', 'panel-upgrade-100a-to-200a'], ['subir el panel a 200 amperes', 'panel-upgrade-100a-to-200a'],
  ['The water heater is old. Please replace the tank', 'tank-water-heater-replacement'], ['El calentador gotea, necesito un tanque nuevo', 'tank-water-heater-replacement'], ['Бойлер течёт. Нужен новый бак', 'tank-water-heater-replacement'],
  ['install a new vanity with a faucet', 'bathroom-vanity-and-sink-installation'], ['install a new bathtub with a drain', 'bathtub-or-shower-installation'], ['старые окна на двойные стеклопакеты', 'window-replacement'], ['replace old single pane windows', 'window-replacement'], ['broken window glass need new window', 'window-replacement'], ['instalar base y paredes de regadera nueva', 'bathtub-or-shower-installation'],
  ['build a deck', 'deck-building'], ['построить террасу', 'deck-building'], ['new gas line for the stove', 'gas-line-installation-extension'], ['провести газ к плите', 'gas-line-installation-extension'], ['replace the sewer line', 'sewer-line-repair-replacement'],
];
const no = ['Can you fix the toilet?', 'заменить автомат в щитке', 'replace a breaker', 'cambiar una pastilla', 'Капает кран на кухне', 'gotea el grifo de la cocina', 'I shut off the water at the meter', 'выключил воду на счётчике', 'cerré la llave principal', 'The water heater makes noise', 'вотер хитер шумит', 'el calentador no enciende', 'нет горячей воды', 'no hot water',
  'What time can you come tomorrow?', 'Во сколько вы завтра приедете?', '¿A qué hora puede venir mañana?', 'I am in San Mateo near the park', 'Estoy cerca de San Mateo', 'Спасибо, жду вас', 'The code of the gate is 1234', 'у нас есть собака', 'парковка у дома', 'Please replace the kitchen faucet', 'заменить унитаз', 'cambiar el inodoro', 'new garbage disposal', 'mount a TV on the wall', 'повесить телевизор на стену', 'hang shelves', 'change the light switch', 'поменять розетку', 'the bathroom door sticks', 'дверь в ванной не закрывается', 'clogged kitchen sink', 'засор в ванной',
  'One pipe in the house needs a new bracket, it rattles at night', 'Necesito cambiar una tubería en la casa', 'Нужно заменить одну трубу в доме', 'поменять трубу', 'заменить трубы в ванной', 'replace a pipe under the house', // (one pipe, or one room: no repipe of the house)
  'new cover for the electrical panel', 'Need a new cover for my breaker panel', 'нужна новая крышка на электрощиток', 'tapa nueva para el tablero eléctrico', 'поменять дверцу щитка', 'label the breaker panel', 'new door for the breaker panel', 'window handle is broken', 'new bracket for the water heater', 'new outlet cover',
  'replace one fence panel', 'replace fence panels', 'replace kitchen cabinet panel', 'replace a broken wall panel', 'fix the shower panel', 'reemplazar panel de la cerca', 'cambiar panel del gabinete', 'замена панели забора', 'поменять панель шкафа', // (no electrical panel)
  'new panel for my shower', 'upgrade the closet panels', 'new control panel for my oven', 'replace the oven control panel', 'fix the panel on my tub', 'upgrade the fence panels', 'cambiar el panel del horno', 'panel nuevo para la regadera', 'поменять панель духовки', 'новая панель для душа', 'replace glass panel in the shower',
  'replace the lattice panel on the deck', 'pegboard panel for the garage', 'install a headboard panel', 'replace a plexiglass panel', 'replace the side panel of the bathtub', 'заменить панель на кухне (фартук)', // (any word the rule does not know names another panel)
  // a small part, or another thing, beside the name of a big job
  'Replace bathroom sink stopper', 'Bathroom sink drain leaks, replace it', 'New pipe under the bathroom sink', 'Install new tub spout', 'Cambiar el desagüe del lavabo del baño', 'Cambiar la regadera', 'Заменить пробку в раковине', 'Новая труба под раковиной в ванной', 'Поменять излив в ванне',
  'replace the vent pipe of the water heater', 'replace the pool pump', 'install a new fence gate', 'поменять пульт от гаражных ворот', 'replace a broken window pane', 'install a new kitchen backsplash', 'fix a crack in the concrete', 'replace the hot tub filter', 'replace the gas hose', 'cambiar el control del garaje', 'replace the deck stairs step',
  'The toilet tank is cracked, I need a new tank', 'My toilet is old. Please replace the tank', 'I need a new tank', 'El tanque del inodoro está roto, necesito un tanque nuevo', 'Унитаз старый. Поменяйте бачок', 'new septic tank', // (a tank alone is no water heater)
  'замена одной трубы в доме', 'замена трубы в доме', 'ремонт трубы в доме', 'заменить кусок трубы в доме', 'заменить две трубы в доме', 'replace one of the pipes in the house', 'replace a few pipes in the house', 'cambiar una de las tuberías de la casa', // (a pipe, not all of them)
  'I have a 2 bedroom house', 'the pipe under the sink leaks', 'труба под мойкой течёт', 'patch a hole in the wall', 'заделать дыру в стене', 'paint the bedroom wall', 'smell of gas near the stove', 'пахнет газом'];
for (const [w, id] of [['replace the breaker panel in the garage', 'panel-upgrade-100a-to-200a'], ['replace the electric panel in the closet', 'panel-upgrade-100a-to-200a'], ['заменить трубы в доме', 'whole-house-repipe-pex-copper'], ['замена труб в доме', 'whole-house-repipe-pex-copper'], ['cambiar las tuberías de la casa', 'whole-house-repipe-pex-copper'], ['new fence', 'new-fence-installation'], ['поставить новый забор', 'new-fence-installation']] as const) if (askedBeyond(w, free)?.id !== id) fail(`${w} → ${askedBeyond(w, free)?.id ?? 'no note'} (expected ${id})`);
for (const [w, id] of yes) { const h = askedBeyond(w, free); if (!h) fail(`no note: ${w}`); else if (h.id !== id) console.log(`  other job: ${w} → ${h.id} (expected ${id})`); }
for (const w of no) { const h = askedBeyond(w, free); if (h) fail(`wrong note: ${w} → ${h.id}`); }
for (const [w] of yes) if (askedBeyond(w, lic)) fail(`a licensed pro got a note: ${w}`);
// 3) A chat (`talk`): most sentences ask for no work, and the wish may stand in the words next to the thing.
const chat: Asked = { ...free, talk: true };
const asked: [string, string][] = [
  ['Can you also change the water heater?', 'tank-water-heater-replacement'], ['поменять вотер хитер', 'tank-water-heater-replacement'], ['¿Puede cambiar también el calentador?', 'tank-water-heater-replacement'],
  ['Can you replace the toilet and the water heater?', 'tank-water-heater-replacement'], ['Поменяйте унитаз и бойлер', 'tank-water-heater-replacement'], ['Cambiar el inodoro y el calentador de agua', 'tank-water-heater-replacement'],
  ['Our heater is old. Can you replace it?', 'tank-water-heater-replacement'], ['Бойлер старый, можете поменять?', 'tank-water-heater-replacement'], ['El calentador ya es viejo, ¿puede cambiarlo?', 'tank-water-heater-replacement'],
  ['Our water heater died, can you put in a new one?', 'tank-water-heater-replacement'], ['Can you install new windows?', 'window-replacement'], ['Крыша протекает, сделаете?', 'roof-repair'], ['Can you put a car charger in the garage?', 'level-2-ev-charger-installation'],
];
const quiet = ['Thank you, the desk looks great.', 'Thanks a lot', 'Great job, thanks', 'How much do you charge?', 'How much do you charge to install a faucet?', 'I have a new phone number', 'This is a new address', 'We just moved into a new house', 'The new owner moved in', 'Happy New Year!',
  'Мы живём в новом доме', 'С Новым годом!', 'Пришлите счёт', 'По счёту NF-1002:', 'Счётчик на улице', 'Поменяйте смеситель, счётчик в подвале', 'Tengo un número nuevo', 'Nos mudamos a una casa nueva', 'El medidor está afuera', '¡Feliz Año Nuevo!',
  'The kitchen was remodeled last year', 'We remodeled the bathroom two years ago', 'Remodelamos el baño el año pasado', 'Крышу делали в прошлом году', 'The roof is fine, please fix the door', 'Park next to the roof entrance', 'There is a blue Tesla in the driveway', "It's a gated community, tell them my name",
  'We have a new water heater, it works fine', 'У нас новый бойлер', 'The water heater is fine. Can you change the day?', 'Бойлер работает, можем поменять время?', 'The main shutoff is by the meter', ...no];
for (const [w, id] of asked) { const h = askedBeyond(w, chat); if (h?.id !== id) fail(`chat: ${w} → ${h?.id ?? 'no note'} (expected ${id})`); }
for (const w of quiet) { const h = askedBeyond(w, chat); if (h) fail(`chat, wrong note: ${w} → ${h.id}`); }
// 4) The pro's own price and smallest job count, as in the search list.
if (!askedBeyond('replace the kitchen faucet', { ...free, prices: { 'faucet-replacement': 1200 } })) fail('own price of $1,200: a note');
if (askedBeyond('replace the kitchen faucet', { ...free, prices: { 'faucet-replacement': 210 } })) fail('own price of $210: no note');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
