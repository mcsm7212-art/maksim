// Everyday queries in three languages must find the right job in the top 3. Run: npx tsx tests/unit/search.test.ts
import { SERVICES } from '../../lib/catalog';
import { searchRanked } from '../../lib/find-jobs';
import { confident } from '../../lib/search';
import { nobodyFor, whoAsked } from '../../lib/who-asked';
const CASES: [string, string][] = [
  // English
  ['leak under sink', 'under-sink-leak-repair'], ['leaking faucet', 'faucet-replacement'], ['dripping tap', 'faucet-replacement'], ['clogged toilet', 'clogged-toilet'],
  ['toilet keeps running', 'running-toilet-repair'], ['no hot water', 'water-heater-repair'], ['water heater leaking', 'water-heater-repair'], ['burst pipe', 'burst-pipe-emergency'],
  ['slow drain in shower', 'sink-tub-or-shower-drain-clearing'], ['replace outlet', 'outlet-replacement'], ['outlet sparks', 'sparking-outlet-or-burning-smell'], ['breaker keeps tripping', 'troubleshooting-tripping-breaker-partial-outage'],
  ['install ceiling fan', 'ceiling-fan-installation'], ['tesla charger', 'level-2-ev-charger-installation'], ['mount tv', 'tv-wall-mounting'], ['ikea assembly', 'furniture-assembly'],
  ['house painting', 'paint-touch-up-one-wall-or-room'], ['interior painting', 'paint-touch-up-one-wall-or-room'], ['wall painting', 'paint-touch-up-one-wall-or-room'], ['painting', 'paint-touch-up-one-wall-or-room'], ['hang a painting', 'pictures-mirrors-and-art-hanging'], ['put up a painting', 'pictures-mirrors-and-art-hanging'], ['paintings on the wall', 'pictures-mirrors-and-art-hanging'],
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
// "New", "replace", "house" and "water" alone name no job, nor do a noise, a smell, "something happens" or how soon it is needed.
const NONE = ['We just moved into a new house', 'Мы живём в новом доме', 'Nos mudamos a una casa nueva', 'I have a 2 bedroom house', 'новый', 'replace',
  'strange noise somewhere', 'mystery noise', 'strange noise in the wall', 'smell in the bathroom', 'шум в стене', 'запах в ванной', 'гул в доме', 'ruido raro en la pared', 'mal olor en el baño', "can't find what is broken", 'weird sound', 'weird smell', 'bad smell', 'emergency', 'emergency repair', 'непонятно кого звать', 'непонятный шум', 'странный запах', 'плохо пахнет',
  'buscar quien arregle', 'ruido extraño en la casa', 'no sé qué pasa', 'que pasó', 'algo raro pasa', 'olor raro', 'emergencia en mi casa'];
for (const q of NONE) { const top = searchRanked(q, null, 3); if (top.length) { fail++; console.log('NOT NOTHING', JSON.stringify(q), '→', top.map((h) => h.s.id).join(', ')); } }
console.log(`${FIRST.length} words that name one job, ${NONE.length} that name none`);
// A part of a thing is not the whole thing: "replace the toilet flapper" is no new toilet, "dryer vent cleaning" no ceiling
// fan. The search may be sure (Enter then opens that list at once) only of one of the jobs named here. 'ask': it must ask;
// 'none': nobody here does it, and the page says so. To ask where a job is named is allowed too, if that job is offered.
const PARTS: [string, string[]][] = [
  ['running-toilet-repair', ['replace toilet flapper', 'toilet flapper', 'fix toilet flapper', 'replace toilet fill valve', 'toilet fill valve', 'replace flush valve', 'toilet handle broken', 'replace toilet handle', 'toilet tank lever', 'replace toilet float', 'заменить клапан в бачке', 'поменять поплавок унитаза', 'заменить арматуру бачка', 'сломалась кнопка слива унитаза', 'поменять кнопку на бачке', 'ремонт бачка унитаза', 'cambiar flotador del inodoro', 'cambiar sapo del inodoro', 'cambiar la palanca del inodoro', 'cambiar válvula de llenado del inodoro']],
  ['ask', ['roof fan', 'монтаж вентилятора на крыше', 'replace toilet seat', 'toilet seat broken', 'toilet seat', 'new toilet seat', 'toilet lid broken', 'cambiar asiento de inodoro', 'asiento del inodoro roto', 'tapa del inodoro', 'cambiar tapa de inodoro', 'заменить сиденье унитаза', 'заменить крышку унитаза', 'сломалась крышка унитаза', 'поменять стульчак', 'установить крышку унитаза', 'bathroom exhaust fan', 'install bathroom exhaust fan', 'replace bathroom fan', 'вытяжной вентилятор в ванной', 'shower door replacement', 'replace shower door', 'shower door glass', 'заменить дверь душевой', 'cambiar puerta de ducha', 'replace light bulb', 'change light bulb', 'поменять лампочку', 'cambiar foco', 'replace sink stopper', 'replace supply line', 'garbage disposal']],
  ['bidet-seat-installation', ['bidet seat', 'install bidet toilet seat', 'установить биде крышку', 'instalar asiento bidé']],
  ['toilet-reseal-wax-ring', ['replace toilet wax ring', 'toilet wax seal', 'cambiar anillo de cera', 'заменить восковое кольцо унитаза']],
  ['toilet-reseal-wax-ring|running-toilet-repair|ask', ['toilet leaking at the base']],
  ['toilet-installation-replacement', ['replace toilet', 'замена унитаза', 'cambiar inodoro', 'new toilet', 'install new toilet', 'поставить новый унитаз']],
  ['none', ['replace dishwasher door handle', 'replace oven door hinges', 'ручка холодильника сломалась', 'puerta de la lavadora rota', 'dryer vent cleaning', 'clean dryer vent', 'почистить вентиляцию сушилки', 'прочистить воздуховод сушилки', 'limpiar ducto de secadora', 'limpieza de ductos', 'duct cleaning', 'air duct cleaning', 'clean ducts', 'чистка вентиляции', 'garage door', 'garage door spring']],
  ['none|ask', ['dryer vent', 'bathroom vent cleaning', 'vent cleaning']],
  ['ceiling-fan-installation', ['ceiling fan', 'install ceiling fan', 'потолочный вентилятор', 'ventilador de techo']],
  ['hvac-filter-replacement', ['hvac filter replacement', 'заменить фильтр вентиляции']],
  ['window-replacement', ['ventana nueva', 'cambiar ventana']],
  ['window-replacement|ask', ['ventana rota']],
  ['shower-valve-cartridge-replacement', ['replace shower handle', 'replace shower cartridge']],
  ['curtain-rods-and-blinds', ['replace shower curtain rod', 'карниз для ванной', 'повесить карниз', 'barra de cortina de baño', 'window blinds', 'install blinds']],
  ['curtain-rods-and-blinds|ask', ['install shower rod']],
  ['showerhead-or-handheld-shower-install', ['replace shower head', 'new shower head']],
  ['bathtub-or-shower-installation', ['install new shower']],
  ['faucet-replacement', ['replace faucet cartridge', 'replace kitchen faucet']],
  ['faucet-replacement|ask', ['replace faucet aerator']],
  ['faucet-replacement|shower-valve-cartridge-replacement|ask', ['заменить картридж смесителя']],
  ['window-and-door-screen-repair', ['replace window screen', 'window screen torn', 'заменить москитную сетку', 'поменять сетку на окне', 'cambiar mosquitero', 'cambiar malla de la ventana']],
  ['window-and-door-screen-repair|ask', ['new screen door']],
  ['door-repair-and-adjustment', ['replace door hinge', 'door hinge broken', 'поменять петли на двери', 'cambiar bisagras de la puerta']],
  ['door-lock-and-hardware-replacement', ['replace door knob', 'door handle broken', 'replace door handle', 'сломалась ручка двери', 'заменить дверную ручку', 'cambiar manija de la puerta', 'perilla de la puerta']],
  ['cabinet-door-and-drawer-fixes', ['replace cabinet hinge', 'kitchen cabinet hinge', 'петля кухонного шкафа', 'bisagra de gabinete']],
  ['cabinet-door-and-drawer-fixes|ask', ['cabinet handles', 'replace drawer slide']],
  ['water-heater-repair', ['replace water heater drain valve', 'water heater relief valve leaking', 'заменить кран на бойлере', 'заменить клапан водонагревателя', 'cambiar la válvula del calentador', 'water heater pilot light', 'replace water heater anode', 'water heater thermocouple', 'water heater element', 'replace water heater element', 'заменить тэн бойлера', 'заменить анод водонагревателя', 'cambiar ánodo del calentador', 'cambiar resistencia del calentador']],
  ['tank-water-heater-replacement', ['replace water heater', 'замена бойлера', 'cambiar calentador']],
  ['light-switch-or-dimmer-replacement|ask', ['replace garbage disposal switch']],
  ['battery-smoke-detector-replacement', ['replace smoke detector battery', 'поменять батарейку в датчике дыма']],
  ['outlet-replacement|ask', ['outlet cover']],
  ['light-switch-or-dimmer-replacement', ['replace light switch']],
  ['ask|electrical-diagnostic-visit', ['ceiling fan light not working']],
  ['under-sink-leak-repair', ['replace p-trap']],
  ['kitchen-sink-installation', ['replace kitchen sink']],
  ['ask|faucet-replacement', ['sink sprayer']],
  ['garbage-disposal-installation', ['replace garbage disposal']],
  ['tile-replacement-a-few-tiles', ['floor tile cracked']],
  ['ask|flooring-installation-per-room', ['replace carpet']],
  ['ask|fence-and-gate-repair', ['fence board']],
  ['deck-board-replacement-small-area', ['deck board']],
  // a smell, a noise or a leak with a thing beside it still names its job
  ['sparking-outlet-or-burning-smell', ['burnt smell', 'something smells burnt', 'olor a quemado', 'пахнет гарью', 'outlet smells']],
  ['shut-off-valve-replacement', ['llave del paso', 'cambiar la llave de paso', 'cerrar el paso del agua']],
  ['leak-detection', ['find a leak', "can't find where the water is coming from", 'найти протечку', 'непонятно откуда течёт', 'buscar una fuga']],
  ['burst-pipe-emergency|ask', ['emergency leak', 'water emergency', 'burst pipe emergency']],
  ['gas-leak-detection-and-repair', ['i smell gaz', 'пахнет гасом', 'huele a gaz']],
  ['water-heater-repair', ['gas boiler leaking', 'газовый котёл течёт']],
  ['none', ['батарея холодная', 'батареи не греют', 'radiator not heating', 'cold radiator', 'el radiador no calienta', 'батарея шумит', 'батарея стучит', 'вентиль на батарее']],
  // water that smells of eggs or sulfur is a matter of the water, the same smell in the air is gas; «запах» is no «запитать»
  ['water-filtration-or-softener-installation', ['вода пахнет тухлыми яйцами', 'tap water smells like rotten eggs', 'el agua huele a huevo podrido']],
  ['gas-leak-detection-and-repair', ['запах серы', 'smells like sulfur', 'huele a azufre', 'smells like rotten eggs']],
  ['sink-tub-or-shower-drain-clearing', ['запах из раковины', 'запах из слива']],
  // "junto" (next to) is no "junta" (a joint), «перекрыли» (shut off) no «перекрытие» (a floor between levels)
  ['new-outlet-new-wire-run', ['poner un enchufe junto a la cama']],
  ['light-fixture-replacement|ask', ['luz junto a la puerta']],
  ['grout-repair-and-regrouting', ['juntas negras en la ducha', 'cambiar las juntas del azulejo']],
  ['shut-off-valve-replacement', ['не могу перекрыть кран', 'перекрыли стояк']],
  ['structural-framing-repair', ['усилить перекрытие']],
];
let parts = 0;
for (const [want, list] of PARTS) for (const q of list) {
  parts++; const hits = searchRanked(q, null, 7), w = want.split('|');
  const got = nobodyFor(q) ? 'none' : whoAsked(q) ? 'who' : confident(hits) ? hits[0].s.id : 'ask';
  if (!w.includes(got) && !(got === 'ask' && hits.slice(0, 3).some((h) => w.includes(h.s.id)))) { fail++; console.log('PART', JSON.stringify(q), '→', got, '| want', want); }
}
console.log(`${parts} phrases about parts of things`);
process.exit(fail ? 1 : 0);
