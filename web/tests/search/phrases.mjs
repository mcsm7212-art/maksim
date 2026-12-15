// Search check: everyday phrases (from the 14 Dec 2026 audit and more) and the first service the site suggests.
// Run from web/:  node --experimental-strip-types tests/search/phrases.mjs
import { readFileSync } from 'node:fs';
import { rank } from '../../lib/search.ts';
import { gasDanger } from '../../lib/danger.ts';

const raw = JSON.parse(readFileSync(new URL('../../lib/services.json', import.meta.url)));
const es = JSON.parse(readFileSync(new URL('../../lib/services-es.json', import.meta.url)));
const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SERVICES = []; const seen = new Set();
for (const t of raw.trades) for (const g of t.groups) for (const [name, ru] of g.items) {
  let id = slug(name); if (seen.has(id)) id = `${t.id}-${id}`; seen.add(id);
  SERVICES.push({ id, trade: t.id, group: g.name, groupRu: g.ru, groupEs: es.groups[g.name] ?? g.name, name, ru, es: es.services[name] ?? name });
}
const DRAIN = 'sink-tub-or-shower-drain-clearing', CLOG_WC = 'clogged-toilet', SEWER = 'main-sewer-line-clearing', UNDER = 'under-sink-leak-repair', HEATER = 'water-heater-repair';
// phrase → acceptable first suggestions ('GAS' = the gas-leak warning must show)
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
];
let bad = 0;
for (const [q, want] of CASES) {
  if (want === 'GAS') { const ok = gasDanger(q); if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} ${q} → ${ok ? 'gas warning' : 'no gas warning'}`); continue; }
  if (gasDanger(q)) { bad++; console.log(`BAD ${q} → gas warning on planned work`); continue; }
  const top = rank(SERVICES, q).slice(0, 3).map((h) => `${h.s.id}(${h.score})`);
  const ok = want.includes(top[0]?.split('(')[0]);
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${q} → ${top.join(', ') || 'nothing'}`);
}
console.log(`\n${CASES.length - bad} of ${CASES.length} right`);
process.exit(bad ? 1 : 0);
