// Service search in English, Spanish and Russian, for everyday words ("течёт под раковиной", "fuga debajo del fregadero",
// "outlet sparks"). Works in the browser and on the server, no network.
// 1) words are normalized and cut to a stem, so "смеситель", "смесителя" and "смесители" match each other;
// 2) everyday concepts (leak, faucet, clog, no hot water…) point to the catalog services that fix them;
// 3) the rest of the score comes from the service names in all three languages.

export type Searchable = { id: string; trade: string; name: string; ru: string; es: string; group: string; groupRu: string; groupEs: string };

/** Lower case, no accents (й becomes и), only letters and digits, single spaces. */
export const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zа-я0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// norm() writes й as и, so "новый" comes here as "новыи".
const RU_END = /(иями|ями|ами|ого|его|ому|ему|ыми|ими|иеи|ия|ие|ии|ыи|ои|ая|яя|ое|ее|ые|ых|их|ую|юю|ом|ем|ам|ям|ах|ях|ов|ев|еи|ет|ит|ут|ют|ат|ят|ла|ло|ли|ть|ти|а|я|о|е|и|ы|у|ю|ь)$/;
const STOP = new Set(['the', 'and', 'for', 'with', 'my', 'is', 'in', 'of', 'a', 'to', 'it', 'on', 'not', 'de', 'la', 'el', 'en', 'los', 'las', 'del', 'mi', 'que', 'se', 'no', 'por', 'con', 'una', 'un', 'y', 'у', 'в', 'на', 'и', 'с', 'не', 'по', 'под', 'из', 'для', 'мне', 'меня', 'нужно', 'надо', 'need', 'help', 'please', 'necesito', 'ayuda']);
export function stem(w: string): string {
  if (w.startsWith('кроват')) return 'кроват'; // "кровать" (a bed) cut to "кров" would also be "кровля" (a roof)
  if (/[а-я]/.test(w)) { let s = w; for (let i = 0; i < 2 && s.length > 4 && RU_END.test(s); i++) s = s.replace(RU_END, ''); return s.length === 4 ? s.replace(/[аеиоуыюяь]$/, '') : s; }
  let s = w;
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  if (s.length > 4 && s.endsWith('es')) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith('s')) s = s.slice(0, -1);
  if (s.length > 4 && /[aoe]$/.test(s)) s = s.slice(0, -1); // spanish gender/plural endings, english silent e
  return s;
}
const stems = (s: string) => norm(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map(stem).filter((w) => w.length >= 2);
// Words that only begin alike: a doorbell is no door, "wash the driveway" no washer.
const APART = new Set(['doorbell door', 'wash washer', 'showerhead shower', 'vent ventilador', 'vent ventan', 'крышк крыш', 'clean cleanout', 'door doorknob', 'cort cortin', 'bomb bombill', 'ламп лампочк']); // a vent is no fan and no window, крышка (a lid) no крыша (a roof)
const same = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)) && !APART.has(`${a} ${b}`) && !APART.has(`${b} ${a}`));

