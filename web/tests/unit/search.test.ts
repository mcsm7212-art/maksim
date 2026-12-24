// Everyday queries in three languages must find the right job in the top 3. Run: npx tsx tests/unit/search.test.ts
import { SERVICES, searchRanked } from '../../lib/catalog';
const CASES: [string, string][] = [
  // English
  ['leak under sink', 'under-sink-leak-repair'], ['leaking faucet', 'faucet-replacement'], ['dripping tap', 'faucet-replacement'], ['clogged toilet', 'clogged-toilet'],
  ['toilet keeps running', 'running-toilet-repair'], ['no hot water', 'water-heater-repair'], ['water heater leaking', 'water-heater-repair'], ['burst pipe', 'burst-pipe-emergency'],
  ['slow drain in shower', 'sink-tub-or-shower-drain-clearing'], ['replace outlet', 'outlet-replacement'], ['outlet sparks', 'sparking-outlet-or-burning-smell'], ['breaker keeps tripping', 'troubleshooting-tripping-breaker-partial-outage'],
  ['install ceiling fan', 'ceiling-fan-installation'], ['tesla charger', 'level-2-ev-charger-installation'], ['mount tv', 'tv-wall-mounting'], ['ikea assembly', 'furniture-assembly'],
  ['hole in wall', 'drywall-patch-and-repair'], ['door does not close', 'door-repair-and-adjustment'], ['gas smell', 'gas-leak-detection-and-repair'], ['kitchen remodel', 'kitchen-remodel'],
  ['replace main water line', 'water-service-line-replacement-meter-to-house'], ['water line from meter to house', 'water-service-line-replacement-meter-to-house'],
  // Russian
  ['течёт под раковиной', 'under-sink-leak-repair'], ['течёт смеситель', 'faucet-replacement'], ['смеситель', 'faucet-replacement'], ['заменить кран на кухне', 'faucet-replacement'],
  ['засор унитаза', 'clogged-toilet'], ['забилась раковина', 'sink-tub-or-shower-drain-clearing'], ['бачок постоянно течёт', 'running-toilet-repair'], ['бойлер не греет', 'water-heater-repair'],
  ['нет горячей воды', 'water-heater-repair'], ['прорвало трубу', 'burst-pipe-emergency'], ['искрит розетка', 'sparking-outlet-or-burning-smell'], ['поменять розетку', 'outlet-replacement'],
  ['выбивает автомат', 'troubleshooting-tripping-breaker-partial-outage'], ['нет света', 'troubleshooting-tripping-breaker-partial-outage'], ['повесить телевизор', 'tv-wall-mounting'], ['собрать шкаф', 'bed-or-wardrobe-assembly'],
  ['дырка в стене', 'drywall-patch-and-repair'], ['зарядка для теслы', 'level-2-ev-charger-installation'], ['пахнет газом', 'gas-leak-detection-and-repair'], ['ремонт ванной под ключ', 'bathroom-remodel'],
  ['замена трубы от счётчика до дома', 'water-service-line-replacement-meter-to-house'], ['мейн лайн воды', 'water-service-line-replacement-meter-to-house'],
  // Spanish
  ['fuga debajo del fregadero', 'under-sink-leak-repair'], ['gotea la llave', 'faucet-replacement'], ['cambiar grifo', 'faucet-replacement'], ['inodoro tapado', 'clogged-toilet'],
  ['el inodoro no para', 'running-toilet-repair'], ['no hay agua caliente', 'water-heater-repair'], ['calentador gotea', 'water-heater-repair'], ['tubo reventado', 'burst-pipe-emergency'],
  ['desagüe tapado', 'sink-tub-or-shower-drain-clearing'], ['cambiar enchufe', 'outlet-replacement'], ['enchufe echa chispas', 'sparking-outlet-or-burning-smell'], ['se bota la pastilla', 'troubleshooting-tripping-breaker-partial-outage'],
  ['instalar ventilador de techo', 'ceiling-fan-installation'], ['cargador para carro eléctrico', 'level-2-ev-charger-installation'], ['colgar televisión', 'tv-wall-mounting'], ['armar muebles', 'furniture-assembly'],
  ['hoyo en la pared', 'drywall-patch-and-repair'], ['pintar un cuarto', 'paint-touch-up-one-wall-or-room'], ['olor a gas', 'gas-leak-detection-and-repair'], ['remodelar cocina', 'kitchen-remodel'],
];
const ids = new Set(SERVICES.map((s) => s.id));
let fail = 0;
for (const [q, id] of CASES) {
  if (!ids.has(id)) { console.log('UNKNOWN id', id); fail++; continue; }
  const top = searchRanked(q, null, 3).map((h) => h.s.id);
  const ok = top.includes(id);
  if (!ok) { fail++; console.log('MISS', JSON.stringify(q), '→', top.join(', ') || '(nothing)', '| want', id); }
}
console.log(`${CASES.length - fail}/${CASES.length} queries find the right job in the top 3`);
// These name one job: it comes first.
const FIRST: [string, string][] = [
  ['фасет', 'faucet-replacement'], ['поменять фасет', 'faucet-replacement'], ['капает кран', 'faucet-replacement'], ['течёт кран', 'faucet-replacement'], ['замена унитаза', 'toilet-installation-replacement'],
  ['Заменить сифон', 'under-sink-leak-repair'], ['cambiar el sifón', 'under-sink-leak-repair'], ['Replace the showerhead', 'showerhead-or-handheld-shower-install'], ['Заменить герметик в душе', 'tub-and-shower-re-caulking'],
  ['Add an outlet', 'new-outlet-new-wire-run'], ['Добавить розетку', 'new-outlet-new-wire-run'], ['Agregar un enchufe', 'new-outlet-new-wire-run'],
  ['Lights flicker', 'electrical-diagnostic-visit'], ['Свет мигает', 'electrical-diagnostic-visit'], ['La luz parpadea', 'electrical-diagnostic-visit'], ['нет света', 'troubleshooting-tripping-breaker-partial-outage'],
  ['заменить электрощиток', 'panel-upgrade-100a-to-200a'], ['change my fuse box', 'panel-upgrade-100a-to-200a'], ['заменить автомат в щитке', 'breaker-replacement'],
  ['Connect a gas stove', 'gas-appliance-hookup-range-dryer'], ['Подключить электрическую сушилку', '240v-appliance-circuit-range-dryer-oven'], ['huele a gas', 'gas-leak-detection-and-repair'],
  ['Мало горячей воды', 'water-heater-repair'], ['Pilot light goes out', 'water-heater-repair'], ['Water comes up from the drain', 'main-sewer-line-clearing'], ['water is coming through the ceiling', 'leak-detection'],
  ['новый пол', 'flooring-installation-per-room'], ['poner piso nuevo', 'flooring-installation-per-room'], ['Заменить окно', 'window-replacement'], ['Заделать дыру', 'drywall-patch-and-repair'], ['Fix a crack', 'drywall-patch-and-repair'],
];
for (const [q, id] of FIRST) { const top = searchRanked(q, null, 3); if (top[0]?.s.id !== id) { fail++; console.log('NOT FIRST', JSON.stringify(q), '→', top.map((h) => h.s.id).join(', ') || '(nothing)', '| want', id); } }
// "New", "replace", "house" and "water" alone name no job.
const NONE = ['We just moved into a new house', 'Мы живём в новом доме', 'Nos mudamos a una casa nueva', 'I have a 2 bedroom house', 'новый', 'replace'];
for (const q of NONE) { const top = searchRanked(q, null, 3); if (top.length) { fail++; console.log('NOT NOTHING', JSON.stringify(q), '→', top.map((h) => h.s.id).join(', ')); } }
console.log(`${FIRST.length} words that name one job, ${NONE.length} that name none`);
process.exit(fail ? 1 : 0);
