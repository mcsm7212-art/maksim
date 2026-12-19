// Search check: everyday phrases (from the 14 Dec 2026 audit and more) and the first service the site suggests.
// Run from web/:  node --experimental-strip-types tests/search/phrases.mjs
import { readFileSync } from 'node:fs';
import { rank } from '../../lib/search.ts';
import { dangerOf, gasDanger } from '../../lib/danger.ts';

const raw = JSON.parse(readFileSync(new URL('../../lib/services.json', import.meta.url)));
const es = JSON.parse(readFileSync(new URL('../../lib/services-es.json', import.meta.url)));
const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SERVICES = []; const seen = new Set();
for (const t of raw.trades) for (const g of t.groups) for (const [name, ru] of g.items) {
  let id = slug(name); if (seen.has(id)) id = `${t.id}-${id}`; seen.add(id);
  SERVICES.push({ id, trade: t.id, group: g.name, groupRu: g.ru, groupEs: es.groups[g.name] ?? g.name, name, ru, es: es.services[name] ?? name });
}
const DRAIN = 'sink-tub-or-shower-drain-clearing', CLOG_WC = 'clogged-toilet', SEWER = 'main-sewer-line-clearing', UNDER = 'under-sink-leak-repair', HEATER = 'water-heater-repair';
// phrase → acceptable first suggestions ('GAS' = the gas-leak warning must show; 'ELEC' / 'FLOOD' = the fire-or-shock
// or the water warning must show, the suggestions stay)
const CASES = [
  ['my kitchen sink is backed up', [DRAIN]], ['toilet overflowing', [CLOG_WC]], ["toilet won't flush", [CLOG_WC, 'running-toilet-repair']],
  ['water coming up in the tub when I flush', [SEWER]], ['slow bathroom sink', [DRAIN]], ['leak under kitchen sink', [UNDER]],
  ['water heater leaking', [HEATER]], ['I need a new water heater', ['tank-water-heater-replacement', 'tankless-water-heater-installation']],
  ['no hot water', [HEATER]], ['toilet keeps running', ['running-toilet-repair']], ['clogged toilet', [CLOG_WC]], ['sewer backing up', [SEWER]],
  ['need a camera inspection', ['sewer-camera-inspection']], ['garbage disposal humming', ['garbage-disposal-repair']],
  ['leaky faucet', ['faucet-replacement', UNDER]], ['low water pressure', ['plumbing-diagnostic-visit', 'pressure-regulator-prv-replacement']],
  ['install a new faucet', ['faucet-replacement']], ['dishwasher leaking', [UNDER, 'leak-detection', 'plumbing-diagnostic-visit']],
  ['outlet is dead', ['troubleshooting-tripping-breaker-partial-outage', 'electrical-diagnostic-visit', 'outlet-replacement']],
  ['breaker keeps tripping', ['troubleshooting-tripping-breaker-partial-outage']], ['mount a TV', ['tv-wall-mounting']],
  ['no tengo agua caliente', [HEATER]], ['el inodoro está tapado', [CLOG_WC]], ['fuga debajo del fregadero', [UNDER]],
  ['забился унитаз', [CLOG_WC]], ['течёт под раковиной', [UNDER]], ['нет горячей воды', [HEATER]], ['засорилась раковина', [DRAIN]],
  ['пахнет газом', 'GAS'], ['huele a gas', 'GAS'], ['I smell gas', 'GAS'],
  // more ways to say the same things
  ['gurgling sink', [DRAIN]], ['sink gurgles', [DRAIN]], ['раковина булькает', [DRAIN]], ['el fregadero gorgotea', [DRAIN]],
  ['kitchen sink clogged', [DRAIN]], ['sink draining slowly', [DRAIN]], ['shower drain is slow', [DRAIN]], ["bathtub won't drain", [DRAIN]],
  ['toilet overflowed', [CLOG_WC]], ['all drains are backing up', [SEWER]], ['water pressure is low in the whole house', ['plumbing-diagnostic-visit', 'pressure-regulator-prv-replacement']],
  ['раковина плохо уходит вода', [DRAIN]], ['медленно уходит вода в ванной', [DRAIN]], ['слабый напор воды', ['plumbing-diagnostic-visit', 'pressure-regulator-prv-replacement']],
  ['посудомойка течёт', [UNDER, 'leak-detection', 'plumbing-diagnostic-visit']], ['унитаз переполнился', [CLOG_WC]],
  ['el lavabo drena lento', [DRAIN]], ['poca presión de agua', ['plumbing-diagnostic-visit', 'pressure-regulator-prv-replacement']],
  ['el fregadero está tapado', [DRAIN]], ['la lavavajillas gotea', [UNDER, 'leak-detection', 'plumbing-diagnostic-visit']],
  // words that must not be read as a symptom
  ['pressure washing the driveway', ['pressure-washing']], ['back up generator', ['generator-transfer-switch-or-interlock']], ['door is slow to close', ['door-repair-and-adjustment']],
  ['tankless flush', ['tankless-flush-and-descaling']], ['replace toilet', ['toilet-installation-replacement']], ['ev charger', ['level-2-ev-charger-installation']],
  ['seismic gas shut-off valve', ['seismic-gas-shut-off-valve']], ['gas line for a new stove', ['gas-line-installation-extension']],
  // typos (18 Dec 2026): a word the search does not know is read as the closest known one; known words stay as typed
  ['plumer', ['plumbing-diagnostic-visit']], ['toilit clogged', [CLOG_WC]], ['water heatr leaking', [HEATER]], ['laek under the sink', [UNDER]],
  ['celing fan', ['ceiling-fan-installation']], ['dishwaher leaking', [UNDER, 'leak-detection', 'plumbing-diagnostic-visit']], ['interuptor roto', ['light-switch-or-dimmer-replacement']],
  ['wiring', ['knob-and-tube-wiring-replacement', 'aluminum-wiring-remediation', 'hot-tub-or-spa-wiring']], ['tree root in sewer', [SEWER, 'sewer-camera-inspection']],
  // a trade instead of a job: the pro's diagnostic visit or hourly work
  ['plumber', ['plumbing-diagnostic-visit']], ['electrician', ['electrical-diagnostic-visit']], ['handyman', ['small-repairs-hourly']],
  ['сантехник', ['plumbing-diagnostic-visit']], ['электрик', ['electrical-diagnostic-visit']], ['муж на час', ['small-repairs-hourly']], ['plomero', ['plumbing-diagnostic-visit']],
  ['electrical wiring repair', ['electrical-diagnostic-visit']], ['течь под раковиной', [UNDER]],
  // sparks, smoke or water: a short warning first
  ['sparks from outlet', 'ELEC'], ['burning smell from outlet', 'ELEC'], ['outlet hot to the touch', 'ELEC'], ['water dripping into the light fixture', 'ELEC'],
  ['искрит розетка', 'ELEC'], ['sale humo del enchufe', 'ELEC'],
  ['pipe burst in the basement', 'FLOOD'], ['потоп в ванной', 'FLOOD'], ['se inundó la cocina', 'FLOOD'], ['water everywhere in the kitchen', 'FLOOD'],
  // a wet outlet in three languages, both word orders (Codex review of the home work, 18 Dec 2026)
  ['wet outlet', 'ELEC'], ['outlet is wet', 'ELEC'], ['enchufe mojado', 'ELEC'], ['le entró agua al enchufe', 'ELEC'], ['мокрая розетка', 'ELEC'],
  ['вода попала в розетку', 'ELEC'], ['залило розетку', 'ELEC'], ['outlet melted', 'ELEC'], ['water leak near outlet', 'ELEC'],
  // third review: words between "wet" and the outlet, soaked/on fire after it, both orders in Spanish and Russian
  ['wet electrical outlet', 'ELEC'], ['water in electrical outlet', 'ELEC'], ['wet wall socket', 'ELEC'], ['outlet is soaked', 'ELEC'],
  ['outlet on fire', 'ELEC'], ['fire in the outlet', 'ELEC'], ['water heater leaking onto outlet', 'ELEC'], ['enchufe se mojó', 'ELEC'],
  ['el enchufe se quemó', 'ELEC'], ['fuego en el tablero', 'ELEC'], ['розетка влажная', 'ELEC'], ['розетка горит', 'ELEC'],
  ['загорелась розетка', 'ELEC'], ['капает на розетку', 'ELEC'], ['течет с потолка на люстру', 'ELEC'],
  ['на кухне горит розетка', 'ELEC'], ['розетка на кухне горит', 'ELEC'], ['горят провода', 'ELEC'], ['проводка загорелась, лампа погасла', 'ELEC'],
  ['сырая розетка', 'ELEC'], ['розетка в ванной влажная', 'ELEC'], ['dripping from the outlet', 'ELEC'], ['капает из розетки', 'ELEC'],
  ['течёт из розетки', 'ELEC'], ['капает с люстры', 'ELEC'], ['огонь из розетки', 'ELEC'], ['Se quemó el enchufe', 'ELEC'],
  ['se me quemó el enchufe', 'ELEC'], ['se está quemando el enchufe', 'ELEC'],
  ['Загорелся выключатель света', 'ELEC'], ['Помогите с мокрой розеткой', 'ELEC'], ['Из розетки течёт', 'ELEC'], ['из розетки идёт пламя', 'ELEC'],
  ['El enchufe de la lámpara se quemó', 'ELEC'], ['Se quemaron el foco y el enchufe', 'ELEC'],
  ['провода в мокрой стене', 'ELEC'], ['у розетки на кухне огонь', 'ELEC'], ['переключатель света загорелся', 'ELEC'], ['se fundió el enchufe', 'ELEC'],
  ['Из розетки в ванной течёт', 'ELEC'], ['Огонь под щитком', 'ELEC'], ['Огонь возле розетки', 'ELEC'], ['Из розетки на кухне идёт пламя', 'ELEC'],
  ['Пламя из переключателя света', 'ELEC'], ['El enchufe se fundió', 'ELEC'], ['El contacto se fundió', 'ELEC'], ['Se quemaron el foco y un enchufe', 'ELEC'],
  ['Se fundieron las bombillas y el enchufe', 'ELEC'], ['в сыром щитке гаража', 'ELEC'], ['se quemaron los focos y el enchufe', 'ELEC'],
  ['se quemaron los focos y el enchufe está caliente', 'ELEC'],
  ['Gas leak alarm activated', 'GAS'], ['El detector de fuga de gas empezó a sonar', 'GAS'], ['Датчик утечки газа постоянно пищит', 'GAS'],
  ['la alarma de gas no deja de sonar', 'GAS'], ['there is a beeping CO alarm in the hall', 'GAS'],
  ['el foco ya se fundió y el enchufe echa chispas', 'ELEC'], ['пламя идёт прямо из розетки', 'ELEC'], ['проводка охвачена огнём', 'ELEC'],
  ['I smell something burning near the outlet', 'ELEC'], ['el enchufe se está quemando', 'ELEC'], ['se está derritiendo el enchufe', 'ELEC'],
  ['электрощит горит', 'ELEC'], ['из электрощита идёт дым', 'ELEC'],
  ['burst water pipe', 'FLOOD'], ['water pipe just burst', 'FLOOD'], ['water is coming through the ceiling', 'FLOOD'], ['нас заливают соседи', 'FLOOD'],
  ["gas leak detector won't stop beeping", 'GAS'], ["gas leak detector's going off", 'GAS'], ['gas leak alarm sounded', 'GAS'],
  ['gas leak detector is flashing red and beeping', 'GAS'], ['gas leak detector detected a leak', 'GAS'], ['el detector de fuga de gas se ha activado', 'GAS'],
  ['датчик утечки газа сигналит', 'GAS'], ['датчик газа начал пищать', 'GAS'], ['my gas line is leaking', 'GAS'], ['huelo gas en la cocina', 'GAS'],
  ['huele mucho a gas', 'GAS'], ['se está escapando el gas', 'GAS'], ['утечка природного газа', 'GAS'], ['пахнет природным газом', 'GAS'], ['сработал датчик CO', 'GAS'],
  ['my gas leak detector is going off', 'GAS'], ['carbon monoxide alarm going off', 'GAS'], ['el detector de gas está sonando', 'GAS'], ['сработал датчик газа', 'GAS'],
  // eighth review of the home work: alarms, leaks and smells said other ways; fire, melting and water at the wiring; bursts and floods
  ['gas leak detection system is going off', 'GAS'], ['сработала система контроля утечки газа', 'GAS'], ["gas leak detector won't stop buzzing", 'GAS'],
  ['my gas leak detector found a leak', 'GAS'], ['gas leak detector is showing a leak', 'GAS'], ['el detector de fuga de gas detectó una fuga', 'GAS'],
  ['alarma de fuga de gas activada', 'GAS'], ['датчик утечки газа не перестаёт пищать', 'GAS'], ['датчик утечки газа подаёт звуковой сигнал', 'GAS'],
  ['carbon monoxide detected', 'GAS'], ['CO detected', 'GAS'], ['my gas line has a leak', 'GAS'], ['there is a leak in the gas line', 'GAS'],
  ['strong odor of gas', 'GAS'], ['the gas pipe is hissing', 'GAS'], ['sale gas de la estufa', 'GAS'], ['se está fugando el gas', 'GAS'],
  ['huele a huevos podridos', 'GAS'], ['утекает газ', 'GAS'], ['газом пахнет на кухне', 'GAS'], ['воняет газом', 'GAS'], ['из плиты идет газ', 'GAS'],
  ['газовая плита пропускает газ', 'GAS'],
  ['gas stove smells like burning plastic', 'ELEC'], ['огонь идёт по проводам', 'ELEC'], ['по проводам пошёл огонь', 'ELEC'], ['пламя из-за розетки', 'ELEC'],
  ['розетку охватило пламя', 'ELEC'], ['power strip is smoking', 'ELEC'], ['water dripping from a recessed light', 'ELEC'], ['water dripping from ceiling fan', 'ELEC'],
  ["smells like something's burning", 'ELEC'], ['se está derritiendo el foco', 'ELEC'], ['se incendió la lámpara', 'ELEC'], ['sale humo de la bombilla', 'ELEC'],
  ['huele a plástico quemado en el enchufe', 'ELEC'], ['el enchufe se me quemó', 'ELEC'], ['плавится розетка', 'ELEC'], ['розетка расплавилась', 'ELEC'],
  ['горячая розетка', 'ELEC'], ['вода течёт через розетку', 'ELEC'], ['вода попала внутрь розетки', 'ELEC'],
  ['water line burst', 'FLOOD'], ['pipes burst', 'FLOOD'], ['water is coming through my ceiling', 'FLOOD'], ['water all over the floor', 'FLOOD'],
  ['basement is filling with water', 'FLOOD'], ['reventó la tubería', 'FLOOD'], ['se me reventó una tubería', 'FLOOD'], ['hay agua por todas partes', 'FLOOD'],
  ['нас затапливает', 'FLOOD'], ['нас топят соседи', 'FLOOD'], ['с потолка льётся вода', 'FLOOD'],
  ['check gas leak detector, it is beeping', 'GAS'], ['датчик газа, кажется, сломался, пищит', 'GAS'], ['el detector de gas no funciona y huele a gas', 'GAS'],
  // ninth review: a valve that leaks gas, propane, sulfur, a check that found a leak, hot outlets, water out of the ceiling
  ['травит газовый кран', 'GAS'], ['газовый кран травит', 'GAS'], ['my gas stove smells like sulfur', 'GAS'], ['gas leak check found a leak', 'GAS'],
  ['my new gas leak detection system is going off', 'GAS'], ['my new gas leak detector found a leak', 'GAS'], ['I smell propane in my kitchen', 'GAS'],
  ['se me escapa el gas de la estufa', 'GAS'], ['на кухне пахнет тухлыми яйцами', 'GAS'], ['my water heater smells like rotten eggs', 'GAS'],
  ['the pilot light is out and I smell gas', 'GAS'],
  ['el enchufe funciona pero echa humo', 'ELEC'], ['burning power strip', 'ELEC'], ['the outlet is very hot', 'ELEC'], ['розетка сильно греется', 'ELEC'],
  ['греется розетка', 'ELEC'], ['el enchufe se calienta', 'ELEC'],
  ['water is coming out of my ceiling', 'FLOOD'], ['с потолка вода льётся', 'FLOOD'],
  // tenth review (regressions of the ninth): a water heater or the house that smells, a hot outlet said other ways
  ['El calentador de agua huele a huevo podrido', 'GAS'], ['No hot water and the house smells like rotten eggs', 'GAS'],
  ['нет горячей воды и в доме пахнет тухлыми яйцами', 'GAS'], ['газовый кран пропускает', 'GAS'],
  ['El enchufe de la cocina está muy caliente', 'ELEC'], ['El enchufe está cada vez más caliente', 'ELEC'], ['el enchufe no funciona pero sale humo', 'ELEC'],
  // eleventh review: an alarm that won't stop, no smoke but heat, the garage that smells
  ["Gas leak alarm won't stop, need help", 'GAS'], ['No hot water now the garage has a rotten egg smell', 'GAS'], ['need a plumber, gas leak detector found a leak', 'GAS'],
  ["Outlet isn't smoking but it's extremely hot", 'ELEC'], ['розетка не искрит, но сильно греется', 'ELEC'], ['розетка не искрит, но плавится', 'ELEC'],
  ['El enchufe no echa chispas pero se calienta mucho', 'ELEC'], ['no sparks and smoke from the outlet', 'ELEC'],
  // twelfth review: "without sparks" can mean they always come; an alarm that keeps going off after a check
  ['my gas leak detector shows no leaks but keeps going off', 'GAS'], ["can't plug anything into the outlet without sparks", 'ELEC'],
  ["I can't use the outlet without smoke coming out", 'ELEC'], ['no puedo conectar nada sin chispas', 'ELEC'], ['розеткой невозможно пользоваться без искр', 'ELEC'],
  // Short typos next to other words ("leek" with "sink" used to stay as typed and "leek in ceiling" found a ceiling fan).
  ['sink leek', [UNDER]], ['leek under sink', [UNDER]], ['leek in ceiling', ['leak-detection', 'pipe-leak-repair']],
];
// planned work that only sounds like danger: no warning at all
const CALM = ['install flood-light', 'install flood-sensor', 'instalar alarma de humo cerca del enchufe', 'замена щита и дымового датчика',
  'замена датчика протечки воды возле розетки', 'не горит люстра', 'горит индикатор на щитке', 'cambiar foco quemado', 'ceiling light keeps burning out bulbs',
  'install fire alarm panel', 'outlet near fireplace', 'выбивает автомат когда включаю чайник',
  'install smoke detector', 'flood light installation', 'replace smoke alarm batteries', 'датчик дыма поменять', 'detector de humo nuevo',
  'install arc fault breaker', 'flood sensor installation', 'замена проводки и розетки', 'instalar calentador de agua y enchufe', 'water heater and outlet install',
  'install water sensor near panel', 'датчик дыма возле щитка', 'чистка дымохода и замена розетки', 'установить водонагреватель и розетку', 'замена водопровода',
  'датчик протечки воды', 'bomba de agua y tablero', 'spark plug replacement',
  'после замены выключателя горит свет', 'при выключенном выключателе горит люстра', 'индикатор на щитке горит', 'установить выключатель с датчиком влажности',
  'заменить розетку в сырой комнате', 'cambiar un foco que se quemó', 'el foco se quemó', 'instalar enchufe para detector de incendios',
  'instalar enchufe para alarma contra incendios', 'install a leak detector near the outlet', 'install water leak sensor near outlet',
  'install outlet for wet bar', 'sink plug leaking', 'water heater leaking from the drain plug',
  'Замена розетки в очень влажном помещении', 'Погас огонь в камине, розетка сломана', 'Instalar sensor de fugas de agua junto al enchufe',
  'Install outlet for wet/dry shop vac', 'Install a gas leak sensor', 'установить датчик утечки газа', 'instalar detector de gas',
  'переключатель душа течёт', 'se fundió el foco', 'розетка в сыром подвале', 'установка розеток во влажных помещениях', 'replace CO detector',
  'CO alarm is not going off during test', 'Mi detector de gas no suena', 'Не сработал датчик газа при проверке', 'Instalar alarmas de fuga de gas',
  'Установить сигнализацию утечки газа', 'После замены выключателя свет горит постоянно', 'Установить розетку в мокрой кухонной зоне',
  'Поставить розетку в комнате с влажным воздухом', 'В розетке в течение дня нет напряжения', 'Se fundió el foco y el enchufe funciona bien',
  'the gas alarm stopped beeping', 'CO detector chirping', 'датчик газа не работает', 'el foco está quemado', 'los focos están quemados',
  'se quemaron los focos y el enchufe funciona bien', 'огонь на плите возле розетки', 'el foco del baño se fundió', 'el foco ya se fundió',
  'заменить выключатель в сыром доме', 'поставить розетку в сыром коридоре', 'la alarma de gas dejó de sonar', 'датчик газа перестал пищать',
  'install a gas leak detection system', 'установка системы контроля утечки газа', 'install outlet in a wet area', 'install outlet with wet location cover',
  'установить розетку с защитой от воды', 'install flood protection', 'gas water heater leaking', 'gas furnace leaking water', 'заливают фундамент',
  'no gas detected', "my CO detector hasn't gone off during testing", 'la alarma de gas ha dejado de sonar', 'gas heater smells musty',
  'install gas line leak sensor', 'gas line leak detector installation', 'gas line leak test', 'need to replace a leaking gas water heater', 'из плиты не идёт газ',
  'el enchufe funciona pero el foco del baño se fundió', 'instalar alarmas de inundación', 'установка датчика потопа', 'у нас плохо топят',
  'нужно подключить горячий провод к выключателю', 'install ceiling fan', 'replace recessed lights', 'junction box replacement',
  'gas leak sensor is broken', 'gas leak sensor is not going off', 'датчик утечки газа не работает', 'проверить датчик утечки газа', 'el detector de gas no funciona',
  'поменять датчик утечки газа', 'сколько стоит датчик утечки газа', 'how much is a gas leak detector', 'install a ceiling fan and smoke/CO detector',
  'install smoke and CO alarm and ceiling fan', 'gas line leak test found no leaks', "my gas leak detector didn't find a leak", 'install propane leak detector',
  'instalar enchufe para el calentador de agua caliente', 'hot water smells like rotten eggs', 'el agua huele a huevo podrido', 'вода пахнет тухлыми яйцами',
  "no gas smell but the stove won't light", 'газовый кран не пропускает', 'the hot wire is loose',
  'газовая колонка пропускает воду', "gas leak test showed no leaks but the pilot light won't stay lit", 'hot water has a sulfur odor',
  'Need a propane leak detector for my RV', 'Need a gas leak detector', 'El enchufe no funciona pero no sale humo', 'outlet not working, no sparks or smoke',
  'розетка не искрит, но не работает', 'instalar enchufe para agua caliente',
  'hot water in my apartment smells like rotten eggs', 'well water is cloudy and smells like rotten eggs', 'вода в квартире пахнет тухлыми яйцами',
  'el agua de mi casa huele a huevo podrido', 'necesito un detector de gas', 'outlet near the stove which is hot',
  "my CO detector won't stop chirping every 60 seconds", 'my hot water started smelling like rotten eggs', 'hot water is starting to smell like rotten eggs',
  'el agua del fregadero huele a huevo podrido', 'вода после фильтра пахнет тухлыми яйцами', 'вода стала пахнуть тухлыми яйцами'];
let bad = 0;
for (const [q, want] of CASES) {
  if (want === 'GAS') { const ok = gasDanger(q); if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} ${q} → ${ok ? 'gas warning' : 'no gas warning'}`); continue; }
  if (want === 'ELEC' || want === 'FLOOD') { const d = dangerOf(q); const ok = d === want.toLowerCase(); if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} ${q} → ${d ?? 'no'} warning`); continue; }
  if (gasDanger(q)) { bad++; console.log(`BAD ${q} → gas warning on planned work`); continue; }
  const top = rank(SERVICES, q).slice(0, 3).map((h) => `${h.s.id}(${h.score})`);
  const ok = want.includes(top[0]?.split('(')[0]);
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${q} → ${top.join(', ') || 'nothing'}`);
}
for (const q of CALM) { const d = dangerOf(q); if (d) bad++; console.log(`${d ? 'BAD' : 'ok '} ${q} → ${d ? `${d} warning on planned work` : 'no warning'}`); }
const all = CASES.length + CALM.length;
console.log(`\n${all - bad} of ${all} right`);
process.exit(bad ? 1 : 0);