// Everyday concepts → services. Triggers are stems (any of them). `need` = another concept that must also be present.
type Concept = { k: string; t: string[]; s: Record<string, number>; need?: string[] };
const C: Concept[] = [
  // objects
  { k: 'faucet', t: ['faucet', 'tap', 'смесител', 'кран', 'фасет', 'фосет', 'фаусет', 'grifo', 'llave', 'mezclador'], s: { 'faucet-replacement': 6 } },
  { k: 'sink', t: ['sink', 'раковин', 'мойк', 'умывальник', 'синк', 'fregader', 'lavab', 'lavaman', 'tarja'], s: { 'kitchen-sink-installation': 2, 'under-sink-leak-repair': 1 } },
  { k: 'toilet', t: ['toilet', 'унитаз', 'бачок', 'бачк', 'стульчак', 'тойлет', 'туалет', 'inodor', 'excusad', 'taza', 'bano'], s: { 'toilet-installation-replacement': 3, 'running-toilet-repair': 3 } },
  { k: 'heater', t: ['heater', 'boiler', 'hot water', 'горячая вода', 'горячую воду', 'бойлер', 'водонагревател', 'нагревател', 'хитер', 'хиттер', 'вотерхитер', 'calentador', 'газовая колонк', 'газовую колонк', 'boiler', 'agua caliente', 'tankles', 'проточн', 'танклес', 'тенклес'], s: { 'water-heater-repair': 5, 'tank-water-heater-replacement': 3 } },
  { k: 'pipe', t: ['pipe', 'труб', 'пайп', 'tuberi', 'tubo', 'cano'], s: { 'pipe-leak-repair': 4 } },
  { k: 'mainline', t: ['main line', 'main water', 'water main', 'water service', 'service line', 'meter', 'счетчик', 'счётчик', 'митер', 'мейн', 'маин', 'от счетчик', 'linea principal', 'línea principal', 'medidor', 'toma principal'], s: { 'water-service-line-replacement-meter-to-house': 8 } },
  { k: 'drain', t: ['drain', 'слив', 'сток', 'канализац', 'дрейн', 'desague', 'drenaj', 'cañeri'], s: { 'sink-tub-or-shower-drain-clearing': 4 } },
  { k: 'sewer', t: ['sewer', 'канализац', 'суер', 'сьюер', 'alcantarill', 'drenaje principal'], s: { 'main-sewer-line-clearing': 5, 'sewer-camera-inspection': 2 } },
  { k: 'shower', t: ['shower', 'душ', 'шауэр', 'шавер', 'ducha', 'regadera'], s: { 'shower-valve-cartridge-replacement': 4, 'showerhead-or-handheld-shower-install': 2 } },
  { k: 'tub', t: ['tub', 'bathtub', 'ванн', 'бафтаб', 'батаб', 'tina', 'banera'], s: { 'sink-tub-or-shower-drain-clearing': 2, 'tub-and-shower-re-caulking': 2 } },
  { k: 'disposal', t: ['disposal', 'garburator', 'измельчител', 'диспоузер', 'диспозер', 'диспозал', 'диспоузал', 'triturador'], s: { 'garbage-disposal-repair': 4, 'garbage-disposal-installation': 3 } },
  { k: 'dishwasher', t: ['dishwasher', 'посудомо', 'дишвошер', 'дишвашер', 'lavavajill', 'lavaplat'], s: { 'dishwasher-installation': 6 } },
  { k: 'washer', t: ['washer', 'washing machine', 'стиральн', 'стиралк', 'lavadora'], s: { 'washing-machine-hookup': 6 } },
  { k: 'gas', t: ['gas', 'газ'], s: { 'gas-leak-detection-and-repair': 5, 'gas-line-installation-extension': 2 } },
  { k: 'outlet', t: ['outlet', 'socket', 'plug', 'розетк', 'аутлет', 'enchuf', 'tomacorrient', 'contacto'], s: { 'outlet-replacement': 6, 'gfci-outlet-installation': 2 } },
  { k: 'switch', t: ['switch', 'dimmer', 'выключател', 'диммер', 'свитч', 'apagador', 'interruptor'], s: { 'light-switch-or-dimmer-replacement': 6 } },
  { k: 'light', t: ['light', 'lamp', 'fixture', 'светильник', 'свет', 'лампа', 'лампочк', 'bombill', 'люстр', 'lampara', 'luz', 'foco'], s: { 'light-fixture-replacement': 5, 'recessed-lighting': 1 } },
  { k: 'fan', t: ['fan', 'вентилятор', 'ventilador'], s: { 'ceiling-fan-installation': 6 } },
  { k: 'breaker', t: ['breaker', 'автомат', 'пробк', 'брейкер', 'брекер', 'панел', 'выбива', 'щиток', 'щит', 'электрощит', 'предохранител', 'panel', 'breaker', 'fuse', 'pastilla', 'interruptor automatic', 'tablero', 'fusible'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6, 'breaker-replacement': 3, 'panel-upgrade-100a-to-200a': 1 } },
  { k: 'ev', t: ['ev', 'tesla', 'charger', 'зарядк', 'электромобил', 'cargador', 'electric car', 'carro electric', 'auto electric'], s: { 'level-2-ev-charger-installation': 6 } },
  { k: 'power', t: ['power', 'нет свет', 'без свет', 'без электр', 'электричеств', 'no hay luz', 'sin luz', 'electricidad', 'outage'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6 } },
  { k: 'tv', t: ['tv', 'television', 'телевизор', 'тв', 'televis', 'tele'], s: { 'tv-wall-mounting': 6 } },
  { k: 'furniture', t: ['furniture', 'ikea', 'мебел', 'шкаф', 'кроват', 'mueble', 'armar', 'cama'], s: { 'furniture-assembly': 5, 'bed-or-wardrobe-assembly': 3 } },
  { k: 'shelf', t: ['shelf', 'shelv', 'полк', 'repisa', 'estant'], s: { 'shelves-installation': 6 } },
  { k: 'drywall', t: ['drywall', 'hole in wall', 'дыр', 'гипсокартон', 'драйвол', 'драйвалл', 'шитрок', 'стен', 'pared', 'tablaroca', 'hoyo', 'agujero'], s: { 'drywall-patch-and-repair': 6 } },
  { k: 'paint', t: ['paint', 'покрас', 'краск', 'маляр', 'pintar', 'pintur', 'pintor'], s: { 'paint-touch-up-one-wall-or-room': 6 } },
  { k: 'door', t: ['door', 'двер', 'puerta'], s: { 'door-repair-and-adjustment': 5, 'interior-door-replacement-pre-hung': 2 } },
  { k: 'lock', t: ['lock', 'замок', 'замк', 'cerradur', 'chapa'], s: { 'door-lock-and-hardware-replacement': 6 } },
  { k: 'fence', t: ['fence', 'gate', 'забор', 'калитк', 'фенс', 'cerca', 'barda', 'reja'], s: { 'fence-and-gate-repair': 4, 'new-fence-installation': 3 } },
  { k: 'kitchen', t: ['kitchen', 'кухн', 'cocina'], s: { 'kitchen-remodel': 2 } },
  { k: 'bathroom', t: ['bathroom', 'ванн', 'туалет', 'bano'], s: { 'bathroom-remodel': 2 } },
  { k: 'new', t: [], s: {} }, // filled from REPLACE below: "new", "change", "поставить", "cambiar"
  { k: 'panel', t: ['panel', 'щиток', 'щитк', 'щит', 'электрощит', 'панел', 'tablero', '200 amp', '200a', '200 ампер', '200 а', 'breaker box', 'fuse box', 'caja de breaker', 'caja de fusible', 'caja electric', 'centro de carga', 'load center'], s: {} },
  // The panel itself is named ("breaker panel"), or one breaker in it («автомат в щитке»).
  { k: 'panelbox', t: ['breaker panel', 'breaker box', 'fuse box', 'electrical panel', 'electric panel', 'электрощит', 'электрическ щит', 'panel electric', 'tablero electric', 'caja de breaker', 'caja de fusible', 'caja electric', 'centro de carga', 'load center'], s: {} },
  { k: 'onebreaker', t: ['автомат', 'пробк', 'брейкер', 'брекер', 'pastilla', 'a breaker', 'breaker in', 'breaker switch', 'bad breaker'], s: {} },
  { k: 'tankless', t: ['tankles', 'проточн', 'sin tanque', 'танклес', 'тенклес'], s: { 'tankless-water-heater-installation': 6 } },
  { k: 'repipe', t: ['repip', 're pipe', 'all the pipes', 'all pipes', 'все труб', 'всех труб', 'todas las tuberias', 'toda la tuberia'], s: { 'whole-house-repipe-pex-copper': 9 } },
  { k: 'gasline', t: ['gas line', 'gas pipe', 'провести газ', 'подвести газ', 'проложить газ', 'газовую линию', 'газовую трубу', 'газовая линия', 'linea de gas', 'tuberia de gas'], s: { 'gas-line-installation-extension': 9 } },
  { k: 'wallout', t: ['remove a wall', 'remove the wall', 'remove wall', 'take down a wall', 'take out a wall', 'knock down a wall', 'knock out a wall', 'снести стен', 'снос стен', 'убрать стен', 'перенести стен', 'quitar una pared', 'quitar la pared', 'tumbar una pared', 'tumbar la pared', 'tirar una pared'], s: { 'interior-wall-removal': 10 } },
  { k: 'deck', t: ['deck', 'террас', 'дек', 'дека', 'деку'], s: { 'deck-building': 2, 'deck-board-replacement-small-area': 3 } },
  { k: 'build', t: ['build', 'постро', 'строительств', 'construir'], s: {} },
  { k: 'roof', t: ['roof', 'крыш', 'кровл', 'кровельщик', 'руф', 'techo', 'tejado'], s: { 'roof-repair': 6 } },
  { k: 'roofer', t: ['roofer', 'кровельщик', 'techador'], s: { 'roof-repair': 4 } }, // "кров…" alone is also a bed
  { k: 'techo', t: ['techo'], s: {} },
  { k: 'ceiling', t: ['ceiling', 'потолок', 'потолк', 'cielo raso'], s: {} },
  { k: 'window', t: ['window', 'окно', 'окна', 'окон', 'ventan'], s: { 'window-replacement': 2, 'window-and-door-screen-repair': 2 } },
  { k: 'tile', t: ['tile', 'tiler', 'плитка', 'плитку', 'плитки', 'плиточник', 'кафел', 'azulej', 'loseta'], s: { 'tile-replacement-a-few-tiles': 5, 'grout-repair-and-regrouting': 4 } },
  { k: 'wood', t: ['carpenter', 'carpentry', 'плотник', 'столяр', 'carpinter'], s: { 'small-repairs-hourly': 4, 'baseboard-and-trim-repair': 3, 'cabinet-door-and-drawer-fixes': 3, 'door-repair-and-adjustment': 3 } },
  { k: 'smoke', t: ['smoke detector', 'smoke alarm', 'detector', 'датчик дым', 'детектор', 'смок', 'пищит', 'detector de humo', 'alarma'], s: { 'battery-smoke-detector-replacement': 4, 'hardwired-smoke-and-co-detectors': 3 } },
  { k: 'wholehome', t: ['ремонт квартир', 'ремонт дома', 'ремонт в квартир', 'home remodel', 'house remodel', 'home renovation', 'remodelar casa', 'remodelar la casa', 'remodelacion de casa'], s: { 'kitchen-remodel': 8, 'bathroom-remodel': 8, 'flooring-installation-per-room': 7, 'drywall-installation-whole-room': 6 } },
  { k: 'doorbell', t: ['doorbell', 'door bell', 'дверной звонок', 'дверного звонка', 'видеозвон', 'timbre'], s: { 'video-doorbell-installation': 5, 'electrical-diagnostic-visit': 5 } },
  { k: 'showerhead', t: ['showerhead', 'shower head', 'лейк', 'cabezal de ducha', 'cabezal de la ducha', 'cabeza de la ducha', 'regadera de mano'], s: { 'showerhead-or-handheld-shower-install': 14 } },
  { k: 'gasappl', t: ['gas stove', 'gas range', 'gas dryer', 'gas cooktop', 'gas oven', 'газовая плита', 'газовую плиту', 'газовой плиты', 'газовая сушилка', 'газовую сушилку', 'estufa de gas', 'secadora de gas', 'horno de gas'], s: {} },
  { k: 'elecappl', t: ['electric dryer', 'electric range', 'electric stove', 'electric oven', 'электрическую сушилк', 'электрическая сушилк', 'электросушилк', 'электроплит', 'электрическую плит', 'secadora electric', 'estufa electric', 'horno electric'], s: { '240v-appliance-circuit-range-dryer-oven': 12 } },
  { k: 'crack', t: ['crack', 'трещин', 'треснул', 'griet'], s: { 'drywall-patch-and-repair': 2 } },
  { k: 'trap', t: ['p trap', 'sink trap', 'сифон', 'sifon'], s: { 'under-sink-leak-repair': 7 } },
  { k: 'floor', t: ['floor', 'flooring', 'пол', 'ламинат', 'паркет', 'piso'], s: {} },
  { k: 'ice', t: ['ice maker', 'icemaker', 'ice', 'лед', 'льд', 'льдогенератор', 'hielo'], s: { 'fridge-water-line-ice-maker': 6 } },
  { k: 'caulk', t: ['caulk', 'recaulk', 'герметик', 'силикон', 'sellador', 'silicon'], s: { 'caulking-kitchen-bath-windows': 6, 'tub-and-shower-re-caulking': 5 } },
  { k: 'drinking', t: ['drinking water', 'water filter', 'питьев', 'фильтр для вод', 'agua potable', 'filtro de agua', 'filtro para agua'], s: { 'reverse-osmosis-system': 7, 'water-filtration-or-softener-installation': 6 } },
  { k: 'smells', t: ['smells', 'пахнет', 'воняет', 'huele', 'huelo', 'huelen'], s: {} }, // known words: "huele" is no typo of "hielo"
  { k: 'water', t: ['water', 'вода', 'agua'], s: {} },
  { k: 'gassensor', t: ['датчик газа', 'датчик утечки газа', 'сигнализатор газа', 'gas detector', 'gas alarm', 'gas sensor', 'detector de gas', 'sensor de gas'], s: { 'hardwired-smoke-and-co-detectors': 8 } },
  // Parts of a thing: the words then ask for the part, not for the whole thing. "Replace the toilet flapper" is a repair of
  // the tank and no new toilet; which job does it is said in COMBO below, or here when the word belongs to one thing only.
  { k: 'flapper', t: ['flapper', 'fill valve', 'flush valve', 'ballcock', 'valvula de llenado', 'valvula de descarga'], s: { 'running-toilet-repair': 14 } },
  { k: 'innards', t: ['flapper', 'fill valve', 'flush valve', 'ballcock', 'float', 'handle', 'lever', 'button', 'chain', 'поплав', 'арматур', 'клапан', 'кнопк', 'рычаг', 'flotador', 'sapo', 'pera', 'palanca', 'manija', 'boton', 'valvula de llenado', 'valvula de descarga'], s: {} },
  { k: 'seat', t: ['seat', 'lid', 'сиден', 'крышк', 'стульчак', 'asiento', 'tapa del inodoro', 'tapa de inodoro', 'tapa para inodoro', 'tapa del excusad', 'tapa del bano', 'tapa de bano'], s: {} },
  { k: 'bidet', t: ['bidet', 'биде'], s: { 'bidet-seat-installation': 12 } },
  { k: 'waxring', t: ['wax ring', 'wax seal', 'wax gasket', 'восков', 'anillo de cera', 'sello de cera'], s: { 'toilet-reseal-wax-ring': 18 } },
  { k: 'heatpart', t: ['anode', 'thermocouple', 'element', 'thermostat', 'pilot', 'igniter', 'burner', 'анод', 'тэн', 'тен', 'термопар', 'термостат', 'горелк', 'запальник', 'фитил', 'anodo', 'termopar', 'resistencia', 'elemento', 'termostato', 'piloto'], s: {} },
  // a valve on the heater itself; "the hot water valve" is one on a pipe
  { k: 'tank', t: ['heater', 'boiler', 'бойлер', 'водонагревател', 'нагревател', 'хитер', 'хиттер', 'calentador'], s: {} },
  { k: 'valve', t: ['valve', 'клапан', 'кран', 'valvula', 'llave'], s: {} },
  { k: 'mesh', t: ['screen', 'сетк', 'malla'], s: {} },
  { k: 'bugscreen', t: ['москитн', 'mosquiter', 'mosquito screen', 'bug screen'], s: { 'window-and-door-screen-repair': 12 } },
  { k: 'hinge', t: ['hinge', 'петл', 'петел', 'bisagra'], s: { 'door-repair-and-adjustment': 4, 'cabinet-door-and-drawer-fixes': 4 } },
  { k: 'knob', t: ['knob', 'doorknob', 'handle', 'ручк', 'ручек', 'manija', 'perilla', 'picaporte', 'pomo'], s: { 'door-lock-and-hardware-replacement': 2 } },
  { k: 'cabinet', t: ['cabinet', 'cupboard', 'кухонного шкаф', 'кухонный шкаф', 'кухонном шкаф', 'кухонных шкаф', 'шкафчик', 'gabinete', 'alacena'], s: {} },
  { k: 'curtain', t: ['curtain', 'blind', 'карниз', 'штор', 'занавес', 'жалюзи', 'cortina', 'persiana'], s: { 'curtain-rods-and-blinds': 16 } },
  { k: 'bulb', t: ['bulb', 'лампочк', 'bombill', 'foco'], s: { 'small-repairs-hourly': 7 } },
  { k: 'lightswitch', t: ['light switch', 'выключатель свет', 'выключателя свет', 'interruptor de luz', 'interruptor de la luz', 'apagador de luz', 'apagador de la luz'], s: { 'light-switch-or-dimmer-replacement': 8 } },
  // a fan in the wall or ceiling of a bathroom or over a stove is no ceiling fan: the catalog has no job for it, so the page asks
  { k: 'bathfan', t: ['exhaust fan', 'bathroom fan', 'bath fan', 'vent fan', 'extractor fan', 'range hood', 'вытяжк', 'вытяжн', 'extractor', 'ventilador de bano', 'ventilador del bano', 'campana de cocina'], s: { 'small-repairs-hourly': 10, 'electrical-diagnostic-visit': 10 } },
  { k: 'duct', t: ['duct', 'ducto', 'conducto', 'воздуховод', 'ventilacion', 'vent'], s: {} }, // known words: "ducto" is no typo of "ducha"
  // problems / symptoms
  // a trade word alone ("plumber", "сантехник", "electricista"): that trade's diagnostic visit leads, so the search shows its pros
  { k: 'plumber', t: ['plumber', 'plumbing', 'сантехник', 'пламбер', 'plomer', 'fontaner'], s: { 'plumbing-diagnostic-visit': 4 } },
  { k: 'electrician', t: ['electrician', 'electrical', 'электрик', 'електрик', 'electricist'], s: { 'electrical-diagnostic-visit': 4 } },
  { k: 'handyman', t: ['handyman', 'handy man', 'мастер на час', 'муж на час', 'мастер на все руки', 'хендимен', 'manitas', 'milusos'], s: { 'small-repairs-hourly': 4 } },
  { k: 'leak', t: ['leak', 'drip', 'water under', 'water on the floor', 'puddle', 'wet floor', 'течет', 'течь', 'теч', 'протек', 'протечк', 'капа', 'капл', 'подтека', 'вода под', 'лужа', 'мокро', 'fuga', 'gote', 'gotea', 'escap', 'agua debajo', 'agua bajo', 'charco', 'mojad'], s: { 'leak-detection': 2, 'pipe-leak-repair': 2 } },
  { k: 'clog', t: ['clog', 'block', 'засор', 'забил', 'забит', 'не уход', 'не слива', 'tapad', 'tapo', 'atascad', 'atasc',
    // backed up, slow or overflowing is a clog too ("my kitchen sink is backed up", "slow bathroom sink", "toilet overflowing")
    'backed up', 'backing up', 'overflow', 'slow', 'sluggish', 'медленно', 'плохо уход', 'плохо слива', 'переполн', 'выливается', 'lento', 'despacio', 'desbord', 'rebals',
    // a gurgling sink or drain is a drain problem (a partial clog or the vent), not a new sink
    'gurgl', 'булька', 'бульк', 'gorgote', 'gorgoteo'],
    s: { 'sink-tub-or-shower-drain-clearing': 5 } },
  // several drains at once, or water coming up in the tub when the toilet flushes: the main sewer line
  { k: 'mainsewer', t: ['comes up', 'comes back up', 'coming up', 'поднимается из слив', 'лезет из слив', 'sale del desague', 'sube por el desague', 'all drains', 'all the drains', 'every drain', 'several drains', 'multiple drains', 'when i flush', 'when we flush', 'when flushing', 'when the toilet flushes',
    'все слив', 'несколько слив', 'когда смыва', 'при смыве', 'todos los desagues', 'varios desagues', 'cuando jalo', 'cuando le jalo', 'al jalar'], s: { 'main-sewer-line-clearing': 14, 'sewer-camera-inspection': 3 } },
  { k: 'pwash', t: ['pressure wash', 'power wash', 'высокого давления', 'мойка давлен', 'мойк керхер', 'керхер', 'lavado a presion', 'hidrolavad'], s: { 'pressure-washing': 12 } },
  { k: 'generator', t: ['generator', 'генератор', 'generador'], s: { 'generator-transfer-switch-or-interlock': 6 } },
  { k: 'descale', t: ['flush', 'descal', 'промыв', 'накип', 'descalcific', 'sarro'], s: {} },
  // low water pressure: first find out why (one tap or the whole house), then maybe the pressure regulator
  { k: 'pressure', t: ['water pressure', 'pressure is low', 'low pressure', 'weak pressure', 'напор', 'давление вод', 'presion de agua', 'presion del agua', 'poca presion', 'baja presion'],
    s: { 'plumbing-diagnostic-visit': 8, 'pressure-regulator-prv-replacement': 6 } },
  { k: 'more', t: ['add', 'another', 'extra outlet', 'additional', 'one more', 'добав', 'дополнительн', 'еще одн', 'agreg', 'anadir', 'otro', 'adicional'], s: {} },
  { k: 'flicker', t: ['flicker', 'blink', 'dim', 'мига', 'мерца', 'моргает', 'parpad', 'parpade'], s: {} },
  { k: 'dead', t: ['not turn on', 'wont turn on', 'won t turn on', 'doesn t turn on', 'not work', 'doesn t work', 'not working', 'is out', 'are out', 'не включа', 'не работа', 'не горит', 'no enciende', 'no prende', 'no funciona'], s: {} },
  { k: 'hookup', t: ['connect', 'hook', 'hookup', 'подключ', 'conect'], s: {} },
  { k: 'noise', t: ['knock', 'bang', 'rattl', 'noise', 'noisy', 'loud', 'стуч', 'гудят', 'гудит', 'шумят', 'шумит', 'golpe', 'ruido'], s: {} },
  { k: 'running', t: ['running', 'runs', 'не набира', 'постоянно теч', 'не перестает', 'no para'], s: { 'running-toilet-repair': 4 } },
  { k: 'nohot', t: ['no hot', 'not enough hot', 'out of hot', 'нет горяч', 'мало горяч', 'не хватает горяч', 'pilot light', 'запальник', 'poca agua caliente', 'piloto', 'не грее', 'холодн', 'no calienta', 'sin agua caliente', 'no hay agua caliente', 'agua fria'], s: { 'water-heater-repair': 10 } },
  { k: 'spark', t: ['spark', 'burn', 'smell', 'искрит', 'искр', 'гар', 'горит', 'дым', 'chispa', 'quemad', 'olor'], s: { 'sparking-outlet-or-burning-smell': 6 } },
  { k: 'rusty', t: ['rusty water', 'brown water', 'ржавая вод', 'agua oxidada', 'agua cafe'], s: { 'plumbing-diagnostic-visit': 7, 'water-heater-repair': 5 } },
  { k: 'burst', t: ['filling with water', 'water everywhere', 'вода везде', 'agua por todas partes', 'burst', 'flood', 'прорв', 'лопнул', 'потоп', 'залив', 'revent', 'inund'], s: { 'burst-pipe-emergency': 7 } },
  { k: 'remodel', t: ['remodel', 'renovat', 'ремонт под ключ', 'реконструкц', 'remodel', 'renovac'], s: { 'kitchen-remodel': 3, 'bathroom-remodel': 3 } },
];
// Object + symptom combinations that point to one exact job.
const COMBO: { need: string[]; s: Record<string, number> }[] = [
  // parts (see above)
  { need: ['innards', 'toilet'], s: { 'running-toilet-repair': 18 } },
  { need: ['seat', 'toilet'], s: { 'small-repairs-hourly': 9 } }, // no job of its own: the page asks which one
  { need: ['heatpart', 'heater'], s: { 'water-heater-repair': 22 } },
  { need: ['valve', 'tank'], s: { 'water-heater-repair': 16 } },
  { need: ['mesh', 'window'], s: { 'window-and-door-screen-repair': 18 } },
  { need: ['mesh', 'door'], s: { 'window-and-door-screen-repair': 18 } },
  { need: ['hinge', 'door'], s: { 'door-repair-and-adjustment': 12 } },
  { need: ['hinge', 'cabinet'], s: { 'cabinet-door-and-drawer-fixes': 16 } },
  { need: ['knob', 'door'], s: { 'door-lock-and-hardware-replacement': 16 } },
  { need: ['knob', 'cabinet'], s: { 'cabinet-door-and-drawer-fixes': 16 } },
  { need: ['fan', 'techo'], s: { 'ceiling-fan-installation': 12 } }, // "ventilador de techo": there techo is the ceiling
  { need: ['sink', 'kitchen', 'new'], s: { 'kitchen-sink-installation': 3 } },
  { need: ['disposal', 'new'], s: { 'garbage-disposal-installation': 6 } },
  { need: ['tile', 'crack'], s: { 'tile-replacement-a-few-tiles': 5 } },
  { need: ['floor', 'new'], s: { 'flooring-installation-per-room': 6 } },
  { need: ['floor', 'leak'], s: { 'leak-detection': 6, 'pipe-leak-repair': 4 } },
  { need: ['window', 'new'], s: { 'window-replacement': 5 } },
  { need: ['caulk', 'shower'], s: { 'tub-and-shower-re-caulking': 10 } },
  { need: ['caulk', 'tub'], s: { 'tub-and-shower-re-caulking': 8 } },
  { need: ['water', 'ceiling'], s: { 'leak-detection': 8, 'pipe-leak-repair': 7, 'roof-repair': 6 } },
  { need: ['doorbell', 'dead'], s: { 'electrical-diagnostic-visit': 8 } },
  { need: ['power', 'light'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6 } },
  { need: ['outlet', 'more'], s: { 'new-outlet-new-wire-run': 12 } },
  { need: ['light', 'flicker'], s: { 'electrical-diagnostic-visit': 14 } },
  { need: ['light', 'dead'], s: { 'electrical-diagnostic-visit': 9 } },
  { need: ['gasappl', 'hookup'], s: { 'gas-appliance-hookup-range-dryer': 14 } },
  { need: ['gasappl', 'new'], s: { 'gas-appliance-hookup-range-dryer': 12 } },
  { need: ['paint', 'roof'], s: { 'paint-touch-up-one-wall-or-room': 9 } }, // "techo" is a ceiling too
  { need: ['pipe', 'noise'], s: { 'plumbing-diagnostic-visit': 10 } },
  { need: ['burst', 'new'], s: { 'leak-detection': 5 } }, // a flood sensor to install: ask, no emergency
  { need: ['panel', 'new'], s: { 'panel-upgrade-100a-to-200a': 9 } },
  { need: ['panelbox', 'new'], s: { 'panel-upgrade-100a-to-200a': 12 } },
  { need: ['onebreaker', 'new'], s: { 'breaker-replacement': 8 } },
  { need: ['heater', 'new'], s: { 'tank-water-heater-replacement': 4 } },
  { need: ['deck', 'build'], s: { 'deck-building': 8 } },
  { need: ['deck', 'new'], s: { 'deck-building': 5 } },
  { need: ['leak', 'sink'], s: { 'under-sink-leak-repair': 14 } },
  { need: ['leak', 'faucet'], s: { 'faucet-replacement': 11, 'under-sink-leak-repair': 6 } },
  { need: ['leak', 'toilet'], s: { 'running-toilet-repair': 8, 'toilet-reseal-wax-ring': 7 } },
  { need: ['leak', 'heater'], s: { 'water-heater-repair': 8, 'tank-water-heater-replacement': 6 } },
  { need: ['leak', 'pipe'], s: { 'pipe-leak-repair': 10 } },
  { need: ['mainline', 'pipe'], s: { 'water-service-line-replacement-meter-to-house': 14 } },
  { need: ['mainline', 'leak'], s: { 'water-service-line-replacement-meter-to-house': 10, 'leak-detection': 4 } },
  { need: ['leak', 'shower'], s: { 'shower-valve-cartridge-replacement': 10 } },
  { need: ['leak', 'roof'], s: { 'roof-repair': 8 } },
  { need: ['leak', 'ceiling'], s: { 'leak-detection': 8, 'pipe-leak-repair': 7, 'roof-repair': 6 } },
  { need: ['clog', 'toilet'], s: { 'clogged-toilet': 14 } },
  { need: ['descale', 'heater'], s: { 'tankless-flush-and-descaling': 10 } },
  // a leaking dishwasher: the hookup under the sink or a leak search, not a new dishwasher
  { need: ['dishwasher', 'leak'], s: { 'under-sink-leak-repair': 12, 'leak-detection': 6, 'plumbing-diagnostic-visit': 4 } },
  { need: ['clog', 'sink'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['clog', 'shower'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['clog', 'tub'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['running', 'toilet'], s: { 'running-toilet-repair': 10 } },
  { need: ['spark', 'outlet'], s: { 'sparking-outlet-or-burning-smell': 10 } },
  { need: ['power', 'breaker'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6 } },
  { need: ['nohot', 'heater'], s: { 'water-heater-repair': 6 } },
  { need: ['gas', 'leak'], s: { 'gas-leak-detection-and-repair': 10 } },
  { need: ['gas', 'spark'], s: { 'gas-leak-detection-and-repair': 10 } },
];
const REPLACE = ['replac', 'new', 'install', 'chang', 'swap', 'upgrad', 'замен', 'нов', 'постав', 'установ', 'помен', 'сменит', 'cambi', 'nuev', 'instal', 'reemplaz', 'poner'];
const ANYWHERE = ['house', 'home', 'дом', 'casa', 'hogar', 'water', 'вода', 'agua'];
const REPAIR = ['repair', 'fix', 'почин', 'ремонт', 'отремонт', 'устран', 'arregl', 'repar', 'compon'];

/** The words ask for something new or replaced ("change the water heater", "поставить розетку"), not only name a thing. */
export const asksNew = (query: string) => { const qs = stems(query); return REPLACE.some((t) => qs.some((w) => same(w, stem(norm(t))))); };

export type Hit<S> = { s: S; score: number };
// The names of the jobs and the trigger words are cut to stems once and kept: a phone reads what is typed after every pause.
type Cut = { name: string[]; group: string[]; en: string; ru: string; es: string };
const CUT = new WeakMap<Searchable, Cut>();
const cutOf = (s: Searchable): Cut => { let c = CUT.get(s); if (!c) { c = { name: stems(`${s.name} ${s.ru} ${s.es}`), group: stems(`${s.group} ${s.groupRu} ${s.groupEs}`), en: norm(s.name), ru: norm(s.ru), es: norm(s.es) }; CUT.set(s, c); } return c; };
const TRIG = new Map<string, string>();
const trig = (t: string) => { let x = TRIG.get(t); if (x === undefined) { x = t.includes(' ') ? norm(t) : stem(norm(t)); TRIG.set(t, x); } return x; };
// Helpers of the ranking that repeat a word another topic already has, and words that stand in many questions.
const TOPIC_HELPERS = new Set(['tank', 'valve', 'mesh', 'innards', 'heatpart', 'panelbox', 'onebreaker', 'techo', 'gasline', 'lightswitch', 'roofer', 'plumber', 'electrician', 'handyman', 'mainsewer', 'nohot', 'dead', 'more', 'hookup', 'build']);
/** What a text is about: the everyday things and troubles it names ("faucet", "leak") in any of the three languages, and the
 *  stems of its other words. Two questions that say one thing in different words, or languages, share the topics (lib/similar.ts). */
export function topicsOf(text: string): { topics: string[]; words: string[] } {
  const q = norm(text), qs = [...new Set(stems(text))], used = new Set<string>(), topics: string[] = [];
  for (const c of C) {
    let hit = false;
    for (const t of c.t) { const x = trig(t); if (t.includes(' ')) { if (q.includes(x)) { hit = true; for (const w of stems(t)) used.add(w); } } else for (const w of qs) if (same(w, x)) { hit = true; used.add(w); } }
    if (hit && !TOPIC_HELPERS.has(c.k)) topics.push(c.k);
  }
  if (REPLACE.some((t) => qs.some((w) => same(w, trig(t)) && (used.add(w), true)))) topics.push('new');
  return { topics, words: qs.filter((w) => w.length > 2 && !used.has(w)) };
}
export function rankExact<S extends Searchable>(services: S[], query: string): Hit<S>[] {
  const q = norm(query); if (!q) return [];
  const qs = stems(query);
  const has = (trigger: string) => (trigger.includes(' ') ? q.includes(trig(trigger)) : qs.some((w) => same(w, trig(trigger))));
  const found = new Set(C.filter((c) => c.t.some(has)).map((c) => c.k));
  if (found.has('seat') && /\btapa (de|del|para)\b/.test(q)) found.delete('clog'); // "tapa" is a lid here, not "it clogs" (se tapa)
  if (/shut ?off|перекр|запорн|llave de paso/.test(q)) found.delete('valve'); // that one closes the water, whatever it stands at
  const wantsReplace = REPLACE.some(has); if (wantsReplace) found.add('new');
  const wantsRepair = REPAIR.some(has);
  const ids = new Set(services.map((s) => s.id));
  const bonus = new Map<string, number>();
  const add = (id: string, n: number) => { if (ids.has(id)) bonus.set(id, (bonus.get(id) ?? 0) + n); };
  for (const c of C) if (found.has(c.k)) Object.entries(c.s).forEach(([id, n]) => add(id, n));
  for (const c of COMBO) if (c.need.every((k) => found.has(k))) Object.entries(c.s).forEach(([id, n]) => add(id, n));
  // "Replace", "new", "repair", "house", "water" stand in many names: alone they are no job ("замена унитаза" is not
  // "Замена смесителя", "a new house" no water line).
  const weak = new Set(qs.filter((w) => [...REPLACE, ...REPAIR, ...ANYWHERE].some((t) => same(w, trig(t)))));
  return services.map((s) => {
    let sc = bonus.get(s.id) ?? 0, own = sc > 0;
    const { name, group, en, ru, es } = cutOf(s);
    for (const w of qs) { if (w.length < 3) continue; if (name.some((x) => same(w, x))) { sc += 3; own ||= !weak.has(w); } else if (group.some((x) => same(w, x))) { sc += 1; own ||= !weak.has(w); } }
    if (en === q || ru === q || es === q) { sc += 10; own = true; }
    if (!own) return { s, score: 0 };
    if (sc > 0) {
      if (wantsReplace && /replace|installation|install|new/.test(en)) sc += 3;
      if (wantsRepair && /repair|clearing|troubleshoot|fix|detection/.test(en)) sc += 3;
    }
    return { s, score: sc };
  }).filter((h) => h.score > 0).sort((a, b) => b.score - a.score);
}

// Typos ("leek", "plumer", "toilit"): an unknown word is swapped for the closest word the search knows, with 1 wrong,
// missing, extra or swapped letter (2 from 8 letters on). Words of 5+ letters always; 4-letter words only when the words
// as typed find nothing, so "tree root" is not read as "roof".
function dist(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
let triggerWords: Map<string, string> | null = null;
let triggerPlain: Set<string> | null = null; // every trigger word as written, also the short ones
// Short typos the letter-distance rule leaves alone (a 4-letter word is fixed only when nothing else matched, so real
// words such as "well" or "gone" are never changed): the common ones, fixed also next to other words ("leek under sink").
const SHORT = new Map<string, string>([['leek', 'leak'], ['leeks', 'leaks'], ['sinc', 'sink'], ['wier', 'wire'], ['fuze', 'fuse'], ['watr', 'water'], ['lite', 'light']]);
const lead = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; }; // letters the two words start with in common
/** The query with its typos fixed, or null when nothing was fixed (or the fixed words find no job). */
export function fixTypos<S extends Searchable>(services: S[], query: string): string | null {
  const words = norm(query).split(' ').filter(Boolean);
  const found = rankExact(services, query).length > 0;
  const min = found ? 5 : 4;
  if (!words.some((w) => w.length >= min || SHORT.has(w))) return null;
  if (!triggerWords) { triggerWords = new Map(); for (const c of C) for (const t of c.t) if (!t.includes(' ')) { const st = stem(norm(t)); if (st.length >= 4 && !triggerWords.has(st)) triggerWords.set(st, norm(t)); } }
  if (!triggerPlain) { triggerPlain = new Set(); for (const c of C) for (const t of c.t) for (const w of norm(t).split(' ')) triggerPlain.add(w); }
  const known = new Map<string, string>(); // stem → the word to show: a whole word from a job's name, else the search's own word
  const plain = new Set(triggerPlain); // words the search knows as they are: never "fixed" ("wiring" is not "wire")
  for (const s of services) for (const w of norm(`${s.name} ${s.ru} ${s.es}`).split(' ')) { plain.add(w); const st = stem(w); if (st.length >= 4 && !STOP.has(w) && !known.has(st)) known.set(st, w); }
  for (const [st, w] of triggerWords) if (!known.has(st)) known.set(st, w);
  const keys = [...known.keys()];
  let changed = false;
  const out = words.map((w) => {
    const short = SHORT.get(w); if (short) { changed = true; return short; }
    const st = stem(w);
    // A word the search knows as written stays as typed, also when its stem is short ("wiring" is not "wire").
    // Another form of a known word ("instalar" next to "instalación") is not a typo either.
    if (w.length < min || STOP.has(w) || /\d/.test(w) || plain.has(w) || keys.some((k) => same(st, k) || (lead(st, k) >= 6 && Math.abs(st.length - k.length) >= 2))) return w;
    const max = st.length >= 8 ? 2 : 1; let best = ''; let bd = max + 1;
    // A typo keeps the first letter: "couch" is a real word, not "touch"; "night light" stays as typed.
    for (const [k, show] of known) { if (k[0] !== st[0]) continue; const d = dist(st, k, max); if (d < bd) { bd = d; best = show; } }
    if (!best) return w;
    changed = true; return best;
  });
  const fixed = out.join(' ');
  return changed && rankExact(services, fixed).length ? fixed : null;
}
export function rank<S extends Searchable>(services: S[], query: string): Hit<S>[] {
  return rankExact(services, fixTypos(services, query) ?? query);
}

/** True when the top result is clearly the job (no need to ask "repair or replace?"). One word in common with a job's name
 *  ("garage", "fridge", "окно") is not enough: then the page asks what needs doing. */
export const confident = <S>(hits: Hit<S>[]) => hits.length > 0 && hits[0].score >= 6 && (hits.length === 1 || hits[0].score >= 1.6 * hits[1].score);
