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
  'install outlet for wet bar', 'sink plug leaking', 'water heater leaking from the drain plug'];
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
