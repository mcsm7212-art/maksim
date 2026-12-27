// Service search in English, Spanish and Russian, for everyday words ("течёт под раковиной", "fuga debajo del fregadero",
// "outlet sparks"). Works in the browser and on the server, no network.
// 1) words are normalized and cut to a stem, so "смеситель", "смесителя" and "смесители" match each other;
// 2) everyday concepts (leak, faucet, clog, no hot water…) point to the catalog services that fix them;
// 3) what is to be done is kept apart from the thing it is done to: "unclog the sink" installs no sink (DOES);
// 4) the rest of the score comes from the service names in all three languages.

export type Searchable = { id: string; trade: string; name: string; ru: string; es: string; group: string; groupRu: string; groupEs: string };

/** Remembers what was worked out: the box asks at every letter, and most of the words are the same. */
const kept = <V>(fn: (s: string) => V, most = 4000) => { const m = new Map<string, V>(); return (s: string): V => { let v = m.get(s); if (v === undefined) { v = fn(s); if (m.size >= most) m.clear(); m.set(s, v); } return v; }; };

/** Lower case, no accents (й becomes и), only letters and digits, single spaces. */
export const norm = kept((s) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zа-я0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim());

// norm() writes й as и, so "новый" comes here as "новыи".
const RU_END = /(иями|ями|ами|ого|его|ому|ему|ыми|ими|иеи|ия|ие|ии|ыи|ои|ая|яя|ое|ее|ые|ых|их|ую|юю|ом|ем|ам|ям|ах|ях|ов|ев|еи|ет|ит|ут|ют|ат|ят|ла|ло|ли|ть|ти|а|я|о|е|и|ы|у|ю|ь)$/;
const STOP = new Set(['the', 'and', 'for', 'with', 'my', 'is', 'in', 'of', 'a', 'to', 'it', 'on', 'not', 'de', 'la', 'el', 'en', 'los', 'las', 'del', 'mi', 'que', 'se', 'no', 'por', 'con', 'una', 'un', 'y', 'у', 'в', 'на', 'и', 'с', 'не', 'по', 'под', 'из', 'для', 'мне', 'меня', 'нужно', 'надо', 'need', 'help', 'please', 'necesito', 'ayuda']);
export const stem = kept((w: string): string => {
  if (w.startsWith('запах')) return 'запах'; // a smell: cut to "зап" it would also be «запитать» (to hook up)
  if (w.startsWith('кроват')) return 'кроват'; // "кровать" (a bed) cut to "кров" would also be "кровля" (a roof)
  if (/^mou?lding/.test(w)) return 'moldur'; // a strip of wood; "mold" is what grows on a wall
  if (/^juntos?$/.test(w)) return 'junto'; // "next to"; "junta" is a joint between tiles
  if (w.startsWith('перекрыти')) return 'перекрыти'; // the floor between two levels; cut to "перекры" it would also be «перекрыли воду» (shut the water off)
  if (/[а-я]/.test(w)) { let s = w; for (let i = 0; i < 2 && s.length > 4 && RU_END.test(s); i++) s = s.replace(RU_END, ''); return s.length === 4 ? s.replace(/[аеиоуыюяь]$/, '') : s; }
  let s = w;
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  if (s.length > (/(ch|sh|ss|x|z)es$/.test(s) ? 4 : 5) && s.endsWith('es')) s = s.slice(0, -2); // "pipes", "tiles" are "pipe", "tile"
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length > 4 && /[aoe]$/.test(s)) s = s.slice(0, -1); // spanish gender/plural endings, english silent e
  return s;
});
// Everyday concepts → services. A trigger is a word ('faucet': any ending fits), words that stand together ('water heater'),
// one word exactly as written ('plug ', with a space after it), or two words anywhere ('обратн+клапан'). `of`: or other
// concepts named together (an outlet + outside). `s`: the jobs it points to (0: that job has to do with it, and nothing
// more). `x`: what is then not meant: a hot tub is no tub. `part`: only a part of the thing is changed, so it is a repair.
type Concept = { k: string; t: string[]; of?: string[][]; s: Record<string, number>; x?: string[]; part?: true };
const C: Concept[] = [
  // ——— water: taps, sinks, toilets
  { k: 'faucet', t: ['faucet', 'fawcet', 'tap ', 'taps ', 'spout', 'смесител', 'кран', 'фасет', 'фосет', 'фаусет', 'grifo', 'grifer', 'llave ', 'llaves ', 'mezclador', 'monomando', 'canilla'], s: { 'faucet-replacement': 6, 'shower-valve-cartridge-replacement': 0, 'under-sink-leak-repair': 0 } },
  { k: 'sink', t: ['sink', 'basin', 'раковин', 'мойк', 'умывальник', 'синк', 'fregader', 'lavab', 'lavaman', 'tarja', 'lavatory', 'lavaplatos '], s: { 'kitchen-sink-installation': 2, 'under-sink-leak-repair': 1, 'sink-tub-or-shower-drain-clearing': 1, 'bathroom-vanity-and-sink-installation': 1, 'faucet-replacement': 0, 'caulking-kitchen-bath-windows': 0, 'shut-off-valve-replacement': 0 } },
  { k: 'ksink', t: ['lavaplatos ', 'kitchen sink', 'undermount', 'drop in sink', 'farmhouse sink', 'apron front', 'double bowl', 'single bowl', 'мойка ', 'мойку ', 'мойки ', 'fregader', 'tarja', 'dos tinas', 'doble tina', 'una tina grande'], s: { 'kitchen-sink-installation': 3 } }, // «мойка», "fregadero": the one in the kitchen
  { k: 'bsink', t: ['тумб+раковин', 'тумбочк+раковин', 'vanity+sink', 'vanity+basin', 'sink top', 'bathroom sink', 'pedestal sink', 'vessel sink', 'basin', 'lavatory', 'умывальник', 'lavab', 'lavaman'], s: { 'bathroom-vanity-and-sink-installation': 3 } },
  { k: 'tubs2', t: ['dos tinas', 'doble tina', 'una tina grande'], s: {}, x: ['tub'] }, // the bowls of a kitchen sink
  { k: 'gasket', t: ['rubber washer', 'faucet washer', 'tap washer', 'worn washer', 'washer in the faucet', 'washer in the tap', 'washer in my faucet'], s: { 'faucet-replacement': 6 }, x: ['washer'], part: true },
  { k: 'vanity', t: ['cabinet with sink', 'cabinet with a sink', 'cabinet with basin', 'cabinet with a basin', 'sink with cabinet', 'тумб+умывальник', 'тумб+раковин', 'шкафчик+умывальник', 'vanity', 'vanities', 'тумба ', 'тумбу ', 'тумбы ', 'тумбои ', 'тумбочк+раковин', 'ванити', 'мебель для ваннои', 'tocador', 'mueble+lavab', 'mueble+lavaman', 'mueble+bano', 'gabinete+lavab', 'gabinete+lavaman', 'gabinete de bano', 'gabinete del bano', 'gabinete para bano'], s: { 'bathroom-vanity-and-sink-installation': 10, 'under-sink-leak-repair': 0 }, x: ['cabinet', 'furniture', 'sink'] },
  { k: 'disposal', t: ['trituradora', 'утилизатор отход', 'утилизатор пищ', 'дробилк', 'disposall', 'disposal', 'disposer', 'garburator', 'insinkerator', 'food grinder', 'измельчител', 'диспоузер', 'диспозер', 'диспозал', 'диспоузал', 'триторатор', 'triturador', 'moledor de basura', 'moledor de comida'], s: { 'garbage-disposal-repair': 4, 'garbage-disposal-installation': 3 }, x: ['sink'] },
  { k: 'shutoff', t: ['cierra el agua', 'перекрывает воду', 'перекрывает вода', 'перекрыть воду к', 'shut the water off', 'shut water off', 'shut off the water', 'turn off the water', 'turn the water off', 'turn off water', 'cut off the water', 'main valve', 'main water valve', 'stopcock', 'stop cock', 'главныи кран', 'главныи вентил', 'вводнои кран', 'вводныи кран', 'кран на вводе', 'перекрыть+стояк', 'перекрыть кран', 'не перекрывает', 'не перекрывается', 'llave general', 'llave principal', 'llave maestra', 'valvula general', 'valvula principal', 'cerrar el agua', 'cortar el agua', 'llave de cierre', 'llaves de cierre', 'отсечк', 'shut off valve', 'shutoff', 'water shut off', 'main shut off', 'shut offs', 'angle stop', 'angle valve', 'stop valve', 'supply valve', 'water valve', 'isolation valve', 'gate valve', 'ball valve', 'запорн', 'отсечн', 'отсекающ', 'перекрывающ', 'перекрывн', 'перекрыть воду', 'кран перекрыт', 'шаров+кран', 'энгл стоп', 'ангел стоп', 'шатоф', 'llave de paso', 'llave+paso', 'paso de agua', 'paso del agua', 'llaves de paso', 'valvula de paso', 'valvula de cierre', 'valvula de corte', 'valvula+angular', 'llave de corte', 'llave+angular', 'corte de agua'], s: { 'shut-off-valve-replacement': 12, 'seismic-gas-shut-off-valve': 0, 'under-sink-leak-repair': 0 }, x: ['faucet', 'toilet'] },
  { k: 'cock', t: ['вентил'], s: { 'shut-off-valve-replacement': 9, 'under-sink-leak-repair': 0 } }, // вентиль: the valve that closes the water
  { k: 'trap', t: ['p trap', 'ptrap', 'sink trap', 'drain trap', 'сифон', 'sifon', 'cespol', 'гидрозатвор'], s: { 'under-sink-leak-repair': 7, 'sink-tub-or-shower-drain-clearing': 0 }, part: true },
  { k: 'supply', t: ['supply line', 'supply hose', 'гибк+подводк', 'подводк+смесител', 'подводк+раковин', 'manguera de suministro'], s: { 'under-sink-leak-repair': 5, 'faucet-replacement': 2, 'shut-off-valve-replacement': 2, 'fridge-water-line-ice-maker': 0 } },
  { k: 'bowl', t: ['bowl '], s: {} },
  { k: 'toilet', of: [['bowl', '!sink', '!light', '!fan']], t: ['loo ', 'wc ', 'potty', 'toilet bowl', 'tasa del bano', 'tasa de bano', 'toilet', 'commode', 'унитаз', 'тоилет', 'туалет', 'толчок', 'толчк', 'inodor', 'excusad', 'escusad', 'taza', 'retrete', 'poceta', 'sanitari'], s: { 'toilet-installation-replacement': 3, 'running-toilet-repair': 3, 'clogged-toilet': 1, 'toilet-reseal-wax-ring': 1, 'bidet-seat-installation': 0, 'small-repairs-hourly': 0, 'main-sewer-line-clearing': 0 } },
  { k: 'cistern', t: ['deposito del inodoro', 'caja del bano', 'бачка ', 'toilet tank', 'бачок', 'бачк', 'tanque del inodoro', 'tanque de la taza', 'tanque del bano', 'tanque del excusado', 'caja del inodoro', 'cisterna'], s: { 'running-toilet-repair': 9 }, part: true },
  { k: 'bidet', t: ['tapa+chorro', 'tapa+bidet', 'крышк+биде', 'крышк+душ', 'bidet', 'bide ', 'washlet', 'tushy', 'биде', 'seat+spray', 'seat+heated', 'сиден+подогрев', 'asiento+agua', 'asiento+chorro'], s: { 'bidet-seat-installation': 14 }, x: ['toilet', 'seat', 'burst', 'water', 'drinking'] },
  { k: 'waxring', t: ['wax ring', 'wax seal', 'wax gasket', 'восков', 'anillo de cera', 'sello de cera', 'junta de cera'], s: { 'toilet-reseal-wax-ring': 18 }, x: ['doorbell'], part: true },
  // ——— drains and the sewer
  { k: 'drain', t: ['drain', 'слив', 'сток ', 'стока ', 'стоки ', 'дреин', 'desague', 'drenaj', 'coladera', 'resumidero'], s: { 'sink-tub-or-shower-drain-clearing': 4, 'main-sewer-line-clearing': 0, 'hydro-jetting': 0, 'sewer-camera-inspection': 0, 'cleanout-installation': 0, 'sewer-line-repair-replacement': 0, 'washing-machine-hookup': 0 } },
  { k: 'sewer', t: ['сюер', 'sewer', 'sewage', 'main drain', 'main stack', 'канализац', 'стояк', 'суер', 'сьюер', 'alcantarill', 'cloaca', 'aguas negras', 'agua negra', 'drenaje principal', 'drenaje de la casa', 'drenaje+calle'], s: { 'main-sewer-line-clearing': 5, 'sewer-camera-inspection': 2, 'sewer-line-repair-replacement': 2, 'hydro-jetting': 0, 'cleanout-installation': 0 } },
  { k: 'sewersmell', t: ['sewer smell', 'sewer gas', 'sewage smell', 'smells like sewer', 'smell of sewer', 'запах канализац', 'пахнет канализац', 'воняет канализац', 'olor a drenaje', 'huele a drenaje', 'olor a cloaca', 'huele a cloaca', 'olor a cano', 'huele a cano'], s: { 'sewer-camera-inspection': 6, 'toilet-reseal-wax-ring': 5, 'sink-tub-or-shower-drain-clearing': 5 }, x: ['sewer', 'smells', 'gas', 'drain'] },
  { k: 'main', t: ['linea+principal', 'agua+principal', 'main line', 'mainline', 'main pipe', 'меин лаин', 'маин лаин', 'главн+труб', 'главн+слив', 'главн+лини', 'linea principal', 'tuberia principal', 'tubo principal', 'cano principal'], s: { 'main-sewer-line-clearing': 2, 'water-service-line-replacement-meter-to-house': 2, 'hydro-jetting': 0, 'sewer-camera-inspection': 0, 'sewer-line-repair-replacement': 0 } },
  { k: 'jettub', t: ['jet tub', 'jetted tub', 'tub jets'], s: { 'bathtub-or-shower-installation': 4, 'hot-tub-or-spa-wiring': 4 }, x: ['jet'] },
  { k: 'jet', t: ['jet ','hydro jet', 'hydrojet', 'hydro', 'jetting', 'jetter', 'jet out', 'промыть трубы', 'промывк+труб', 'пробить+водои', 'прочистить+водои', 'прочистк+водои', 'гидродинамич', 'гидроджет', 'гидропромыв', 'hidrojet', 'hidro '], s: { 'hydro-jetting': 16 } },
  // Strong water in a drain or a sewer is no washing of a yard.
  { k: 'jetdrain', of: [['strong', 'drain'], ['strong', 'sewer'], ['strong', 'pipe', 'clean'], ['strong', 'pipe', 'clog'], ['pwash', 'drain'], ['pwash', 'sewer'], ['pwash', 'pipe']], t: [], s: { 'hydro-jetting': 20 }, x: ['pwash', 'strong', 'pressure', 'clean', 'clog'] },
  { k: 'seccam', t: ['security cam', 'surveillance', 'cctv', 'nanny cam', 'outdoor camera', 'камера наблюдения', 'камеры наблюдения', 'камеру наблюдения', 'видеонаблюд', 'camara+segur', 'camaras+segur', 'camaras+vigil', 'camara+vigil'], s: { 'video-doorbell-installation': 5 }, x: ['camera', 'safe'] },
  { k: 'camera', t: ['видеоинспек', 'видеодиагност', 'видеокамер', 'camera', 'video', 'scope', 'видео', 'камер', 'эндоскоп', 'camara', 'endoscop'], s: { 'sewer-camera-inspection': 0, 'video-doorbell-installation': 0 } },
  { k: 'cleanoutw', t: ['clean out', 'clean outs'], s: {} },
  { k: 'cleanout', of: [['cleanoutw', 'more', '!gutter'], ['cleanoutw', 'new', '!gutter']], t: ['врезать прочистк', 'врезк+прочистк', 'вывод+прочистк', 'установить прочистк', 'поставить прочистк', 'лючок', 'люк+канализац', 'люк+прочист', 'cleanout', 'a clean out', 'new clean out', 'the clean out', 'sewer clean out', 'install clean out', 'way clean out', 'no clean out', 'access+sewer', 'клинаут', 'клин аут', 'ревизи', 'registro de limpieza', 'registro+drenaj', 'registro+desague', 'registro sanitario'], s: { 'cleanout-installation': 18 }, x: ['clean', 'clog', 'look', 'pipe', 'main'] },
  { k: 'roots', t: ['root', 'корни ', 'корнями ', 'корнеи ', 'raices', 'raiz '], s: { 'main-sewer-line-clearing': 4, 'sewer-camera-inspection': 2, 'sewer-line-repair-replacement': 3, 'hydro-jetting': 2 } },
  // ——— hot water
  { k: 'heater', t: ['tank+hot', 'бак+горяч', 'tanque+caliente', 'heater', 'boiler', 'hot water', 'горячая вода', 'горячую воду', 'бойлер', 'водонагревател', 'водогреик', 'нагревател', 'хитер', 'хиттер', 'вотерхитер', 'calentador', 'calefon', 'газов+колонк', 'котел ', 'котла ', 'котле ', 'котлом ', 'колонка ', 'колонку ', 'колонки ', 'колонке ', 'agua caliente', 'tankles', 'танклес', 'тенклес', 'безбаков'], s: { 'water-heater-repair': 5, 'tank-water-heater-replacement': 3, 'tankless-water-heater-installation': 0, 'tankless-flush-and-descaling': 0, 'expansion-tank-installation': 0, 'hot-water-recirculation-pump': 0 } },
  { k: 'gallon', t: ['gallon', 'gallons', 'галлон', 'galon', 'galones', 'литров'], s: {} },
  { k: 'storagetank', of: [['gallon', 'heater']], t: ['накопительн', 'tank style', 'tank type', 'tank water heater', 'con tanque', 'de deposito'], s: { 'tank-water-heater-replacement': 6 } },
  { k: 'tankless', t: ['газов+колонк', 'колонка ', 'колонку ', 'колонки ', 'колонке ', 'колонкои ', 'instant water heater', 'instant heater', 'calentador de paso', 'boiler de paso', 'boiler+paso', 'calentador+paso', 'tankles', 'on demand', 'проточн', 'танклес', 'тенклес', 'безбаков', 'no tank', 'without a tank', 'without tank', 'endless hot', 'unlimited hot', 'бесконечн+горяч', 'без бака', 'sin tanque', 'instantane'], s: { 'tankless-water-heater-installation': 6, 'tankless-flush-and-descaling': 3, 'water-heater-repair': 0, 'tank-water-heater-replacement': -3 } },
  { k: 'expansion', t: ['expansion tank', 'thermal expansion', 'расширительн', 'экспеншн', 'экспаншн', 'expansion', 'small tank', 'little tank', 'маленькии бак', 'tanque pequeno', 'tanquecito'], s: { 'expansion-tank-installation': 20 }, x: ['heater', 'vessel', 'cistern'] },
  { k: 'recirc', t: ['hot water pump', 'насос для горяч', 'bomba de agua caliente', 'recirc', 'circulation pump', 'circulating pump', 'рециркул', 'циркуляц', 'recircul', 'hot water loop', 'петл+горяч'], s: { 'hot-water-recirculation-pump': 18 }, x: ['heater', 'pump'] },
  // ——— pipes
  { k: 'pipe', t: ['pinhole', 'pipe', 'piping', 'труб', 'трубопровод', 'паип', 'tuberi', 'tubo', 'tubos', 'cano ', 'canos ', 'caneri'], s: { 'pipe-leak-repair': 4, 'burst-pipe-emergency': 1, 'whole-house-repipe-pex-copper': 1, 'slab-leak-repair': 0, 'under-sink-leak-repair': 0, 'water-service-line-replacement-meter-to-house': 0, 'leak-detection': 0, 'sewer-line-repair-replacement': 0, 'hydro-jetting': 0, 'sewer-camera-inspection': 0 } },
  { k: 'repipe', t: ['труб+по всему дому', 'медь по всему дому', 'вместо ржавых труб', 'вместо старых труб', 'разводк+вод', 'разводк+труб', 'водопровод+дом', 'repip', 're pipe', 'all the pipes', 'all pipes', 'all water pipes', 'all the water pipes', 'every pipe', 'pipes in the whole', 'whole house pipe', 'все труб', 'всех труб', 'всех водопроводных', 'галванизирован', 'оцинков', 'galvaniz', 'репаип', 'todas las tuberias', 'toda la tuberia', 'todos los tubos', 'tuberia de toda', 'pex'], s: { 'whole-house-repipe-pex-copper': 14, 'pipe-leak-repair': 0 } },
  { k: 'waterline', t: ['water line', 'линия воды', 'линию воды', 'водян+лини', 'водопроводн+лини', 'водопроводн+труб', 'linea de agua', 'linea del agua'], s: { 'water-service-line-replacement-meter-to-house': 4, 'pipe-leak-repair': 2, 'fridge-water-line-ice-maker': 0 } },
  { k: 'street', t: ['street', 'curb', 'city main', 'от улиц', 'до улиц', 'к улиц', 'calle '], s: { 'water-service-line-replacement-meter-to-house': 4, 'sewer-line-repair-replacement': 4 } },
  { k: 'meter', t: ['meter to', 'water meter', 'meter box', 'the meter', 'my meter', 'счетчик', 'митер', 'medidor', 'contador de agua'], s: { 'water-service-line-replacement-meter-to-house': 5, 'leak-detection': 1 } },
  { k: 'service', of: [['waterline', 'main'], ['waterline', 'street'], ['waterline', 'meter'], ['waterline', 'outside']], t: ['ввод+вод', 'ввода+вод', 'main water', 'water main', 'меин вотер', 'вотер лаин', 'вотер меин', 'water service', 'service line', 'водопровод+улиц', 'труб+счетчик', 'труб+улиц', 'toma principal', 'toma de agua', 'acometida', 'tuberia+medidor', 'linea+medidor', 'tubo+medidor', 'tubo de la calle', 'agua de la calle'], s: { 'water-service-line-replacement-meter-to-house': 12 }, x: ['main'] },
  { k: 'pjump', t: ['скачк+давлен', 'скачет+давлен', 'прыгает+давлен', 'pressure+fluctuat', 'pressure+surges', 'presion+sube', 'presion+cambia'], s: { 'pressure-regulator-prv-replacement': 8, 'plumbing-diagnostic-visit': 4 }, x: ['surge'] },
  { k: 'prv', t: ['pressure+regulator', 'pressure reducing', 'pressure reducer', 'prv', 'редуктор', 'регулятор+давлен', 'regulador+presion', 'reductor+presion', 'valvula reguladora'], s: { 'pressure-regulator-prv-replacement': 18 }, x: ['pressure', 'dimmer'] },
  { k: 'hosebib', of: [['faucet', 'outside'], ['cock', 'outside'], ['faucet', 'hose']], t: ['outside tap', 'garden tap', 'outdoor tap', 'yard tap', 'hose connection', 'кран во двор', 'кран на улиц', 'llave de afuera', 'llave del patio', 'llave de la manguera', 'llave para manguera', 'grifo de afuera', 'grifo exterior', 'spigot', 'hose bib', 'hosebib', 'hose bibb', 'sillcock', 'hose faucet', 'поливочн', 'садов+кран', 'уличн+кран', 'кран+полив', 'llave+jardin', 'grifo+jardin'], s: { 'outdoor-spigot-hose-bib-replacement': 16 }, x: ['faucet', 'cock', 'outside', 'deck', 'hose'] },
  { k: 'hose', t: ['hose ', 'hoses ', 'шланг', 'manguera'], s: { 'outdoor-spigot-hose-bib-replacement': 2, 'washing-machine-hookup': 1, 'under-sink-leak-repair': 1, 'faucet-replacement': 0, 'fridge-water-line-ice-maker': 0, 'dishwasher-installation': 0 } },
  { k: 'slab', t: ['слаб лик', 'слаб лика', 'slab', 'under the foundation', 'under foundation', 'below the foundation', 'below foundation', 'under the concrete', 'под плитои', 'под бетон', 'под фундамент', 'слэб', 'losa', 'bajo el concreto', 'bajo el piso', 'bajo la casa', 'debajo del piso', 'debajo del concreto', 'debajo de la casa', 'bajo los cimientos', 'under the floor', 'under floor', 'под полом', 'в полу ', 'в стяжке'], s: { 'slab-leak-repair': 4, 'concrete-patio-or-driveway': 1 }, x: ['foundation'] },
  { k: 'warmfloor', t: ['piso+caliente', 'floor+hot', 'floor+warm', 'suelo+caliente', 'hot spot', 'warm spot', 'warm floor', 'floor is warm', 'floor is hot', 'теплое+пол', 'горячии пол', 'горячее+пол', 'пол горяч', 'пол тепл', 'piso caliente', 'piso tibio', 'mancha caliente', 'parte caliente'], s: { 'slab-leak-repair': 12, 'leak-detection': 6 }, x: ['floor'] },
  { k: 'waterbill', t: ['water usage', 'high water use', 'счет+водоканал', 'много воды уход', 'consumo+agua', 'gasto+agua', 'water bill', 'bill+water', 'bill+agua', 'счет+вод', 'счета+вод', 'платеж+вод', 'recibo+agua', 'cuenta+agua', 'factura+agua'], s: { 'leak-detection': 14 }, x: ['meter'] },
  // ——— shower and tub
  { k: 'shower', t: ['shower', 'душ', 'душев', 'шауэр', 'шавер', 'ducha', 'regadera'], s: { 'shower-valve-cartridge-replacement': 4, 'showerhead-or-handheld-shower-install': 2, 'sink-tub-or-shower-drain-clearing': 1, 'bathtub-or-shower-installation': 1, 'tub-and-shower-re-caulking': 1, 'grout-repair-and-regrouting': 0, 'tile-replacement-a-few-tiles': 0, 'main-sewer-line-clearing': 0 } },
  { k: 'tub', t: ['ванн ', 'tub', 'bathtub', 'bath tub', 'ванна ', 'ванну ', 'ванны ', 'ванне ', 'бафтаб', 'батаб', 'tina', 'banera'], s: { 'sink-tub-or-shower-drain-clearing': 2, 'tub-and-shower-re-caulking': 2, 'bathtub-or-shower-installation': 2, 'shower-valve-cartridge-replacement': 0, 'faucet-replacement': 0, 'main-sewer-line-clearing': 0 } },
  { k: 'stall', t: ['shower tray', 'shower cabin', 'shower kit', 'shower unit', 'walk in shower', 'shower stall', 'shower pan', 'shower base', 'shower enclosure', 'shower insert', 'shower surround', 'tub surround', 'tub to shower', 'tub into shower', 'душев+кабин', 'душкабин', 'поддон', 'plato de ducha', 'cabina+ducha', 'cabina+bano', 'tina por ducha', 'tina por regadera', 'tina a ducha'], s: { 'bathtub-or-shower-installation': 14, 'tile-replacement-a-few-tiles': 0 }, x: ['shower', 'tub'] },
  { k: 'showerhead', t: ['regadera de telefono', 'ducha de telefono', 'ducha telefono', 'regadera tipo telefono', 'showerhead', 'shower head', 'shower wand', 'rain shower', 'rainfall shower', 'rain head', 'handheld', 'hand held', 'леик', 'тропическ+душ', 'верхн+душ', 'ручн+душ', 'насадк+душ', 'душев+насадк', 'cabezal de ducha', 'cabezal de la ducha', 'cabeza de la ducha', 'cabeza de ducha', 'cabeza de la regadera', 'cabeza de regadera', 'regadera de mano', 'ducha de mano', 'regadera+lluvia', 'ducha+lluvia', 'alcachofa', 'cebolla de la regadera'], s: { 'showerhead-or-handheld-shower-install': 16 }, x: ['shower', 'rain'] },
  { k: 'mixer', t: ['shower trim', 'trim kit', 'shower control', 'thermostatic', 'pressure balanc', 'cartridge', 'diverter', 'mixing valve', 'shower valve', 'shower handle', 'shower knob', 'shower faucet', 'tub faucet', 'картридж', 'переключател+душ', 'cartucho', 'llave+regadera', 'llave+ducha', 'valvula+regadera', 'valvula+ducha', 'llave+tina', 'смесител+душ', 'смесител+ванну ', 'смесител+ванны ', 'кран+душ'], s: { 'shower-valve-cartridge-replacement': 8, 'faucet-replacement': 2 }, x: ['valve'] },
  { k: 'scald', t: ['scald', 'burning hot', 'boiling hot', 'too hot', 'way too hot', 'кипяток', 'кипятком', 'ошпар', 'обжига', 'слишком горяч', 'me quema', 'nos quema', 'quema el agua', 'hirviendo', 'demasiado caliente', 'muy caliente'], s: { 'shower-valve-cartridge-replacement': 3, 'water-heater-repair': 4 } },
  { k: 'burnhot', t: ['burning hot'], s: {}, x: ['spark'] },
  { k: 'caulk', t: ['кокинг', 'колкинг', 'коукинг', 'caulk', 'recaulk', 'sealant', 'silicone', 'герметик', 'герметизац', 'силикон', 'sellador', 'silicon ', 'calafate', 'calafatear'], s: { 'caulking-kitchen-bath-windows': 7, 'tub-and-shower-re-caulking': 5 } },
  // ——— machines on water, clean water
  { k: 'dishwasher', t: ['dishwasher', 'dish washer', 'посудомо', 'дишвошер', 'дишвашер', 'машин+посуд', 'lavavajill', 'lavaplat', 'lavatrast', 'maquina+trastes', 'maquina+platos'], s: { 'dishwasher-installation': 7 }, x: ['washer', 'clean'] },
  { k: 'washer', t: ['стиралок', 'washer', 'washing machine', 'laundry machine', 'laundry hookup', 'стиральн', 'стиралк', 'вошер', 'lavadora', 'maquina de lavar'], s: { 'washing-machine-hookup': 7, '240v-appliance-circuit-range-dryer-oven': 0, 'main-sewer-line-clearing': 0, 'sink-tub-or-shower-drain-clearing': 0 }, x: ['clean'] },
  { k: 'fridge', t: ['fridge', 'refrigerator', 'freezer', 'холодильник', 'фридж', 'refrigerador', 'refri ', 'nevera', 'heladera'], s: { 'fridge-water-line-ice-maker': 4, 'new-dedicated-circuit': 0 } },
  { k: 'ice', t: ['dispenser+fridge', 'dispenser+refrigerator', 'fridge+line', 'refrigerator+line', 'fridge+tubing', 'refrigerator+tubing', 'холодильник+лини', 'холодильник+трубк', 'refrigerador+linea', 'refri +linea', 'nevera+linea', 'refrigerador+manguera', 'despachador de agua', 'ice maker', 'icemaker', 'ice machine', 'ice ', 'аисмеик', 'лед ', 'льда ', 'льдогенератор', 'аис меикер', 'hielo'], s: { 'fridge-water-line-ice-maker': 8 } },
  { k: 'filter', t: ['filter', 'filtration', 'фильтр', 'filtro', 'filtrac', 'filtrar'], s: { 'water-filtration-or-softener-installation': 2, 'hvac-filter-replacement': 2, 'reverse-osmosis-system': 1 } },
  { k: 'housefilter', of: [['filter', 'service'], ['filter', 'main']], t: ['whole house filter', 'whole house water filter', 'house filter', 'house water filter', 'carbon filter', 'sediment filter', 'iron filter', 'whole home filter', 'filter+whole house', 'угольн+фильтр', 'фильтр+весь дом', 'фильтр+дом ', 'filtro+carbon', 'filtro+toda la casa', 'filtro para la casa', 'filtro+casa'], s: { 'water-filtration-or-softener-installation': 12 }, x: ['filter', 'drinking', 'service', 'main'] },
  { k: 'softener', t: ['agua+dura', 'water+hard', 'soften', 'softener', 'hard water', 'water condition', 'умягч', 'смягч', 'софтнер', 'жестк+вод', 'suaviz', 'ablandador', 'descalcificador', 'agua dura', 'agua muy dura', 'desendurec'], s: { 'water-filtration-or-softener-installation': 16 }, x: ['scale', 'filter'] },
  { k: 'osmosis', t: ['osmosis', 'осмос', 'ro system', 'ro filter', 'ro unit', 'ro water'], s: { 'reverse-osmosis-system': 18 }, x: ['filter', 'drinking', 'sink'] },
  { k: 'drinking', t: ['drinking water', 'water filter', 'filtered water', 'питьев', 'фильтр+вод', 'вода для питья', 'вода из под крана', 'agua potable', 'agua para tomar', 'agua para beber', 'filtro+agua', 'purificador', 'purificar', 'очистк+вод'], s: { 'reverse-osmosis-system': 7, 'water-filtration-or-softener-installation': 7 } },
  { k: 'taste', t: ['metallic', 'cloudy', 'murky', 'мутн', 'горчит', 'turbia', 'sabe feo', 'sabe raro', 'sabe a ', 'taste', 'tastes', 'chlorine', 'невкусн', 'хлорк', 'привкус', 'sabe mal', 'sabor', 'cloro'], s: { 'water-filtration-or-softener-installation': 6, 'reverse-osmosis-system': 6 } },
  // ——— gas
  // (with a mistake only beside a smell or a leak: "gaz" alone may be the beginning of a gazebo)
  { k: 'gas', t: ['gas', 'газ', 'газов', 'газовщик', 'propane', 'пропан', 'smell+gaz ', 'smell+gass ', 'odor+gaz ', 'leak+gaz ', 'leak+gass ', 'olor+gaz ', 'huele+gaz ', 'fuga+gaz ', 'пахнет+гасом ', 'воняет+гасом ', 'запах+гаса '], s: { 'gas-leak-detection-and-repair': 5, 'gas-line-installation-extension': 2, 'gas-appliance-hookup-range-dryer': 1, 'seismic-gas-shut-off-valve': 1, 'water-heater-repair': 0, 'tank-water-heater-replacement': 0 } },
  { k: 'eggs', t: ['rotten egg', 'rotten eggs', 'egg smell', 'eggs ', 'sulfur', 'sulphur', 'azufre', 'сероводород', 'запах+серы ', 'пахнет+серои ', 'сернист', 'тухл', 'яицами', 'яиц ', 'huevo', 'huevos'], s: { 'gas-leak-detection-and-repair': 9 }, x: ['rot'] },
  { k: 'gasleak', t: ['gas leak', 'leaking gas from', 'утечка газа', 'утечку газа', 'утечки газа', 'fuga de gas', 'escape de gas'], s: {} }, // said so: it counts also beside a water heater
  { k: 'gasline', of: [['gas', 'more'], ['gas', 'move']], t: ['gas hookup', 'gas hook up', 'gas connection', 'gas stub', 'fire pit', 'firepit', 'подвести газ', 'провести газ', 'отвод+газ', 'conexion de gas', 'salida de gas', 'llevar gas', 'meter gas', 'fogata', 'gas line', 'gas pipe', 'gas piping', 'gas to the', 'газов+труб', 'газов+лини', 'газопровод', 'газ лаин', 'linea de gas', 'tuberia de gas', 'tubo de gas', 'tubos de gas', 'toma de gas'], s: { 'gas-line-installation-extension': 12, 'gas-leak-detection-and-repair': 0 }, x: ['pipe', 'gasappl', 'cooker', 'dryer'] },
  { k: 'seismic', t: ['earth shake', 'earth shakes', 'ground shakes', 'ground shake', 'tiembla', 'трясет землю', 'земля трясется', 'при землетряс', 'seismic', 'earthquake', 'quake', 'сеисм', 'сеисмо', 'землетряс', 'sismic', 'antisismic', 'temblor', 'terremot', 'sismo'], s: { 'seismic-gas-shut-off-valve': 18 }, x: ['shutoff', 'valve', 'breaker', 'onebreaker'] },
  { k: 'gasappl', t: ['gas stove', 'gas range', 'gas dryer', 'gas cooktop', 'gas oven', 'газов+плит', 'газов+варочн', 'газов+сушилк', 'газов+духов', 'газов+стов', 'estufa+gas', 'secadora+gas', 'horno+gas', 'cocina de gas'], s: { 'gas-appliance-hookup-range-dryer': 6, 'gas-line-installation-extension': 0, 'gas-leak-detection-and-repair': 0 } },
  { k: 'cooker', t: ['stove', 'range ', 'oven', 'cooktop', 'cook top', 'плита ', 'плиту ', 'плиты ', 'плите ', 'плитои ', 'варочн', 'духовк', 'духовои ', 'стов ', 'estufa', 'horno'], s: { 'gas-appliance-hookup-range-dryer': 4, '240v-appliance-circuit-range-dryer-oven': 3, 'gas-line-installation-extension': 0, 'gas-leak-detection-and-repair': 0, 'new-dedicated-circuit': 0 } },
  { k: 'dryer', t: ['сушилок', 'dryer', 'сушилк', 'сушильн', 'сушку ', 'драиер', 'secadora'], s: { 'gas-appliance-hookup-range-dryer': 3, '240v-appliance-circuit-range-dryer-oven': 3, 'gas-line-installation-extension': 0, 'washing-machine-hookup': 0 } },
  { k: 'gassensor', t: ['датчик+газ', 'сигнализатор+газ', 'gas detector', 'gas alarm', 'gas sensor', 'gas leak detector', 'detector de gas', 'sensor de gas'], s: { 'hardwired-smoke-and-co-detectors': 12, 'gas-leak-detection-and-repair': 0 }, x: ['smoke'] },
  // ——— other plumbing
  { k: 'backflow', t: ['backflow', 'back flow', 'rpz', 'бэкфлоу', 'бекфлоу', 'обратн+клапан', 'antirretorno', 'anti retorno', 'retroflujo', 'reflujo', 'contraflujo'], s: { 'backflow-preventer-testing': 18 }, x: ['valve'] },
  { k: 'sump', t: ['насос+подвал', 'насос+подпол', 'bomba+sotano', 'basement pump', 'crawlspace pump', 'sump', 'дренажн+насос', 'дренажную помпу', 'самп памп', 'sumidero', 'bomba de achique', 'carcamo'], s: { 'sump-pump-installation-repair': 18 }, x: ['pump', 'drain'] },
  { k: 'pump', t: ['pump', 'насос', 'помпа ', 'помпу ', 'помпы ', 'bomba '], s: { 'sump-pump-installation-repair': 4, 'hot-water-recirculation-pump': 4 } },
  // ——— electricity: outlets and switches
  { k: 'outlet', t: ['розеток', 'outlet', 'receptacle', 'socket', 'plug ', 'plugs ', 'розетк', 'аутлет', 'enchuf', 'tomacorrient', 'toma corriente', 'toma de corriente', 'toma de luz', 'contacto ', 'contactos '], s: { 'outlet-replacement': 6, 'gfci-outlet-installation': 2, 'new-outlet-new-wire-run': 1, 'usb-or-smart-outlet': 0, 'outdoor-outlet-weatherproof': 0, '240v-appliance-circuit-range-dryer-oven': 0, 'new-dedicated-circuit': 0, 'sparking-outlet-or-burning-smell': 0, 'troubleshooting-tripping-breaker-partial-outage': 0, 'electrical-diagnostic-visit': 0, 'aluminum-wiring-remediation': 0, 'level-2-ev-charger-installation': 0, 'generator-transfer-switch-or-interlock': 0 } },
  { k: 'resetbtn', t: ['reset button', 'red button', 'boton de reset', 'boton reset', 'boton de reinicio', 'boton rojo', 'кнопка сброс', 'кнопку сброс', 'красная кнопк', 'красную кнопк'], s: {} },
  { k: 'gfci', of: [['resetbtn', '!disposal', '!heater', '!breaker', '!dishwasher', '!grill']], t: ['contacto+boton', 'enchuf+boton', 'outlet+button', 'outlet+buttons', 'gfci', 'gfi', 'ground fault', 'узо ', 'розетк+защит', 'защитн+розетк', 'розетк+кнопк', 'outlet+protection', 'enchuf+proteccion', 'contacto+proteccion', 'contacto+reset', 'enchuf+reset'], s: { 'gfci-outlet-installation': 14 }, x: ['outlet'] },
  { k: 'nooutlet', t: ['no outlet', 'no outlets', 'without an outlet', 'without outlet', 'not enough outlet', 'too few outlet', 'more outlet', 'more plugs', 'нет розет', 'нету розет', 'без розет', 'не хватает розет', 'мало розет', 'больше розет', 'розетк+не хватает', 'розетк+нет ', 'no hay enchuf', 'no hay contact', 'no hay toma', 'no tiene enchuf', 'no tiene contact', 'sin enchuf', 'sin contact', 'faltan enchuf', 'faltan contact', 'hacen falta enchuf', 'hacen falta contact', 'mas enchuf', 'mas contact'], s: { 'new-outlet-new-wire-run': 14 }, x: ['dead', 'power'] },
  { k: 'usb', t: ['usb', 'юсб', 'type c', 'charging port', 'charging ports', 'charge+phone', 'charging+phone', 'зарядк+телефон', 'заряж+телефон', 'зарядит+телефон', 'cargar+celular', 'cargador+celular', 'cargar+telefono', 'cargar+celulares'], s: { 'usb-or-smart-outlet': 16 }, x: ['outlet', 'ev', 'smart'] },
  { k: 'wetproof', t: ['weatherproof', 'waterproof', 'влагозащ', 'водонепрониц', 'a prueba de agua'], s: {} },
  { k: 'yardoutlet', of: [['outlet', 'outside'], ['outlet', 'wetproof', '!sink', '!bathroom', '!kitchen', '!shower']], t: ['weatherproof outlet', 'outdoor plug'], s: { 'outdoor-outlet-weatherproof': 16 }, x: ['outlet', 'outside', 'deck'] },
  { k: 'smart', t: ['от телефона', 'управлен+телефон', 'управля+телефон', 'управл+смартфон', 'смартфон', 'голосом', 'голосов', 'voice control', 'by voice', 'control+phone', 'por voz', 'con la voz', 'control+celular', 'control+telefono', 'apagar+celular', 'prender+celular', 'дистанционн', 'удаленн', 'remotely', 'a distancia', 'remoto ', 'con el telefono', 'con el celular', 'con mi celular', 'con mi telefono', 'desde mi telefono', 'desde mi celular', 'with my phone', 'by phone', 'from my cell', 'через телефон', 'с мобильного', 'с приложени', 'from an app', 'smart', 'wifi', 'wi fi', 'alexa', 'google home', 'homekit', 'caseta ', 'from my phone', 'from phone', 'умн', 'ваифаи', 'алекс', 'с телефона', 'inteligent', 'desde el celular', 'desde el telefono'], s: { 'usb-or-smart-outlet': 1, 'smart-switch-installation': 2, 'smart-thermostat-installation': 1 } },
  { k: 'smartoutlet', of: [['smart', 'outlet']], t: ['smart plug'], s: { 'usb-or-smart-outlet': 16 }, x: ['smart', 'outlet'] },
  { k: 'switch', t: ['switch', 'выключател', 'свитч', 'переключател', 'apagador', 'interruptor'], s: { 'light-switch-or-dimmer-replacement': 6, 'smart-switch-installation': 1, 'generator-transfer-switch-or-interlock': 0 } },
  { k: 'dimmer', t: ['яркост', 'brightness', 'intensidad+luz', 'intensidad de la luz', 'bajar la intensidad', 'переключа+яркост', 'dimmer', 'диммер', 'димер', 'atenuador', 'regulador+luz'], s: { 'light-switch-or-dimmer-replacement': 12, 'smart-switch-installation': 0 } },
  { k: 'smartswitch', of: [['smart', 'switch'], ['smart', 'dimmer']], t: [], s: { 'smart-switch-installation': 16 }, x: ['smart', 'switch', 'dimmer', 'lightswitch', 'light'] },
  // ——— light
  { k: 'vanlight', t: ['vanity light', 'vanity lights', 'vanity lighting', 'light above mirror', 'light over mirror', 'lights over mirror', 'light above the mirror', 'light over the mirror', 'свет над зеркал', 'светильник над зеркал', 'ламп+зеркал', 'подсветка зеркал', 'luz+espejo', 'lampara+espejo', 'luz del tocador'], s: { 'light-fixture-replacement': 6 }, x: ['vanity', 'bathroom', 'picture'] },
  { k: 'light', t: ['лед лент', 'лед ламп', 'светодиодн+лент', 'подсвет', 'подсвеч', 'alumbr', 'pendant', 'pendants', 'island light', 'ballast', 'fluorescent', 'lantern', 'трековы', 'люминесцент', 'colgante', 'light', 'lights', 'lighting', 'lamp', 'fixture', 'sconce', 'led ', 'светильник', 'свет', 'лампа', 'лампу', 'лампы', 'лампочк', 'бра ', 'плафон', 'люстр', 'освещени', 'лента', 'ленту', 'подсветк', 'лаит ', 'лаитс', 'огоньк', 'bombill', 'lampara', 'luz ', 'luces', 'lucec', 'luces', 'foco', 'iluminac', 'iluminar', 'luminari'], s: { 'light-fixture-replacement': 5, 'recessed-lighting': 1, 'chandelier-installation': 0, 'under-cabinet-lighting': 0, 'outdoor-and-landscape-lighting': 0, 'light-switch-or-dimmer-replacement': 0, 'electrical-diagnostic-visit': 0, 'troubleshooting-tripping-breaker-partial-outage': 0, 'holiday-lights-installation': 0, 'smart-switch-installation': 0, 'ceiling-fan-installation': 0 } },
  { k: 'canlight', t: ['кэн лаит', 'кен лаит', 'кэнлаит', 'рисес', 'рисэс', 'встроенн+лампоч', 'встроенн+ламп', 'врезать+светильник', 'врезать+ламп', 'врезать+спот', 'врезать+светодиод', 'врезн+светильник', 'врезн+ламп', 'cut in light', 'recessed', 'recesed', 'can light', 'cans in', 'pot light', 'potlight', 'downlight', 'wafer light', 'точечн', 'споты', 'спотов', 'спот', 'встраиваем', 'встроенн+свет', 'встроенн+светильник', 'ресесд', 'кан лаит', 'empotrad', 'recesad', 'luces de bote', 'botes de luz', 'ojo de buey', 'ojos de buey', 'luces+metid'], s: { 'recessed-lighting': 16 }, x: ['light', 'ceiling'] },
  { k: 'chandelier', t: ['crystal light', 'crystal lamp', 'lampara de cristal', 'chandelier', 'люстр', 'candelabro', 'candil', 'arana', 'шандел'], s: { 'chandelier-installation': 16 }, x: ['light'] },
  { k: 'fan', t: ['fan', 'fans', 'вентилятор', 'ventilador', 'abanico', 'фен '], s: { 'ceiling-fan-installation': 7 } },
  { k: 'yardlight', of: [['light', 'outside']], t: ['uplight', 'up light', 'light+tree', 'light+trees', 'lights+palm', 'light+walkway', 'подсвет+дерев', 'подсвет+дерево', 'подсветк+дерев', 'подсвет+куст', 'подсвет+дорож', 'luces+arbol', 'luz+arbol', 'iluminar+arbol', 'alumbr+camin', 'alumbr+arbol', 'alumbr+jardin', 'iluminar+jardin', 'luces+camin', 'landscap', 'flood light', 'floodlight', 'path light', 'pathway light', 'walkway light', 'motion light', 'motion sensor light', 'porch light', 'yard light', 'garden light', 'security light', 'string light', 'ландшафт', 'прожектор', 'фонар', 'reflector', 'farol'], s: { 'outdoor-and-landscape-lighting': 14, 'light-fixture-replacement': 0 }, x: ['light', 'outside', 'concrete'] },
  { k: 'xmas', t: ['christmas', 'xmas', 'x mas', 'holiday', 'новогодн', 'рождеств', 'праздничн', 'елочн', 'navidad', 'naviden', 'luces+fiestas'], s: { 'holiday-lights-installation': 18, 'outdoor-outlet-weatherproof': 0 }, x: ['light', 'outside', 'roof', 'techo', 'yardlight', 'house'] },
  { k: 'decorate', t: ['украс', 'decorat', 'adornar', 'decorar'], s: { 'holiday-lights-installation': 3 } },
  { k: 'garland', t: ['огоньк', 'огни ', 'огнями', 'lucecitas', 'fairy light', 'fairy lights', 'twinkle light', 'party light', 'bistro light', 'cafe light', 'гирлянд', 'guirnald'], s: { 'holiday-lights-installation': 9, 'outdoor-and-landscape-lighting': 5 }, x: ['light'] },
  { k: 'plafon', t: ['plafon de luz', 'plafon+luz', 'plafon+led'], s: { 'light-fixture-replacement': 10 }, x: ['drywall', 'ceiling'] },
  // ——— breakers and the panel
  { k: 'breaker', t: ['breaker', 'автомат', 'пробк', 'пробок', 'бреикер', 'брекер', 'предохранител', 'fuse ', 'fuses ', 'pastilla', 'interruptor automatic', 'fusible', 'termomagnetic'], s: { 'troubleshooting-tripping-breaker-partial-outage': 5, 'breaker-replacement': 5, 'panel-upgrade-100a-to-200a': 1, 'new-dedicated-circuit': 0, 'electrical-diagnostic-visit': 0, 'subpanel-installation': 0 } },
  { k: 'trips', t: ['keeps popping', 'pops', 'shuts off by itself', 'shut off by itself', 'shuts itself off', 'turns itself off', 'keeps shutting off', 'keeps going off', 'kicks off', 'cuts out', 'вылетает', 'вылетают', 'выкидывает', 'отрубает', 'срабатыва', 'se apaga sola', 'se apaga solo', 'se corta la luz', 'corta la luz', 'se bajan', 'se botan', 'tumba la luz', 'bota la luz', 'trip', 'выбива', 'вышиба', 'вырубает', 'выключается', 'отключается', 'salta', 'brinca', 'se baja', 'se bota', 'bota la', 'se dispara', 'dispara', 'se cae la pastilla', 'se tumba'], s: { 'troubleshooting-tripping-breaker-partial-outage': 9 } },
  { k: 'panel', t: ['electrical box', 'electric box', 'caja de la luz', 'caja de luz', 'caja de pastillas', 'panel ', 'panels ', 'щиток', 'щитк', 'щит', 'электрощит', 'панел', 'электропанел', 'tablero', '200 amp', '200a', '200 ампер', '200 а', 'breaker box', 'fuse box', 'caja de breaker', 'caja de fusible', 'caja electric', 'centro de carga', 'load center', 'zinsco', 'federal pacific', 'electrical service', 'service panel'], s: { 'panel-upgrade-100a-to-200a': 4, 'troubleshooting-tripping-breaker-partial-outage': 2, 'breaker-replacement': 2, 'subpanel-installation': 1, 'electrical-safety-inspection': 0, 'electrical-diagnostic-visit': 0, 'whole-home-surge-protector': 0, 'ev-charger-with-panel-upgrade': 0, 'generator-transfer-switch-or-interlock': 0, 'new-dedicated-circuit': 0 } },
  // The panel itself is named ("breaker panel"), or one breaker in it («автомат в щитке»).
  { k: 'luzpanel', t: ['panel de la luz', 'panel de luz', 'tablero de la luz', 'tablero de luz', 'caja de la luz', 'caja de luz', 'щиток света', 'щит света'], s: {}, x: ['light'] },
  { k: 'panelbox', t: ['electrical box', 'electric box', 'caja de la luz', 'caja de luz', 'caja de pastillas', 'щит+пробк', 'щиток+пробк', 'breaker panel', 'breaker box', 'fuse box', 'electrical panel', 'electric panel', 'main panel', 'электрощит', 'электрическ+щит', 'панель электр', 'panel electric', 'panel principal', 'tablero electric', 'caja de breaker', 'caja de fusible', 'caja electric', 'centro de carga', 'load center', 'electrical service', '100 amp', '200 amp', '200 ампер'], s: { 'panel-upgrade-100a-to-200a': 2 }, x: ['breaker', 'onebreaker'] },
  { k: 'onebreaker', t: ['автомат', 'пробк', 'бреикер', 'брекер', 'pastilla', 'a breaker', 'breaker in', 'breaker switch', 'bad breaker', 'el breaker', 'un breaker'], s: {} },
  { k: 'cbreaker', t: ['circuit breaker', 'breaker de circuito'], s: { 'breaker-replacement': 2 }, x: ['circuit'] },
  { k: 'bigger', t: ['mas grande', 'mas grandes', 'mas chico', 'mas chica', 'mas nuevo', 'mas nueva', 'mas moderno', 'mas potente', 'mas capacidad', 'mas amperes', 'mas amps', 'mas fuerte', 'mas alto', 'mas bajo', 'bigger', 'larger', 'побольше', 'мощнее', 'больше ампер'], s: {}, x: ['more'] },
  // (a shed by itself is no electric work: "build a shed", "the shed is leaning"; with a panel it is, below)
  { k: 'outbuilding', t: ['workshop', 'woodshop', 'shed ', 'sheds ', 'barn ', 'detached garage', 'мастерск', 'сараи', 'сарае', 'сарая', 'cobertizo', 'galpon', 'bodega '], s: {} },
  { k: 'subpanel', of: [['panel', 'more', '!bigger'], ['panel', 'full', '!bigger'], ['panel', 'outbuilding']], t: ['subpanel', 'sub panel', 'second panel', 'second breaker box', 'secondary panel', 'additional panel', 'small panel', 'сабпанел', 'саб панел', 'дополнительн+щит', 'втор+щит', 'втор+щиток', 'еще+щиток', 'sub tablero', 'subtablero', 'segundo panel', 'panel secundario', 'panel adicional', 'otro panel'], s: { 'subpanel-installation': 18 }, x: ['panel', 'panelbox', 'breaker', 'onebreaker', 'more'] },
  { k: 'surge', t: ['сердж протект', 'серж протект', 'серч протект', 'сюрдж протект', 'suppressor', 'узип', 'реле напряжен', 'молниезащит', 'supresor', 'picos ', 'pico de corriente', 'protector de voltaje', 'spikes', 'surge', 'power spike', 'voltage spike', 'lightning', 'перенапряж', 'скачк', 'скачок', 'стабилизатор', 'гроза', 'грозы', 'молни', 'sobretension', 'sobrevoltaje', 'sobrecarga', 'sobre voltaje', 'picos de voltaje', 'picos de luz', 'pico de voltaje', 'variaciones de voltaje', 'descargas+electric', 'protect+appliances', 'защит+техник', 'proteger+aparatos'], s: { 'whole-home-surge-protector': 18 }, x: ['power', 'panel', 'outlet', 'gfci', 'burnt', 'appliances'] },
  { k: 'circuit', t: ['circuit', 'circuito', 'linea electrica'], s: { 'new-dedicated-circuit': 8, '240v-appliance-circuit-range-dryer-oven': 1, 'troubleshooting-tripping-breaker-partial-outage': 0, 'breaker-replacement': 0 } },
  { k: 'dedicated', t: ['dedicated', 'own circuit', 'own line', 'separate circuit', 'separate line', 'own breaker', 'new circuit', 'выделенн', 'отдельн+лини', 'отдельн+автомат', 'отдельн+провод', 'отдельн+розетк', 'отдельн+питани', 'dedicad', 'circuito nuevo', 'circuito aparte', 'circuito propio', 'circuito separado', 'circuito independiente', 'linea aparte', 'linea sola', 'linea propia', 'linea independiente'], s: { 'new-dedicated-circuit': 16, '240v-appliance-circuit-range-dryer-oven': 1 }, x: ['breaker', 'onebreaker', 'circuit'] },
  { k: 'v240', t: ['двести сорок', 'двести двадцать', 'dos cuarenta', 'two forty', '240', '220', '240v', '220v', '240 volt', '220 volt', 'nema', '14 50', '10 30', '14 30', '240в', '220в', '380'], s: { '240v-appliance-circuit-range-dryer-oven': 12, 'level-2-ev-charger-installation': 0, 'hot-tub-or-spa-wiring': 0 }, x: ['outlet', 'gasappl'] },
  { k: 'elecappl', t: ['electric dryer', 'electric range', 'electric stove', 'electric oven', 'electric cooktop', 'induction', 'электрическ+сушилк', 'электросушилк', 'электроплит', 'электрическ+плит', 'электрическ+духовк', 'индукц', 'secadora electric', 'estufa electric', 'horno electric', 'induccion'], s: { '240v-appliance-circuit-range-dryer-oven': 14 }, x: ['gas'] },
  // ——— cars, spare power
  { k: 'ev', t: ['wallbox', 'wall box', 'chevy bolt', 'nissan leaf', 'ioniq', 'mach e', 'rivian', 'lucid', 'model 3', 'model y', 'polestar', 'plug in hybrid', 'phev', 'chargepoint', 'charge point', 'juicebox', 'car charging', 'charge the car', 'charging the car', 'cargar+carro', 'carga+carro', 'зарядить машин', 'заряжать машин', 'зарядит+машин', 'заряж+авто', 'carro hibrido', 'wall connector', 'ev ', 'evs ', 'tesla', 'car charger', 'charging station', 'charge my car', 'charge my ev', 'vehicle charger', 'level 2', 'charger', 'зарядк', 'зарядн', 'электромобил', 'электрокар', 'тесла ', 'теслу ', 'теслы ', 'тесле ', 'чарджер', 'cargador', 'electric car', 'electric vehicle', 'carro electric', 'auto electric', 'coche electric'], s: { 'level-2-ev-charger-installation': 9, 'ev-charger-with-panel-upgrade': 1 }, x: ['outlet', 'v240'] },
  { k: 'evpanel', of: [['ev', 'panel'], ['ev', 'capacity'], ['ev', 'full']], t: [], s: { 'ev-charger-with-panel-upgrade': 26 }, x: ['subpanel', 'panel', 'panelbox', 'more', 'full'] },
  { k: 'capacity', t: ['not enough power', 'enough amps', 'more amps', 'more power', 'capacity', 'overload', 'мощност', 'не хватает электр', 'нагрузк', 'potencia', 'capacidad', 'no alcanza la luz', 'mas amperaje'], s: { 'panel-upgrade-100a-to-200a': 8 }, x: ['power', 'more'] },
  { k: 'generator', t: ['planta+va la luz', 'planta+fue la luz', 'portable generator', 'power inlet', 'generador portatil', 'generator', 'transfer switch', 'interlock', 'inlet box', 'генератор', 'generador', 'planta de luz', 'planta electrica', 'transferencia'], s: { 'generator-transfer-switch-or-interlock': 16 }, x: ['switch', 'outlet', 'power', 'panel', 'backup'] },
  { k: 'powerwall', of: [['cell', 'power'], ['cell', 'backup']], t: ['домашн+батаре', 'накопител+энерг', 'накопител+электр', 'накопител+солнеч', 'solar battery', 'bateria solar', 'батаре+резерв', 'bateria para la casa', 'baterias para la casa', 'powerwall', 'power wall', 'battery backup', 'backup battery', 'home battery', 'house battery', 'battery for the house', 'battery for house', 'battery storage', 'павервол', 'пауэрвол', 'аккумулятор', 'батаре+дом', 'резервн+питани', 'bateria+casa', 'bateria de respaldo', 'baterias de respaldo', 'enphase'], s: { 'home-battery-backup-preparation': 18 }, x: ['power', 'cell', 'ev', 'wall', 'light', 'house'] },
  { k: 'backup', t: ['backup', 'back up power', 'respaldo', 'резервн'], s: { 'generator-transfer-switch-or-interlock': 6, 'home-battery-backup-preparation': 6 }, x: ['power', 'light'] },
  // ——— smoke, old wires, inspection
  { k: 'smoke', t: ['smoke detector', 'smoke alarm', 'smoke det', 'fire alarm', 'fire detector', 'detector', 'alarm', 'датчик+дым', 'датчик', 'детектор', 'смок детектор', 'пожарн', 'alarma'], s: { 'battery-smoke-detector-replacement': 5, 'hardwired-smoke-and-co-detectors': 5 }, x: ['spark'] },
  { k: 'monoxide', t: ['carbon monoxide', 'co detector', 'co alarm', 'co2 detector', 'угарн', 'monoxido'], s: { 'hardwired-smoke-and-co-detectors': 9, 'battery-smoke-detector-replacement': 1 }, x: ['smoke', 'gas'] },
  { k: 'hardwired', t: ['hardwired', 'hard wired', 'hard wire', 'hardwire', 'wired smoke', 'interconnect', 'проводнои ', 'проводные ', 'проводных ', 'от сети', 'к сети', 'с проводом', 'conectados entre', 'conectadas entre', '110v', '120v'], s: { 'hardwired-smoke-and-co-detectors': 2 } },
  { k: 'wiring', t: ['провод ', 'проводом ', 'проводок ', 'cabling', 'cablear', 'electrical wire', 'wiring', 'wire', 'wires', 'wired', 'проводк', 'электропроводк', 'провода ', 'проводов ', 'проводами ', 'cablead', 'cables', 'alambr', 'instalacion electrica'], s: { 'electrical-diagnostic-visit': 3, 'room-rewiring': 4, 'knob-and-tube-wiring-replacement': 2, 'aluminum-wiring-remediation': 2, 'hot-tub-or-spa-wiring': 0, 'electrical-safety-inspection': 0, 'new-outlet-new-wire-run': 1, 'hardwired-smoke-and-co-detectors': 0 } },
  { k: 'barewire', t: ['exposed wire', 'exposed wires', 'bare wire', 'bare wires', 'live wire', 'live wires', 'hanging wire', 'loose wire', 'loose wires', 'wires hanging', 'wires sticking', 'оголен', 'торчат+провод', 'торчит+провод', 'голые провод', 'голыи провод', 'свисает+провод', 'свисают+провод', 'cable pelado', 'cables pelados', 'cables expuestos', 'cables sueltos', 'cable suelto', 'cables colgando', 'alambres sueltos', 'alambres pelados'], s: { 'electrical-diagnostic-visit': 9, 'sparking-outlet-or-burning-smell': 3 } },
  { k: 'elect', t: ['electrical ', 'electrics ', 'электрика ', 'электрику ', 'electricidad ', 'instalacion electrica'], s: {} },
  { k: 'rewire', t: ['rewir', 're wire', 'new wiring', 'перепровод', 'новая проводк', 'новую проводк', 'новая электропроводк', 'новую электропроводк', 'recable', 're cable', 'cables nuevos', 'cableado nuevo'], s: { 'room-rewiring': 12, 'knob-and-tube-wiring-replacement': 0, 'aluminum-wiring-remediation': 0 }, x: ['wiring'] },
  { k: 'knobtube', t: ['ноб энд тьюб', 'ноб энд туб', 'ноб анд тьюб', 'ноб тьюб', 'tubitos de ceramica', 'tubos de ceramica', 'porcelain tube', 'porcelana+cable', 'porcelana+electric', 'porcelana+instalacion', 'porcelain+wir', 'фарфор', 'knob and tube', 'knob tube', 'nob and tube', 'knob n tube', 'k and t', 'knob+tube', 'nob+tube', 'cloth wiring', 'cloth covered', 'porcelain knob', 'ceramic knob', 'кноб', 'старинн', 'изолятор', 'проводк+192', 'проводк+193', 'perilla y tubo', 'cableado antiguo', 'cables de tela'], s: { 'knob-and-tube-wiring-replacement': 20 }, x: ['wiring', 'rewire', 'knob', 'pipe'] },
  { k: 'aluwire', of: [['alum', 'wiring'], ['alum', 'rewire'], ['alum', 'outlet'], ['alum', 'house']], t: ['copalum', 'pigtail'], s: { 'aluminum-wiring-remediation': 18 }, x: ['alum', 'wiring', 'rewire', 'outlet'] },
  { k: 'alum', t: ['aluminum', 'aluminium', 'алюмин', 'aluminio'], s: { 'aluminum-wiring-remediation': 3 } },
  { k: 'doorbell', t: ['quien toca', 'quien esta en la puerta', 'who is at the door', 'who s at the door', 'кто звонит в двер', 'кто за двер', 'кто пришел', 'chime', 'front door camera', 'door camera', 'camera+door', 'камер+двер', 'глазок', 'глазка', 'mirilla', 'camara+puerta', 'videoportero', 'portero electric', 'citofono', 'doorbell', 'door bell', 'ring ', 'дверн+звонок', 'дверн+звонк', 'звонок', 'звонк', 'видеозвон', 'домофон', 'timbre', 'intercom'], s: { 'video-doorbell-installation': 7, 'electrical-diagnostic-visit': 4 }, x: ['door', 'thermostat', 'wiring', 'outside'] },
  { k: 'thermostat', t: ['thermostat', 'nest ', 'ecobee', 'термостат', 'termostat'], s: { 'smart-thermostat-installation': 12 } },
  { k: 'hottub', t: ['hot tub', 'hottub', 'jacuzzi', 'jacuzi', 'yacuzi', 'yacuzzi', 'spa ', 'whirlpool tub', 'джакузи', 'спа ', 'хот таб', 'гидромассаж', 'hidromasaje', 'tina caliente'], s: { 'hot-tub-or-spa-wiring': 16 }, x: ['tub', 'outside', 'v240', 'wiring', 'outlet', 'power', 'hot'] },
  // ——— on the wall
  { k: 'sauna', t: ['sauna', 'saunas', 'саун', 'парилк', 'парнои'], s: { 'hot-tub-or-spa-wiring': 6, '240v-appliance-circuit-range-dryer-oven': 5, 'new-dedicated-circuit': 5 } },
  { k: 'tv', t: ['flat screen', 'flatscreen', 'soundbar', 'sound bar', 'surround sound', 'sound system', 'projector', 'проектор', 'саундбар', 'плазм', 'proyector', 'barra de sonido', 'hide wires', 'hide the wires', 'hide cables', 'hide the cables', 'hide cords', 'спрятать провод', 'спрятать кабел', 'esconder+cable', 'ocultar+cable', 'tv', 'tvs', 'television', 'samsung frame', 'frame tv', 'телевизор', 'тв', 'телек', 'televis', 'tele ', 'pantalla'], s: { 'tv-wall-mounting': 7 }, x: ['wiring'] },
  { k: 'shelf', t: ['shelf', 'shelves', 'shelving', 'полка ', 'полку ', 'полки ', 'полок ', 'полочк', 'стеллаж', 'repisa', 'estante', 'entrepan'], s: { 'shelves-installation': 7, 'furniture-assembly': 0 } },
  { k: 'paintwork', t: ['large painting job', 'large painting project', 'large painting contractor', 'large painting compan', 'large painting work', 'large painting service'], s: { 'paint-touch-up-one-wall-or-room': 0 }, x: ['picture'] }, // a large painting hangs on the wall, a large painting job is done with paint (stands before the picture, which would take the paint away)
  { k: 'picture', t: ['cuelgue+pintur', 'colgar+pintur', 'cuelgue+cuadr', 'picture frame', 'wall clock', 'tapestry', 'настенн+час', 'рамк', 'рамок', 'рамоч', 'гобелен', 'reloj de pared', 'picture', 'mirror', 'hang+painting ', 'hung+painting ', 'mount+painting ', 'put up a painting', 'put up painting', 'put a painting up', 'framed painting', 'oil painting', 'heavy painting', 'large painting', 'painting fell', 'painting off the wall', 'painting back up', 'paintings ', 'artwork', 'art ', 'poster', 'canvas', 'photos ', 'photo frame', 'gallery wall', 'картин', 'зеркал', 'фотографии ', 'фотографию ', 'фото ', 'постер', 'cuadro', 'espejo', 'fotos ', 'arte ', 'retrato', 'pintura en la pared'], s: { 'pictures-mirrors-and-art-hanging': 8 }, x: ['paint'] },
  { k: 'hooks', t: ['coat rack', 'coat hook', 'wall hook', 'wall hooks', 'towel bar', 'towel rack', 'towel holder', 'towel ring', 'paper holder', 'вешалк', 'крючок', 'крючк', 'крючков', 'держател', 'полотенц', 'toallero', 'perchero', 'gancho', 'porta papel', 'portarrollo', 'porta toalla'], s: { 'small-repairs-hourly': 7, 'pictures-mirrors-and-art-hanging': 6, 'shelves-installation': 3 } }, // no job of its own: the page asks
  { k: 'curtain', t: ['curtain', 'blind', 'drape', 'window shade', 'roller shade', 'shades', 'карниз', 'штор', 'занавес', 'жалюзи', 'гардин', 'блаинд', 'cortina', 'cortiner', 'persiana'], s: { 'curtain-rods-and-blinds': 16 }, x: ['window', 'shower'] },
  // ——— to be put together
  { k: 'furniture', t: ['dining set', 'dinette', 'sectional', 'recliner', 'bench ', 'credenza', 'hutch', 'tv stand', 'media console', 'entertainment center', 'bar stool', 'bar stools', 'табурет', 'скамеик', 'скамья', 'этажерк', 'тв тумб', 'тумба под телевизор', 'туалетныи столик', 'taburete', 'banca ', 'banquito', 'centro de entretenimiento', 'furniture', 'desk', 'dresser', 'table', 'chair', 'bookcase', 'bookshelf', 'nightstand', 'sofa', 'couch', 'futon', 'мебел', 'комод', 'стол ', 'стола ', 'столик', 'стул', 'кресл', 'диван', 'тумбочк', 'mueble', 'escritorio', 'mesa ', 'mesas ', 'silla ', 'sillas ', 'comoda', 'librero', 'sillon', 'buro '], s: { 'furniture-assembly': 6, 'bed-or-wardrobe-assembly': 1, 'outdoor-furniture-and-grill-assembly': 0 } },
  { k: 'ikea', t: ['ikea', 'икеа', 'икеи', 'икею'], s: { 'furniture-assembly': 4, 'bed-or-wardrobe-assembly': 1 } },
  { k: 'bed', t: ['armar closet', 'armar un closet', 'armar el closet', 'ensamblar closet', 'ensamblar un closet', 'assemble closet', 'assemble a closet', 'bedroom set', 'bedroom furniture', 'muebles de la recamara', 'muebles de recamara', 'juego de recamara', 'спальныи гарнитур', 'headboard', 'loft bed', 'platform bed', 'daybed', 'изголовь', 'колыбел', 'cabecera', 'base de cama', 'bed ', 'beds ', 'bedframe', 'bunk', 'crib', 'wardrobe', 'armoire', 'pax ', 'murphy bed', 'кроват', 'шкаф', 'гардероб', 'купе ', 'cama ', 'camas ', 'litera', 'ropero', 'armario', 'cuna ', 'closet armable', 'closet system'], s: { 'bed-or-wardrobe-assembly': 7, 'furniture-assembly': 3, 'wall-cabinet-mounting': 0, 'cabinet-door-and-drawer-fixes': 0, 'childproofing': 0 } },
  { k: 'grill', of: [['furniture', 'outside']], t: ['patio dining', 'outdoor dining', 'patio furniture', 'outdoor furniture', 'patio table', 'patio chairs', 'muebles de patio', 'muebles de jardin', 'juego de patio', 'juego de jardin', 'comedor de patio', 'porch swing', 'hammock', 'гамак', 'hamaca', 'pergola kit', 'grill', 'bbq', 'barbecue', 'gazebo', 'smoker', 'traeger', 'patio set', 'lawn chair', 'гриль', 'барбекю', 'мангал', 'беседк', 'садов+мебел', 'parrilla', 'asador', 'muebles de terraza'], s: { 'outdoor-furniture-and-grill-assembly': 14, 'gas-line-installation-extension': 0 }, x: ['furniture', 'outside', 'deck'] },
  { k: 'gym', t: ['home gym', 'pull up bar', 'punching bag', 'dumbbell', 'barbell', 'smith machine', 'силов+рам', 'силов+стоик', 'силов+тренаж', 'штанг', 'турник', 'гантел', 'боксерск', 'saco de box', 'costal de box', 'remadora', 'maquina de ejercicio', 'bicicleta', 'exercise bike', 'stationary bike', 'spin bike', 'treadmill', 'peloton', 'elliptical', 'exercise', 'gym ', 'workout', 'weight bench', 'rowing machine', 'rower', 'bowflex', 'power rack', 'squat rack', 'тренаж', 'беговая', 'беговую', 'беговои', 'велотренаж', 'эллип', 'спортзал', 'шведск+стенк', 'caminadora', 'eliptica', 'ejercicio', 'gimnasio', 'cinta de correr', 'corredora', 'pesas'], s: { 'exercise-equipment-assembly': 16 }, x: ['furniture', 'power', 'outside', 'concrete'] },
  { k: 'playset', t: ['play structure', 'playstructure', 'playset', 'play set', 'swing', 'trampoline', 'playground', 'playhouse', 'play house', 'jungle gym', 'slide for kids', 'sandbox', 'basketball hoop', 'качел', 'батут', 'игров', 'плеисет', 'детск+площадк', 'детск+городок', 'детск+горк', 'песочниц', 'домик для детеи', 'columpio', 'trampolin', 'brincolin', 'resbaladilla', 'tobogan', 'juego+ninos', 'juegos infantil', 'juego infantil', 'casita+juego', 'casita para ninos'], s: { 'kids-playset-assembly': 16 }, x: ['gym', 'outside', 'furniture', 'baby', 'adu', 'concrete'] },
  // ——— walls and paint
  { k: 'drywall', t: ['wallboard', 'gypsum', 'popcorn ceiling', 'popcorn', 'гипрок', 'tabla roca', 'enyesar', 'repellar', 'drywall', 'dry wall', 'sheetrock', 'plaster', 'гипсокартон', 'драивол', 'драивалл', 'шитрок', 'штукатур', 'шпакл', 'шпатл', 'tablaroca', 'panel de yeso', 'yeso', 'plafon', 'textura'], s: { 'drywall-patch-and-repair': 5, 'drywall-installation-whole-room': 4 }, x: ['roof', 'panel'] },
  { k: 'hole', t: ['дыр ', 'hole', 'dent', 'дырк', 'дыра ', 'дыру ', 'дыры ', 'дырок ', 'дырочк', 'отверст', 'вмятин', 'hoyo', 'agujero', 'hueco', 'tapar hoyo', 'tapar un hoyo', 'tapar agujero'], s: { 'drywall-patch-and-repair': 8, 'roof-repair': 0, 'pipe-leak-repair': 0, 'siding-repair': 0, 'window-and-door-screen-repair': 0 } },
  { k: 'patch', t: ['подмазать', 'замазать', 'patch', 'заделать', 'заделк', 'залатать', 'resanar', 'resane', 'parchar', 'parche'], s: { 'drywall-patch-and-repair': 6, 'roof-repair': 0 } },
  { k: 'patched', of: [['patch', 'wall'], ['patch', 'ceiling'], ['patch', 'drywall']], t: [], s: { 'drywall-patch-and-repair': 10 }, x: ['patch', 'drywall'] },
  { k: 'wallhole', of: [['hole', 'wall'], ['hole', 'ceiling'], ['hole', 'drywall']], t: [], s: { 'drywall-patch-and-repair': 14 }, x: ['hole', 'drywall', 'patch', 'patched', 'knob'] },
  { k: 'paint', t: ['accent wall', 'акцентн+стен', 'pared de acento', 'color+wall', 'color+walls', 'цвет+стен', 'color+pared', 'color+paredes', 'coat of', 'two coats', 'repaint', 'подкрас', 'paint', 'покрас', 'перекрас', 'окрас', 'красит', 'краск', 'маляр', 'побел', 'pintar', 'pinte', 'pintur', 'pintor', 'repint'], s: { 'paint-touch-up-one-wall-or-room': 8 } },
  { k: 'wallpaper', t: ['wallpaper', 'wall paper', 'обои', 'обоев', 'обоями', 'papel tapiz', 'tapiz', 'empapelad', 'papel+pared'], s: { 'wallpaper-removal-small-area': 18 }, x: ['wall', 'paint'] },
  // ——— doors, windows, cabinets
  { k: 'door', t: ['door', 'двер', 'puerta'], s: { 'door-repair-and-adjustment': 5, 'interior-door-replacement-pre-hung': 2, 'door-lock-and-hardware-replacement': 1, 'weatherstripping': 1, 'window-and-door-screen-repair': 0, 'cabinet-door-and-drawer-fixes': 0, 'video-doorbell-installation': 0, 'baseboard-and-trim-repair': 0, 'small-repairs-hourly': 0 } },
  { k: 'offtrack', t: ['off track', 'off the track', 'off its track', 'off the rail', 'off the rails', 'off its rail', 'рельс', 'рельсов', 'направляющ', 'riel ', 'rieles', 'carril'], s: {} },
  { k: 'slidedoor', of: [['offtrack', 'door', '!drawer', '!screen', '!bugscreen']], t: ['bifold', 'bi fold', 'pocket door', 'barn door', 'closet door', 'closet doors', 'sliding closet', 'раздвижн+шкаф', 'раздвижн+купе', 'двер+купе', 'дверь купе', 'двер+гардероб', 'puerta del closet', 'puertas del closet', 'puerta de closet', 'puerta corrediza del closet', 'puerta+ropero', 'puerta+armario'], s: { 'door-repair-and-adjustment': 9, 'interior-door-replacement-pre-hung': 4 }, x: ['door', 'bed', 'cabinet', 'cabdoor'] },
  { k: 'lock', t: ['замочник', 'замочк', 'dead bolt', 'keyless', 'key stuck', 'lost my key', 'lost my keys', 'lost the keys', 'lost keys', 'key broke', 'key won t', 'house key', 'house keys', 'ключ+двер', 'ключ+застрял', 'потерял ключ', 'потеряла ключ', 'потеряли ключ', 'llave+cerradura', 'llave+chapa', 'perdi las llaves', 'perdi mis llaves', 'perdi la llave', 'copia de llave', 'lock', 'locks', 'locksmith', 'deadbolt', 'latch ', 'rekey', 'keypad', 'замок', 'замк', 'засов', 'щеколд', 'личинк', 'cerradur', 'chapa', 'cerrojo', 'pestillo', 'candado', 'cerrajer'], s: { 'door-lock-and-hardware-replacement': 9, 'door-repair-and-adjustment': 0, 'childproofing': 0 } },
  { k: 'draft', t: ['weatherstrip', 'weather strip', 'weather seal', 'door seal', 'door sweep', 'draft', 'drafty', 'air coming', 'cold air', 'rubber+door', 'уплотнител', 'утепл', 'сквозн', 'сквозит', 'поддува', 'дует', 'резинк+двер', 'burlete', 'corriente de aire', 'corrientes de aire', 'chiflon', 'entra aire', 'entra el aire', 'entra frio', 'entra el frio', 'se mete el aire', 'se mete el frio', 'entre aire', 'guardapolvo', 'tira+puerta', 'goma+puerta', 'empaque+puerta'], s: { 'weatherstripping': 14, 'caulking-kitchen-bath-windows': 0, 'window-replacement': 0 }, x: ['caulk', 'seal'] },
  { k: 'screen', t: ['mosquito net', 'mosquitero', 'москитк', 'москитн', 'сеток', 'rescreen', 're screen', 'сетчат', 'window screen', 'screen door', 'door screen', 'patio screen', 'mesh', 'screen ', 'screens ', 'сетк', 'скрин', 'malla', 'tela de la ventana'], s: { 'window-and-door-screen-repair': 4 } },
  { k: 'bugscreen', t: ['москитн', 'от комаров', 'mosquiter', 'mosquito screen', 'bug screen', 'fly screen'], s: { 'window-and-door-screen-repair': 14 }, x: ['window', 'door', 'screen'] },
  { k: 'kcabs', t: ['alacenas ', 'alacenas de cocina', 'kitchen cabinets', 'кухонн+шкаф', 'кухонн+шкафчик', 'шкаф+кухн', 'gabinetes de cocina', 'gabinetes de la cocina', 'gabinetes cocina'], s: {} },
  { k: 'cabinet', t: ['cabinet', 'cupboard', 'medicine cabinet', 'кухонн+шкаф', 'кухонн+шкафчик', 'шкафчик', 'навесн+шкаф', 'фасад+кухн', 'аптечк', 'кабинеты ', 'gabinete', 'alacena', 'botiquin'], s: { 'cabinet-door-and-drawer-fixes': 3, 'wall-cabinet-mounting': 3, 'under-cabinet-lighting': 0, 'kitchen-remodel': 1, 'childproofing': 0 }, x: ['bed'] },
  { k: 'cabdoor', of: [['hinge', 'cabinet'], ['knob', 'cabinet'], ['door', 'cabinet'], ['hinge', 'bed'], ['door', 'bed']], t: ['дверц', 'дверок', 'дверк', 'фасады ', 'фасадов ', 'фасадами ', 'puertita'], s: { 'cabinet-door-and-drawer-fixes': 18 }, x: ['door', 'bed', 'cabinet', 'hinge', 'knob', 'hang'], part: true },
  { k: 'drawer', t: ['drawer', 'soft close', 'ящик', 'выдвижн', 'cajon', 'gaveta'], s: { 'cabinet-door-and-drawer-fixes': 12, 'furniture-assembly': 0 } },
  // ——— wood, yard, roof
  { k: 'trim', t: ['baseboard', 'base board', 'trim ', 'crown', 'moldur', 'molding', 'moulding', 'casing', 'quarter round', 'плинтус', 'наличник', 'молдинг', 'галтел', 'багет', 'беисборд', 'zocalo', 'zoclo', 'rodapie', 'cornisa'], s: { 'baseboard-and-trim-repair': 14 }, x: ['door', 'window'] },
  { k: 'nearby', t: ['cerca de la', 'cerca del', 'cerca de mi', 'cerca de un', 'cerca de aqui', 'cerca de los', 'cerca de las', 'cerca de el'], s: {}, x: ['fence'] }, // "near the", not the fence
  { k: 'allaround', t: ['вокруг участка', 'вокруг дома', 'вокруг двора', 'around the yard', 'around my yard', 'around yard', 'around the property', 'around my property', 'around the house', 'around backyard', 'around the backyard', 'entre vecinos', 'alrededor de la casa', 'alrededor del patio', 'alrededor del terreno', 'alrededor del jardin'], s: {} },
  { k: 'fence', t: ['калиток', 'fence', 'gate ', 'gates ', 'забор', 'калитк', 'фенс', 'ограда ', 'ограду ', 'ограды ', 'изгород', 'ворота ', 'ворот ', 'штакетник', 'cerca ', 'cercas ', 'cerco', 'barda', 'reja ', 'rejas ', 'porton', 'verja', 'valla '], s: { 'fence-and-gate-repair': 5, 'new-fence-installation': 4 }, x: ['outside'] },
  { k: 'post', t: ['post ', 'posts ', 'picket', 'столб', 'poste ', 'postes '], s: { 'fence-and-gate-repair': 3, 'structural-framing-repair': 0 } },
  { k: 'fencepart', of: [['fence', 'post'], ['fence', 'board'], ['fence', 'hinge'], ['fence', 'lock']], t: [], s: { 'fence-and-gate-repair': 14 }, x: ['post', 'board', 'hinge', 'lock', 'knob'], part: true },
  { k: 'fencing', t: ['privacy fence', 'property line', 'chain link', 'огородить', 'огражден', 'глух+забор', 'cerca de privacidad', 'cercar '], s: { 'new-fence-installation': 9 }, x: ['outside'] },
  { k: 'deck', t: ['plataforma de madera', 'wood terrace', 'wooden terrace', 'wood platform', 'wooden platform', 'деревянн+настил', 'patio de madera', 'deck', 'decks', 'террас', 'дек ', 'дека ', 'деку ', 'деке ', 'настил', 'веранд', 'terraza', 'деки '], s: { 'deck-building': 4, 'deck-board-replacement-small-area': 3, 'pressure-washing': 0, 'handrail-installation': 0 }, x: ['outside'] },
  { k: 'trex', t: ['trex', 'composite deck', 'redwood deck'], s: { 'deck-building': 5, 'deck-board-replacement-small-area': 1 } },
  { k: 'board', t: ['board', 'plank', 'доск', 'досок', 'досоч', 'tabla ', 'tablas ', 'tablon'], s: { 'deck-board-replacement-small-area': 2, 'fence-and-gate-repair': 1, 'siding-repair': 0, 'baseboard-and-trim-repair': 0, 'flooring-installation-per-room': 0, 'squeaky-floor-fix': 0 } },
  { k: 'handrail', t: ['хендреил', 'хэндреил', 'хендрэил', 'рэилинг', 'реилинг', 'agarradera ', 'agarraderas ', 'agarrador ', 'barras de apoyo', 'barra de apoyo', 'barras de seguridad', 'barra de seguridad', 'handrail', 'hand rail', 'railing', 'banister', 'bannister', 'stair rail', 'grab bar', 'grab rail', 'baluster', 'перил', 'поручен', 'балясин', 'pasamano', 'barandal', 'baranda', 'barandilla'], s: { 'handrail-installation': 16 }, x: ['stairs', 'deck', 'bathroom', 'shower'] },
  { k: 'gutter', t: ['gutter', 'downspout', 'down spout', 'rain spout', 'водосток', 'водосточн', 'желоб', 'ливнев', 'ливнесток', 'гаттер', 'canaleta', 'canalon', 'canales', 'bajante', 'canoas'], s: { 'gutter-cleaning': 14 }, x: ['roof', 'drain', 'outside', 'rain'] },
  { k: 'pwash', t: ['прешер вош', 'прешур вош', 'прессур вош', 'пауэр вош', 'павер вош', 'pressure washer', 'blast off', 'blasted off', 'pressure wash', 'pressurewash', 'power wash', 'powerwash', 'pressure clean', 'high pressure wash', 'моик+давлен', 'мытье+давлен', 'помыть+давлен', 'отмыть+давлен', 'моик+керхер', 'керхер', 'моик+фасад', 'моик+двор', 'моик+дорожк', 'моик+драивеи', 'моик+террас', 'моик+забор', 'моик+дома ', 'lavado a presion', 'lavar a presion', 'lavado de presion', 'hidrolavad', 'limpi+presion', 'lavar+presion', 'lavado+presion'], s: { 'pressure-washing': 18, 'hydro-jetting': 0 }, x: ['pressure', 'power', 'clean', 'outside', 'concrete', 'deck', 'siding', 'strong', 'sink', 'fence', 'house', 'wall'] },
  { k: 'grout', t: ['граут', 'перезатер', 'grout', 'regrout', 'затирк', 'перезатир', 'затереть', 'перетереть', 'межплиточн', 'швы+плитк', 'швов+плитк', 'швах+плитк', 'шов+плитк', 'boquilla', 'emboquill', 'lechada', 'lechar', 'juntas'], s: { 'grout-repair-and-regrouting': 16, 'tile-replacement-a-few-tiles': 1 }, x: ['shower', 'tub', 'tile', 'seal'] },
  { k: 'tile', t: ['tile', 'tiles', 'tiler', 'tiling', 'плитк', 'плиток', 'плиточник', 'кафел', 'таил', 'azulej', 'loseta', 'ceramica', 'mosaico', 'baldosa'], s: { 'tile-replacement-a-few-tiles': 6, 'grout-repair-and-regrouting': 4, 'flooring-installation-per-room': 0 } },
  { k: 'laminate', t: ['laminat', 'hardwood', 'vinyl plank', 'vinyl floor', 'lvp', 'lvt', 'carpet', 'parquet', 'linoleum', 'wood floor', 'ламинат', 'паркет', 'ковролин', 'линолеум', 'винил', 'laminad', 'duela', 'alfombra', 'parque ', 'vinil', 'vinilico'], s: { 'flooring-installation-per-room': 12, 'squeaky-floor-fix': 0 }, x: ['floor', 'board', 'siding'] },
  { k: 'baby', t: ['baby', 'babies', 'toddler', 'child', 'children', 'ребенк', 'детеи', 'детск', 'малыш', 'младен', 'bebe', 'bebes', 'nino ', 'ninos '], s: { 'childproofing': 1 } },
  { k: 'antitip', t: ['fijar+mueble', 'fijar+librero', 'que no le caiga', 'no le caigan', 'no se caiga encima', 'anti tip', 'antitip', 'tip over', 'tipping over', 'tips over', 'don t tip', 'doesn t tip', 'not tip', 'strap+dresser', 'strap+bookcase', 'strap+bookshelf', 'strap+furniture', 'strap+tv', 'закреп+комод', 'прикреп+комод', 'прикрут+комод', 'чтобы не упал', 'чтоб не упал', 'чтобы не опрокин', 'не опрокин', 'que no se caiga', 'que no se voltee', 'no se voltee', 'volcar', 'asegurar+mueble', 'asegurar+comoda', 'asegurar+librero', 'fijar+comoda'], s: { 'childproofing': 4 } }, // furniture held to the wall
  { k: 'anchor', t: ['anchor', 'anchors', 'anchored', 'anchoring', 'anclar'], s: {} },
  { k: 'childsafe', of: [['baby', 'fence'], ['baby', 'lock'], ['baby', 'stairs'], ['baby', 'cabinet'], ['baby', 'outlet'], ['baby', 'drawer'], ['baby', 'handrail'], ['antitip', 'furniture'], ['antitip', 'bed'], ['antitip', 'shelf'], ['antitip', 'baby'], ['antitip', 'tv', 'baby'], ['antitip', 'cabinet'], ['anchor', 'furniture'], ['anchor', 'bed']], t: ['childproof', 'child proof', 'baby proof', 'babyproof', 'baby gate', 'child safety', 'baby safety', 'safety gate', 'защит+детеи', 'защит+ребенк', 'от детеи', 'от ребенка', 'от малыша', 'безопасн+дет', 'безопасн+ребен', 'a prueba de nino', 'a prueba de bebe', 'seguridad+nino', 'seguridad+bebe', 'segura+nino', 'segura+bebe', 'proteccion+nino', 'proteger+ninos', 'rejita', 'barrera+bebe'], s: { 'childproofing': 20 }, x: ['baby', 'door', 'fence', 'lock', 'cabinet', 'stairs', 'drawer', 'bed', 'outlet', 'window', 'handrail', 'gfci', 'house', 'surge', 'antitip', 'anchor', 'furniture', 'shelf', 'hang'] },
  { k: 'ebill', t: ['electric bill', 'electricity bill', 'electrical bill', 'power bill', 'pg e bill', 'pge bill', 'счет за электр', 'счета за электр', 'счет за свет', 'recibo de luz', 'recibo de la luz', 'cuenta de luz', 'cuenta de la luz', 'factura de luz'], s: { 'electrical-diagnostic-visit': 8, 'electrical-safety-inspection': 4 }, x: ['toohigh', 'electrician', 'light'] },
  { k: 'roomheat', t: ['wall heater', 'space heater', 'baseboard heater', 'floor heater', 'heated floor', 'fireplace insert', 'обогревател', 'теплыи пол', 'calenton', 'calefactor'], s: { 'new-dedicated-circuit': 0 }, x: ['heater', 'boiler', 'wall', 'floor'] },
  { k: 'hvac', t: ['hvac', 'furnace', 'ac ', 'a c', 'air condition', 'heat pump', 'air ', 'кондиционер', 'печк', 'печь', 'печи ', 'отоплени', 'фурнас', 'фурнеис', 'вентиляц', 'воздушн', 'воздух', 'aire ', 'calefac', 'clima '], s: { 'new-dedicated-circuit': 0, 'smart-thermostat-installation': 0 } },
  { k: 'airfilter', of: [['filter', 'hvac']], t: ['hvac filter', 'air filter', 'furnace filter', 'ac filter', 'a c filter'], s: { 'hvac-filter-replacement': 18 }, x: ['filter', 'drinking', 'fan', 'hvac'] },
  // ——— the house itself
  { k: 'window', t: ['window', 'окно ', 'окна ', 'окну ', 'окне ', 'окном ', 'окон', 'стеклопакет', 'виндоу', 'ventan', 'ventana', 'double pane', 'dual pane'], s: { 'window-replacement': 3, 'window-and-door-screen-repair': 2, 'caulking-kitchen-bath-windows': 0, 'weatherstripping': 0, 'curtain-rods-and-blinds': 0, 'baseboard-and-trim-repair': 0 } },
  { k: 'roof', t: ['skylight', 'sky light', 'мансардн+окн', 'мансардное окно', 'tragaluz', 'claraboya', 'roof', 'крыш', 'кровл', 'кровельщик', 'руф', 'черепиц', 'techo ', 'techos ', 'tejado', 'tejas ', 'teja ', 'azotea', 'shingle', 'шингл', 'rufo '], s: { 'roof-repair': 6 } },
  { k: 'roofer', t: ['roofer', 'кровельщик', 'techador', 'черепиц', 'shingle', 'шингл', 'tejas ', 'teja ', 'azotea', 'gotera', 'tejado'], s: { 'roof-repair': 5 } },
  { k: 'siding', of: [['drywall', 'outside']], t: ['forro+casa', 'tablas+fuera', 'clapboards', 'штукатурк+фасад', 'siding', 'stucco', 'hardie', 'clapboard', 'саидинг', 'обшивк', 'фасад ', 'фасада ', 'фасаду ', 'фасаде ', 'fachada', 'вагонк', 'revestimiento', 'recubrimiento', 'estuco', 'forro exterior'], s: { 'siding-repair': 14, 'pressure-washing': 0, 'paint-touch-up-one-wall-or-room': 0 }, x: ['drywall'] },
  { k: 'concrete', t: ['paver', 'pavers', 'брусчатк', 'adoquin', 'подъезд', 'драивв', 'concrete', 'cement', 'бетонир', 'driveway', 'walkway', 'sidewalk', 'дорожк', 'тротуар', 'бетон', 'цемент', 'подъездн', 'драивеи ', 'драивея ', 'драивэи', 'площадк', 'concreto', 'cemento', 'hormigon', 'banqueta', 'entrada de carro', 'entrada del carro', 'entrada para carro', 'entrada de auto'], s: { 'concrete-patio-or-driveway': 9, 'pressure-washing': 0, 'slab-leak-repair': 0, 'foundation-repair': 0 } },
  { k: 'pour', t: ['pour ', 'pouring', 'залить', 'заливк', 'colar ', 'colado', 'verter'], s: { 'concrete-patio-or-driveway': 5 } },
  { k: 'foundation', t: ['foundation', 'фундамент', 'cimiento', 'cimentac', 'fundacion', 'zapatas'], s: { 'foundation-repair': 12, 'slab-leak-repair': 0, 'structural-framing-repair': 0 } },
  { k: 'retrofit', t: ['retrofit', 'brace and bolt', 'bolt+foundation', 'сеисмоусилен', 'refuerzo sismico', 'reforzamiento'], s: { 'foundation-repair': 18, 'structural-framing-repair': 8 }, x: ['seismic', 'foundation', 'house'] },
  { k: 'settling', t: ['slopes', 'slanted', 'floor sags', 'sagging floor', 'неровн+пол', 'пол+уклон', 'крен ', 'inclinad', 'ladead', 'settling', 'sinking ', 'house is shifting', 'floor is sloping', 'sloping floor', 'uneven floor', 'просел', 'проседа', 'осел ', 'оседа', 'накренил', 'se hunde', 'hundiend', 'se esta hundiendo', 'desnivelad'], s: { 'foundation-repair': 9 } },
  { k: 'framing', t: ['framing ', 'joist', 'beam', 'load bearing', 'structur', 'dry rot', 'stud ', 'studs ', 'rafter', 'балк', 'балок', 'каркас', 'несущ', 'конструкц', 'стропил', 'перекрыти', 'viga', 'estructur', 'columna', 'madera podrida', 'стоики '], s: { 'structural-framing-repair': 11, 'interior-wall-removal': 0, 'foundation-repair': 0 } },
  { k: 'reinforce', t: ['reinforc', 'усилить', 'усилен', 'укреп', 'reforz', 'sostien'], s: { 'structural-framing-repair': 6, 'foundation-repair': 4 } },
  { k: 'adu', t: ['эи ди ю', 'эиди ю', 'эидию', 'unidad separada', 'unidad+terreno', 'unidad+patio', 'separate unit', 'adu ', 'accessory dwelling', 'granny flat', 'granny unit', 'in law', 'inlaw', 'guest house', 'guesthouse', 'backyard cottage', 'backyard house', 'backyard unit', 'backyard home', 'tiny house', 'casita', 'house+parents', 'гостев+дом', 'домик', 'второи дом', 'отдельныи дом', 'дом на участке', 'дома на участке', 'дом+родителеи', 'аду ', 'casa de huespedes', 'casa pequena', 'casa chica', 'casa en el patio', 'casa atras', 'casa+papas', 'unidad adicional', 'unidad accesoria'], s: { 'adu-construction': 18 }, x: ['outside', 'build', 'house'] },
  { k: 'level2', t: ['second story', 'second floor', '2nd floor', '2nd story', 'another floor', 'another story', 'segundo piso', 'segunda planta', 'второи этаж', 'этаж сверху'], s: {} }, // to be built, or only where it is
  { k: 'addition', t: ['экстеншн', 'экстеншен', 'экстеншон', 'house bigger', 'home bigger', 'casa mas grande', 'hacer mas grande la casa', 'сделать дом больше', 'увеличить дом', 'дом побольше', 'agrandar la casa', 'ampliar la casa', 'second story addition', 'add a second story', 'build a second story', 'second floor addition', 'add a second floor', 'add a floor', 'add another floor', 'достро', 'второи этаж постро', 'построить второи этаж', 'надстроить', 'добавить этаж', 'agregar segundo piso', 'agregar un segundo piso', 'construir segundo piso', 'construir un segundo piso', 'hacer segundo piso', 'hacer un segundo piso', 'levantar un segundo piso', 'anadir un piso', 'anadir un segundo piso', 'room addition', 'home addition', 'house addition', 'addition to', 'add a room', 'add room', 'add a bedroom', 'add another room', 'add bedroom', 'extra bedroom', 'extra room', 'extend the house', 'extend house', 'extend my house', 'extension', 'bump out', 'пристро', 'расшир+дом', 'добавить комнат', 'добавить спальн', 'еще одну комнат', 'дополнительн+комнат', 'надстро', 'ampliacion', 'ampliar', 'agregar un cuarto', 'agregar cuarto', 'agregar una recamara', 'agregar una habitacion', 'agregar habitacion', 'cuarto adicional', 'cuarto extra', 'construir un cuarto', 'construir otro cuarto', 'otro cuarto', 'cuarto mas', 'recamara extra'], s: { 'room-addition': 16 }, x: ['more', 'build', 'room', 'floor', 'house'] },
  { k: 'living', t: ['living space', 'departamento para', 'un departamento', 'apartment to rent', 'rental unit', 'extra space', 'more space', 'to rent out', 'for rent', 'para rentar', 'под сдачу', 'для сдачи', 'жилое помещени', 'жилая площад', 'mas espacio'], s: { 'adu-construction': 7, 'garage-conversion': 6, 'room-addition': 6 } },
  { k: 'openup', t: ['open up', 'opening up', 'open it up', 'раскрыть', 'открыть стен', 'объединить', 'abrir ', 'abrir la pared'], s: {} },
  { k: 'wallout', of: [['openup', 'wall', '!pipe', '!leak', '!wiring']], t: ['tirar pared', 'tumbar pared', 'quitar pared', 'tirar+muro', 'tirar una barda', 'derrumbar', 'сломать стен', 'сломать перегород', 'open up floor', 'floor plan', 'open plan', 'open up the space', 'abrir+cocina', 'abrir+espacio', 'abrir+concepto', 'remove a wall', 'remove the wall', 'remove wall', 'take down a wall', 'take out a wall', 'take out the wall', 'take down the wall', 'knock down a wall', 'knock down wall', 'knock out a wall', 'tear down a wall', 'tear down the wall', 'tear down wall', 'open concept', 'open floor plan', 'open up the kitchen', 'open up kitchen', 'снести стен', 'снос стен', 'убрать стен', 'перенести стен', 'демонтаж стен', 'перегородк', 'объединить кухн', 'partition', 'quitar una pared', 'quitar la pared', 'tumbar una pared', 'tumbar la pared', 'tirar una pared', 'tirar la pared', 'derribar', 'quitar+muro', 'tumbar+muro', 'mover+pared', 'demoler', 'abrir la cocina', 'abrir cocina'], s: { 'interior-wall-removal': 18 }, x: ['wall', 'kitchen', 'remodel', 'move'] },
  // ——— Parts of a thing: "replace the toilet flapper" is a repair of the tank and no new toilet.
  { k: 'flapper', t: ['flapper', 'fill valve', 'flush valve', 'ballcock', 'valvula de llenado', 'valvula de descarga'], s: { 'running-toilet-repair': 14 } },
  { k: 'innards', t: ['flapper', 'fill valve', 'flush valve', 'ballcock', 'float', 'handle', 'lever', 'button', 'chain', 'поплав', 'арматур', 'клапан', 'кнопк', 'рычаг', 'flotador', 'sapo ', 'pera ', 'palanca', 'manija', 'boton', 'valvula de llenado', 'valvula de descarga'], s: {} },
  { k: 'tankpart', of: [['innards', 'toilet'], ['innards', 'cistern'], ['innards', 'bano', '!faucet', '!outlet', '!shower', '!door', '!switch', '!light']], t: ['кнопк+слив', 'кнопк+смыв', 'ручк+смыв', 'рычаг+слив', 'flush handle', 'flush button', 'flush lever'], s: { 'running-toilet-repair': 20 }, x: ['innards', 'clog', 'leak', 'valve', 'knob', 'bathroom'], part: true },
  // no job of its own: the page asks which one
  { k: 'toiletseat', of: [['seat', 'toilet'], ['seat', 'cistern']], t: ['стульчак'], s: { 'small-repairs-hourly': 5.5, 'bidet-seat-installation': 5, 'toilet-installation-replacement': 3 }, x: ['toilet', 'seat', 'cistern'] },
  { k: 'seat', t: ['seat', 'lid', 'сиден', 'крышк', 'asiento', 'tapa del inodoro', 'tapa de inodoro', 'tapa para inodoro', 'tapa del excusad', 'tapa del bano', 'tapa de bano'], s: {} },
  { k: 'heatpart', t: ['anode', 'thermocouple', 'element', 'thermostat', 'pilot', 'igniter', 'burner', 'анод', 'тэн', 'тен ', 'термопар', 'термостат', 'горелк', 'запальник', 'фитил', 'anodo', 'termopar', 'resistencia', 'elemento', 'termostato', 'piloto'], s: {} },
  { k: 'heatfix', of: [['heatpart', 'heater'], ['valve', 'boiler']], t: ['pilot light'], s: { 'water-heater-repair': 24 }, x: ['heatpart', 'thermostat', 'tankless', 'valve'], part: true },
  { k: 'boiler', t: ['heater', 'boiler', 'boiler', 'бойлер', 'водонагревател', 'нагревател', 'хитер', 'хиттер', 'calentador'], s: {} }, // a valve on the heater itself; "the hot water valve" is one on a pipe
  { k: 'vessel', t: ['tank', 'бак ', 'бака ', 'баком ', 'баке ', 'tanque'], s: {} },
  { k: 'valve', t: ['valve', 'клапан', 'кран', 'вентил', 'valvula', 'llave '], s: {} },
  { k: 'hinge', t: ['hinge', 'петл', 'петел', 'bisagra'], s: { 'door-repair-and-adjustment': 6, 'cabinet-door-and-drawer-fixes': 6 } },
  { k: 'knob', t: ['knob', 'doorknob', 'handle', 'ручк', 'ручек', 'manija', 'perilla', 'picaporte', 'pomo'], s: { 'door-lock-and-hardware-replacement': 2 } },
  { k: 'showerdoor', t: ['shower door', 'shower glass', 'двер+душев', 'двер+душа', 'дверь душ', 'puerta+ducha', 'puerta+regadera', 'cancel de bano'], s: { 'small-repairs-hourly': 7, 'bathtub-or-shower-installation': 6, 'door-repair-and-adjustment': 5 }, x: ['door', 'shower'], part: true }, // no job of its own: the page asks
  { k: 'bulb', t: ['лампочек', 'light bulbs', 'bulb', 'лампочк', 'bombill', 'foco'], s: { 'small-repairs-hourly': 7 } },
  { k: 'lightswitch', t: ['light switch', 'выключатель свет', 'выключателя свет', 'interruptor de luz', 'interruptor de la luz', 'apagador de luz', 'apagador de la luz'], s: { 'light-switch-or-dimmer-replacement': 8 } },
  // a fan in the wall or ceiling of a bathroom or over a stove is no ceiling fan: the catalog has no job for it, so the page asks
  { k: 'bathfan', of: [['fan', 'bathroom'], ['fan', 'roof', '!techo'], ['fan', 'wall']], t: ['exhaust fan', 'bathroom fan', 'bath fan', 'vent fan', 'extractor fan', 'range hood', 'вытяжк', 'вытяжн', 'extractor', 'campana de cocina'], s: { 'small-repairs-hourly': 10, 'electrical-diagnostic-visit': 10 }, x: ['fan', 'cooker'] },
  { k: 'duct', t: ['duct', 'ducto', 'conducto', 'воздуховод', 'ventilacion', 'vent ', 'vents '], s: {} }, // known words: "ducto" is no typo of "ducha"
  // ——— a trade word alone ("plumber", "сантехник", "electricista"): that trade's diagnostic visit leads, so the search shows its pros
  { k: 'plumber', t: ['plumber', 'plumbing', 'сантехник', 'пламбер', 'plomer', 'fontaner'], s: { 'plumbing-diagnostic-visit': 4 } },
  { k: 'electrician', t: ['electrician', 'electrical', 'electric ', 'electricity', 'электрик', 'електрик', 'электричеств', 'электропроб', 'electricist', 'electricidad', 'electrico ', 'electrica '], s: { 'electrical-diagnostic-visit': 4, 'electrical-safety-inspection': 0 } },
  { k: 'handyman', t: ['pendientes', 'arreglitos', 'composturas', 'chambitas', 'detallitos', 'chapuza', 'lista de cosas', 'мелочевк', 'мелкие недодел', 'misc repairs', 'odds and ends', 'bits and bobs', 'small things', 'few things', 'things to fix', 'things to do', 'things around the house', 'мелких дел', 'мелкие дела', 'список дел', 'разные мелочи', 'cosas que arreglar', 'varias cosas', 'cosas de la casa', 'handyman', 'handy man', 'odd jobs', 'small jobs', 'small repair', 'small fixes', 'little fixes', 'little repairs', 'little things', 'honey do', 'to do list', 'punch list', 'мастер на час', 'муж на час', 'мастер на все руки', 'мужск+рук', 'мелк+ремонт', 'мелкие работы', 'мелкие поломк', 'по мелочи', 'мелоче', 'мелочи ', 'хендимен', 'manitas', 'milusos', 'todologo', 'arreglos ', 'trabajitos', 'cositas', 'reparaciones pequenas', 'pequenas reparaciones', 'detalles de la casa'], s: { 'small-repairs-hourly': 9 } },
  { k: 'wood', t: ['carpenter', 'carpentry', 'плотник', 'столяр', 'carpinter'], s: { 'small-repairs-hourly': 4, 'baseboard-and-trim-repair': 3, 'cabinet-door-and-drawer-fixes': 3, 'door-repair-and-adjustment': 3 } },
  // ——— troubles
  { k: 'wetpatch', t: ['wet patch', 'damp patch', 'damp patches', 'wet patches'], s: {}, x: ['patch'] },
  { k: 'waterunder', t: ['agua bajo', 'agua debajo', 'water under', 'вода под'], s: {} },
  { k: 'leak', of: [['water', 'floor'], ['waterunder', '!drinking', '!filter', '!osmosis']], t: ['слаб лик', 'se mojo', 'se mojaron', 'water is coming', 'протечек', 'утечек', 'agua en el gabinete', 'agua en el mueble', 'water in the cabinet', 'water in cabinet', 'water inside the cabinet', 'вода в шкаф', 'вода в тумб', 'wet patch', 'damp patch', 'damp spot', 'trickl', 'ooz', 'moisture', 'намока', 'отсырел', 'сочит', 'просачива', 'натекл', 'натека', 'потекл', 'протекл', 'rezuma', 'se filtra', 'filtraciones', 'filtracion+techo', 'filtracion+pared', 'soak', 'soggy', 'wet ', 'утечк', 'утека', 'льет', 'льется', 'потек', 'мокр', 'empapad', 'leak', 'drip', 'seep', 'water on the floor', 'water on floor', 'puddle', 'wet floor', 'wet spot', 'wet wall', 'wet ceiling', 'damp ', 'water damage', 'water stain', 'водяное пятн', 'мокрое пятн', 'течет', 'текут ', 'течь', 'теч', 'протек', 'протечк', 'капа', 'капл', 'подтека', 'вода на пол', 'лужа', 'лужи', 'мокро', 'сырост', 'fuga', 'gote', 'escap', 'agua en el piso', 'agua en el suelo', 'charco', 'mojad', 'se moja', 'humedad', 'tira agua', 'sale agua', 'tirando agua', 'chorrea'], s: { 'leak-detection': 2, 'pipe-leak-repair': 2 } },
  { k: 'plug2', t: ['пробк+труб', 'пробк+канализ', 'пробк+раковин', 'пробк+слив', 'жирн+пробк'], s: { 'sink-tub-or-shower-drain-clearing': 5 }, x: ['breaker', 'onebreaker', 'trips'] },
  { k: 'clog', x: ['backup'], t: ['вода поднима', 'вода поднял', 'agua sube', 'el agua se sube', 'no se vacia', 'no se vacian', 'ankle deep', 'ankle', 'up to my ankles', 'standing in water', 'stand in water', 'at my feet', 'takes ages to drain', 'isn t going down', 'not going down', 'rising', 'щиколотк', 'долго уход', 'уходит долго', 'еле уход', 'уходит+час', 'уходит+минут', 'уходит+полчас', 'плохо идет в слив', 'tobillo', 'tarda en irse', 'tarda en bajar', 'no corre el agua', 'se junta el agua', 'agua parada', 'azolv', 'taponad', 'obstru', 'bubbl', 'to drain ', 'to empty ', 'won t empty', 'standing water', 'water standing', 'pooling ', 'water pools', 'water pool ', 'pools of', 'pool of water', 'agua estancada', 'se estanca', 'se encharca', 'сливается', 'hair ', 'hairs ', 'волос', 'pelo ', 'pelos ', 'cabello', 'clog', 'unclog', 'sewer+backup', 'sewage+backup', 'drain+backup', 'sink+backup', 'toilet+backup', 'water backup', 'block', 'plugged up', 'stopped up', 'stopped draining', 'засор', 'забил', 'забит', 'забива', 'не уход', 'не слива', 'не проход', 'стоит вода', 'вода стоит', 'tapad', 'tapo ', 'tapand', 'se tapa', 'atascad', 'atasc', 'atora', 'no traga', 'no drena', 'no baja el agua', 'no se va el agua', 'no se va ',
    // backed up, slow or overflowing is a clog too ("my kitchen sink is backed up", "slow bathroom sink", "toilet overflowing")
    'backed up', 'backing up', 'backs up', 'overflow', 'slow ', 'slowly', 'sluggish', 'won t drain', 'wont drain', 'not draining', 'doesn t drain', 'won t go down', 'wont go down', 'doesn t go down', 'медленно', 'плохо уход', 'плохо слива', 'переполн', 'выливается', 'lento', 'despacio', 'desbord', 'rebals', 'se regresa',
    // a gurgling sink or drain is a drain problem (a partial clog or the vent), not a new sink
    'gurgl', 'булька', 'бульк', 'gorgote', 'gorgoteo',
    // and the words for clearing it
    'unclog', 'clear ', 'clearing', 'cleared', 'snake', 'snaked', 'snaking', 'auger', 'rooter', 'plunge', 'plunger', 'unblock', 'declog', 'прочист', 'пробить ', 'пробит', 'пробивк', 'destap', 'desatasc', 'desazolv', 'desatorar'],
    s: { 'sink-tub-or-shower-drain-clearing': 5 } },
  // several drains at once, or water coming up in the tub when the toilet flushes: the main sewer line
  { k: 'whenflush', t: ['when i do laundry', 'doing laundry', 'do laundry', 'run the washer', 'running the washer', 'washer drains', 'washer runs', 'при стирке', 'когда стира', 'стиралк+слива', 'cuando lavo', 'lavo ropa', 'al lavar ropa', 'cuando descarga', 'cuando desagua', 'when i flush', 'when we flush', 'when flushing', 'when the toilet flushes', 'after flush', 'after flushing', 'when i run', 'when we run', 'when the washer', 'когда смыва', 'при смыве', 'после смыв', 'cuando jalo', 'cuando le jalo', 'al jalar', 'cuando uso'], s: {}, x: ['flushing'] },
  { k: 'comesup', t: ['comes up', 'comes back up', 'coming up', 'come up', 'came up'], s: {} },
  { k: 'mainsewer', of: [['comesup', '!floor', '!slab', '!foundation'], ['whenflush', 'tub'], ['whenflush', 'shower'], ['whenflush', 'sink'], ['whenflush', 'drain'], ['whenflush', 'washer', 'clog'], ['whenflush', 'basement'], ['upward', 'tub', 'sewer'], ['upward', 'tub', 'drain'], ['upward', 'shower', 'sewer'], ['upward', 'shower', 'drain'], ['upward', 'shower', 'stain'], ['upward', 'tub', 'stain'], ['upward', 'washer', 'tub'], ['upward', 'washer', 'shower'], ['upward', 'toilet', 'tub'], ['upward', 'toilet', 'shower']], t: ['both toilets', 'two toilets', 'both bathrooms', 'nothing drains', 'nothing is draining', 'everything is backed up', 'everything backs up', 'everything backed up', 'обе ванн', 'оба туалет', 'оба унитаз', 'везде засор', 'все засор', 'все забил', 'los dos banos', 'ambos banos', 'todo se tapa', 'todo tapado', 'nada drena', 'sewage back', 'sewage coming', 'sewage in', 'поднимается из слив', 'лезет из слив', 'sale del desague', 'sube por el desague', 'all drains', 'all the drains', 'every drain', 'several drains', 'multiple drains', 'all the toilets', 'all toilets',
    'все слив', 'несколько слив', 'во всех раковин', 'канализация поднимается', 'канализация лезет', 'прет канализац', 'todos los desagues', 'varios desagues', 'todos los drenajes', 'sale agua negra', 'salen aguas negras', 'regresa el agua'], s: { 'main-sewer-line-clearing': 16, 'sewer-camera-inspection': 3 }, x: ['leak', 'burst'] },
  { k: 'upward', t: ['comes up', 'coming up', 'come up', 'came up', 'backs up into', 'backing up into', 'comes out of', 'coming out of', 'fills up with', 'fills with', 'filling with', 'filled with', 'поднима', 'лезет', 'вылеза', 'возвращает', 'идет обратно', 'идет назад', 'выходит', 'набирается', 'regresa', 'se devuelve', 'sube ', 'sale por', 'se llena', 'se llenan'], s: {} },
  { k: 'dropped', t: ['dropped', 'fell in', 'fell down', 'toy ', 'toys ', 'уронил', 'упал', 'игрушк', 'смыл', 'se cayo', 'se fue', 'juguete'], s: {} },
  { k: 'scale', t: ['scale buildup', 'scale build up', 'buildup', 'build up', 'scaling', 'scale ', 'scaled up', 'налет в', 'накипел', 'descal', 'limescale', 'calcium', 'mineral', 'sediment', 'накип', 'осадок', 'осадка', 'известк', 'отложени', 'sarro', 'calcio', 'sedimento', 'descalcific'], s: { 'tankless-flush-and-descaling': 7 } },
  { k: 'flushing', t: ['flush', 'смыв ', 'смывает', 'смывать', 'jalar la cadena', 'le jalo'], s: { 'running-toilet-repair': 3, 'tankless-flush-and-descaling': 3 } },
  { k: 'descale', of: [['scale'], ['flushing', 'heater'], ['flushing', 'tankless']], t: ['промыть ', 'промывк', 'промои', 'обслужив', 'maintenance', 'mantenimiento', 'servicio anual'], s: {}, x: ['scale', 'drinking', 'flushing'] },
  // low water pressure: first find out why (one tap or the whole house), then maybe the pressure regulator
  { k: 'pressure', t: ['barely comes out', 'barely any water', 'barely trickles', 'weak water', 'weak flow', 'low flow', 'water flow', 'weak shower', 'слабо теч', 'еле теч', 'еле идет', 'слабо идет', 'вода еле', 'плохо идет вода', 'тонкои струи', 'струик', 'poquita agua', 'sale poquita', 'chorrito', 'casi no sale agua', 'sin fuerza', 'no tiene fuerza', 'sale sin presion', 'water pressure', 'pressure is low', 'low pressure', 'weak pressure', 'no pressure', 'напор', 'давление вод', 'давлени+вод', 'presion de agua', 'presion del agua', 'poca presion', 'baja presion', 'presion baja', 'sin presion', 'sale poca agua'],
    s: { 'plumbing-diagnostic-visit': 10, 'pressure-regulator-prv-replacement': 6 } },
  { k: 'nowater', t: ['no water', 'no running water', 'without water', 'water is off', 'нет воды', 'нету воды', 'пропала вода', 'вода пропала', 'без воды', 'не идет вода', 'вода не идет', 'не течет вода', 'no hay agua', 'no sale agua', 'no tengo agua', 'no tenemos agua', 'sin agua', 'no llega agua', 'no llega el agua'], s: { 'plumbing-diagnostic-visit': 9 } },
  { k: 'toohigh', t: ['too strong', 'too much water pressure', 'psi ', 'too powerful', 'presion+fuerte', 'presion+alta', 'presion+demasiad', 'agua+muy fuerte', 'напор+сильн', 'давлени+высок', 'давлени+сильн', 'давлени+больш', 'сильныи напор', 'too much pressure', 'too high', 'pressure is high', 'high water pressure', 'pressure is too', 'слишком сильн', 'слишком высок', 'высокое давление', 'большое давление', 'demasiada presion', 'mucha presion', 'presion alta', 'presion muy alta', 'presion demasiado'], s: { 'pressure-regulator-prv-replacement': 6 } },
  { k: 'flicker', t: ['dim ', 'brown out', 'brownout', 'тускне', 'тускл', 'baja la luz', 'bajan las luces', 'se baja la luz', 'bajones de luz', 'flicker', 'blink', 'dims ', 'dimming', 'strobe', 'мига', 'мерца', 'моргает', 'моргать', 'parpad', 'parpade'], s: { 'electrical-diagnostic-visit': 5 } },
  { k: 'dead', t: ['тухнет', 'гаснет', 'задувает', 'гаснут', 'no longer works', 'out of order', 'not turning on', 'does nothing', 'nothing happens', 'not responding', 'broke down', 'went out', 'goes out', 'not lighting', 'won t light', 'doesn t light', 'стал чуд', 'вышел из строя', 'вышла из строя', 'не реагир', 'не светит', 'не зажига', 'не загора', 'не запуска', 'не включил', 'ya no prende', 'ya no sirve', 'ya no funciona', 'no responde', 'no da luz', 'no alumbra', 'no trabaja', 'no arranca', 'se apago', 'not turn on', 'wont turn on', 'won t turn on', 'doesn t turn on', 'not work', 'doesn t work', 'doesnt work', 'not working', 'stopped working', 'quit working', 'won t work', 'wont work', 'dead', 'is out ', 'are out ', 'не включа', 'не работа', 'перестал работать', 'перестала работать', 'не горит', 'потух', 'погас', 'no enciende', 'no prende', 'no funciona', 'no sirve', 'dejo de funcionar', 'no jala'], s: {} },
  { k: 'burnt', t: ['burned out', 'burnt out', 'burn out', 'сгорел', 'перегорел', 'se quemo', 'se fundio', 'fundid'], s: {} },
  { k: 'problem', t: ['act up', 'acts up', 'weird', 'strange', 'haywire', 'что то не так', 'не так с', 'странно', 'чудит', 'шалит', 'anda mal', 'algo mal', 'algo raro', 'raro ', 'extran', 'da problemas', 'no anda bien', 'no esta bien', 'problem', 'issue', 'trouble', 'wrong with', 'whats wrong', 'what s wrong', 'acting up', 'проблем', 'неполадк', 'барахл', 'глючит', 'что то с', 'что с', 'falla ', 'fallas ', 'fallando', 'problema', 'que tiene'], s: {} },
  { k: 'rot', t: ['rot ', 'rots ', 'rotted', 'rotten', 'rotting', 'termite', 'гнил', 'сгнил', 'прогни', 'гниет', 'термит', 'podrid', 'pudri', 'termita', 'polilla'], s: { 'structural-framing-repair': 3, 'siding-repair': 1, 'deck-board-replacement-small-area': 1, 'fence-and-gate-repair': 1, 'baseboard-and-trim-repair': 1 } },
  { k: 'worn', t: ['peel', 'flaking', 'отслаива', 'шелуш', 'se pela', 'descascar', 'descarapel', 'дряхл', 'carcomid', 'falling apart', 'разваливается', 'se cae a pedazos', 'bad ', 'faulty', 'corroded', 'corrosion', 'rusted', 'rusty', 'ржав', 'заржав', 'oxidad', 'corroid', 'malo ', 'mala ', 'worn', 'crooked', 'sagging', 'износ', 'провис', 'перекос', 'криво', 'chueca', 'chueco', 'gastad', 'desgastad', 'descuadrad'], s: {} },
  { k: 'stuck', t: ['wont latch', 'won t latch', 'doesn t latch', 'wont close', 'won t close', 'doesn t close', 'to close', 'wont shut', 'won t shut', 'doesn t shut', 'wont open', 'won t open', 'stuck', 'jammed', 'jam ', 'jams ', 'sticks ', 'sticking', 'не закрывается', 'плохо закрывается', 'не открывается', 'застря', 'заклинил', 'застрева', 'no cierra', 'no abre', 'se atora', 'se traba', 'se trabo', 'trabad', 'atorad'], s: {}, x: ['lock'] },
  { k: 'noflush', t: ['wont flush', 'won t flush', 'doesn t flush', 'not flushing', 'not flush', 'weak flush', 'не смывает', 'плохо смывает', 'no descarga'], s: { 'running-toilet-repair': 7, 'clogged-toilet': 7 }, x: ['flushing'] },
  { k: 'noise', t: ['vibrat', 'whistl', 'squeal', 'screech', 'clank', 'clunk', 'hissing', 'гул ', 'свист', 'вибрир', 'скрежет', 'воет ', 'дребезж', 'тарахт', 'грохо', 'silba', 'vibra', 'hace ruido', 'knocking', 'knocks ', 'bang', 'rattl', 'noise', 'noisy', 'loud', 'humming', 'grinding', 'popping', 'стуч', 'гудят', 'гудит', 'шумят', 'шумит', 'шум', 'гремит', 'golpe', 'ruido', 'zumba'], s: {} },
  { k: 'running', t: ['stop filling', 'stop running', 'stops filling', 'stops running', 'won t stop', 'wont stop', 'doesn t stop', 'never stops', 'constantly', 'шипит', 'все время теч', 'все время набира', 'набирается постоянно', 'no deja de', 'no para de', 'se sigue llenando', 'sigue llenando', 'todo el tiempo', 'sin parar', 'бежит', 'keeps refilling', 'refilling', 'постоянно набира', 'running', 'runs ', 'keeps filling', 'не набира', 'постоянно теч', 'постоянно журч', 'журчит', 'постоянно бежит', 'не перестает', 'не останавл', 'no para', 'sigue corriendo', 'queda corriendo', 'se queda tirando', 'no deja de correr', 'corre todo el tiempo', 'queda abierta'], s: { 'running-toilet-repair': 0 } },
  { k: 'wobble', t: ['moves ', 'moves when', 'jiggl', 'unstable', 'unsteady', 'not stable', 'tilts ', 'twists ', 'двигается', 'ходуном', 'шевелится', 'неустоичив', 'no esta firme', 'no esta fijo', 'inestable', 'wobbl', 'rocks ', 'rocking', 'loose', 'шатает', 'шатат', 'качается', 'болтает', 'floj', 'baila', 'se mueve', 'tambale', 'suelto', 'suelta', 'despeg'], s: {} },
  { k: 'atbase', t: ['bottom of', 'from bottom', 'bottom ', 'base ', 'around the toilet', 'around toilet', 'вокруг унитаз', 'вокруг туалет', 'alrededor del inodoro', 'alrededor de la taza', 'alrededor del excusado', 'at the base', 'at the bottom', 'from the base', 'from base', 'from the bottom', 'around the base', 'around base', 'base of', 'around the bottom', 'from under', 'из под', 'снизу', 'у основания', 'по низу', 'por abajo', 'por la base', 'de la base', 'en la base', 'la base', 'por debajo'], s: {} },
  { k: 'hotgone', t: ['no hay agua caliente', 'sin agua caliente', 'no sale agua caliente', 'no tengo agua caliente', 'no tenemos agua caliente', 'no llega agua caliente'], s: {}, x: ['nowater'] },
  { k: 'runsout', t: ['cold after', 'runs out', 'run out of', 'ran out of', 'lasts only', 'only lasts', 'doesn t last', 'last long', 'минут+холодн', 'через+холодн', 'кончается', 'хватает на', 'ненадолго', 'se acaba', 'dura poco', 'no dura', 'minutos+fria', 'despues+fria'], s: {} },
  { k: 'nohot', t: ['goes cold', 'go cold', 'turns cold', 'turn cold', 'runs cold', 'running cold', 'went cold', 'going cold', 'turning cold', 'ice cold', 'freezing cold', 'barely warm', 'barely hot', 'never hot', 'won t heat', 'wont heat', 'doesn t heat', 'not heating', 'stopped heating', 'runs out', 'run out of hot', 'ran out of hot', 'ледян', 'идет холодн', 'течет холодн', 'холодная через', 'не нагрева', 'не горяч', 'перестал греть', 'кончается горяч', 'кончается+горяч', 'быстро кончается', 'закончилась горяч', 'no se pone caliente', 'no se calienta', 'se acaba el agua caliente', 'se acaba+caliente', 'helada', 'bien fria', 'ya no calienta', 'won t get hot', 'wont get hot', 'doesn t get hot', 'not get hot', 'isn t hot', 'gets cold', 'never gets hot', 'остыва', 'se enfria', 'sale helada', 'no hot', 'not enough hot', 'out of hot', 'not hot', 'not getting hot', 'only cold', 'cold shower', 'lukewarm', 'нет горяч', 'мало горяч', 'не хватает горяч', 'пропала горяч', 'нету горяч', 'запальник', 'poca agua caliente', 'не грее', 'холодная вод', 'только холодн', 'холодныи душ', 'еле тепл', 'чуть тепл', 'no calienta', 'sin agua caliente', 'no hay agua caliente', 'no sale agua caliente', 'no tengo agua caliente', 'agua fria', 'agua tibia', 'sale tibia', 'sale fria'], s: { 'water-heater-repair': 10 } },
  { k: 'longwait', t: ['ждем+горяч', 'жду+горяч', 'ждать+горяч', 'ожида+горяч', 'пока+горяч', 'дождать', 'минут+горяч', 'minutes to get hot', 'minutes for hot', 'minute for hot', 'minutes before', 'minutes until', 'long time to get hot', 'long time for hot', 'ages to get hot', 'ages for hot', 'until it gets hot', 'run the water for', 'have to run the water', 'esperando+caliente', 'esperamos+caliente', 'minutos+caliente', 'hasta que sale', 'hasta que salga', 'горяч+сразу', 'caliente+instante', 'caliente+inmediat', 'hot+instantly', 'hot+right away', 'hot+faster', 'takes forever', 'take forever', 'takes long', 'takes a long', 'takes a while', 'takes too long', 'wait for hot', 'waiting for hot', 'wait', 'instant hot', 'долго ид', 'долго жд', 'долго нагр', 'ждать горяч', 'жду горяч', 'долго бежит', 'долго теч', 'ждем горяч', 'сразу горяч', 'tarda', 'tardar', 'demora', 'espero mucho', 'esperar', 'llega rapido'], s: {} },
  { k: 'hot', t: ['hot water', 'hot ', 'горяч', 'agua caliente', 'caliente'], s: {} },
  { k: 'overheat', t: ['warm to', 'is warm', 'gets warm', 'getting warm', 'feels warm', 'feels hot', 'is hot', 'gets hot', 'getting hot', 'hot to', 'heats up', 'heating up', 'overheat', 'buzz', 'buzzing', 'sizzl', 'crackl', 'греется', 'греются', 'перегрева', 'горячая розетк', 'горячии выключател', 'теплая розетк', 'розетк+горяч', 'выключател+горяч', 'розетк+нагрева', 'щит+нагрева', 'жужж', 'трещит', 'потрескив', 'se calienta', 'se calientan', 'esta caliente', 'se pone caliente', 'chisporrot', 'truena ', 'tronando', 'zumba', 'zumbido'], s: {} }, // at an outlet, a switch or the panel it is a danger
  { k: 'shock', t: ['shock', 'shocked', 'shocks', 'zapped', 'zaps', 'electrocut', 'бьет током', 'бьется током', 'ударило током', 'бьет ток', 'дергает током', 'ударяет током', 'щиплет', 'da toques', 'dio toques', 'dan toques', 'me da corriente', 'me dio corriente', 'da corriente', 'calambre', 'descarga electrica'], s: { 'sparking-outlet-or-burning-smell': 10, 'electrical-diagnostic-visit': 5 } },
  { k: 'spark', t: ['burnt smell', 'smells burnt', 'smell burnt', 'smells like burnt', 'горелым ', 'горелои ', 'горелыи ', 'горелого ', 'подгорел', 'обгорел', 'обуглил', 'scorch', 'charred', 'flash ', 'flashed ', 'arcing', 'короткое замыкан', 'коротит', 'замкнуло', 'коротнуло', 'вспышк', 'вспыхнул', 'cortocircuito', 'corto circuito', 'chispazo', 'flamazo', 'fogonazo', 'hizo corto', 'расплав', 'плавится', 'melting', 'spark', 'burn', 'burning', 'smoke', 'smoking', 'melted', 'искрит', 'искр', 'гарь', 'гарью', 'дым', 'дымит', 'пален', 'розетк+почернел', 'розетк+горит', 'щит+горит', 'провод+горит', 'оплавил', 'chispa', 'quemad', 'humo', 'derrit'], s: { 'sparking-outlet-or-burning-smell': 6 } },
  { k: 'sos', t: ['emergency', 'emergencies', 'emergencia', 'emergencias'], s: {} }, // how soon, not what (it stands in the name of one job)
  { k: 'smells', t: ['stench', 'musty', 'затхл', 'hediond', 'huele feo', 'huele mal', 'smell', 'smells', 'smelly', 'stink', 'odor', 'пахнет', 'воняет', 'вонь', 'запах', 'huele', 'huelo', 'huelen', 'olor', 'apesta', 'peste '], s: {} },
  { k: 'rusty', t: ['rusty water', 'brown water', 'yellow water', 'ржавая вод', 'ржавая из', 'agua oxidada', 'agua cafe', 'agua amarilla'], s: { 'plumbing-diagnostic-visit': 7, 'water-heater-repair': 5 } },
  { k: 'burst', t: ['busted pipe', 'busted water pipe', 'pipe busted', 'трубу пробило', 'пробило трубу', 'трубу прорв', 'froze', 'frozen', 'explod', 'замерз', 'затапл', 'заливает', 'congel', 'explot', 'filling with water', 'water everywhere', 'gush', 'spraying', 'shooting', 'вода везде', 'вода повсюду', 'agua por todas partes', 'burst', 'flood', 'прорв', 'лопнул', 'потоп', 'залив', 'затоп', 'хлещет', 'фонтан', 'revent', 'inund', 'a chorros', 'chorro de agua', 'mucha agua'], s: { 'burst-pipe-emergency': 7 }, x: ['pour'] },
  { k: 'collapse', t: ['collaps', 'caved in', 'cave in', 'crushed', 'обвалил', 'обрушил', 'провалил', 'colapsad', 'colapso', 'se hundio', 'hundid', 'aplastad'], s: {} },
  { k: 'crack', t: ['треснув', 'crack', 'трещин', 'треснул', 'griet', 'agriet', 'cuartead'], s: { 'drywall-patch-and-repair': 2, 'foundation-repair': 0, 'concrete-patio-or-driveway': 0, 'tile-replacement-a-few-tiles': 0 } },
  { k: 'mold', t: ['mold', 'mould', 'mildew', 'плесен', 'грибок', 'moho', 'hongo'], s: {} },
  { k: 'rain', t: ['rain', 'rains ', 'raining', 'дождь', 'дождя', 'дожд', 'ветром', 'lluvia', 'llueve', 'lluev'], s: { 'roof-repair': 9 } },
  { k: 'power', t: ['lights went out', 'lights are out', 'power went out', 'power is out', 'blackout', 'black out', 'свет пропал', 'света нет', 'полдома', 'нет тока', 'se fue la corriente', 'no hay corriente', 'sin corriente', 'no llega corriente', 'no llega la luz', 'power ', 'no power', 'no electricity', 'lost power', 'нет свет', 'без свет', 'пропал свет', 'пропало электрич', 'нет электрич', 'без электр', 'отключилось электр', 'вырубило', 'no hay luz', 'sin luz', 'se fue la luz', 'se va la luz', 'se vaya la luz', 'no tengo luz', 'no hay electric', 'sin electric', 'apagon', 'outage', 'half the house', 'half of the house', 'half my house', 'part of the house', 'половин+дом', 'половин+квартир', 'media casa', 'mitad de la casa'], s: { 'troubleshooting-tripping-breaker-partial-outage': 7 } },
  { k: 'beeping', t: ['chirp', 'beep', 'пищит', 'пищат', 'пикает', 'pita ', 'pitar', 'pitido', 'pitando', 'chilla', 'suena'], s: { 'battery-smoke-detector-replacement': 4, 'hardwired-smoke-and-co-detectors': 2 } },
  { k: 'noreset', t: ['won t reset', 'wont reset', 'doesn t reset', 'not reset', 'won t stay on', 'wont stay on', 'won t turn back on', 'не включается обратно', 'не взводится', 'no sube', 'no se queda arriba', 'no resetea', 'no se resetea'], s: {} },
  // «Батарея холодная», "radiator not heating": the heating of the house, no battery and no water heater (nobody here does it: lib/who-asked.ts)
  { k: 'radiator', t: ['radiator', 'радиатор', 'radiador', 'батаре+холодн', 'батаре+греет', 'батаре+греют', 'батаре+греть', 'батаре+теплая ', 'батаре+теплые ', 'батаре+отоплен', 'батаре+чугун', 'батаре+воздух', 'батаре+течет', 'батаре+текут ', 'батаре+капает', 'батаре+подтека', 'батаре+шум', 'батаре+стуч', 'батаре+гуд', 'батаре+бульк', 'батаре+журч', 'батаре+вентил', 'батаре+кран'], s: {}, x: ['cell', 'nohot', 'cold', 'hot'] },
  { k: 'cell', t: ['battery', 'batteries', 'батарейк', 'батарея ', 'батарею ', 'pila ', 'pilas ', 'bateria'], s: { 'battery-smoke-detector-replacement': 2 } },
  // ——— what is to be done (see DOES)
  { k: 'new', t: [], s: {} }, // filled from REPLACE below: "new", "change", "поставить", "cambiar"
  { k: 'swap', t: ['replac', 'chang', 'swap', 'замен', 'помен', 'смен', 'cambi', 'reemplaz', 'sustitu'], s: {} }, // there is one already
  { k: 'fix', t: [], s: {} }, // filled from REPAIR below
  { k: 'redo', t: ['redone', 'do over', 'redoing', 'заново', 'redo ', 're do', 'from scratch', 'переделать', 'переделк', 'rehacer', 'desde cero', 'с нуля', 'под ноль'], s: {} },
  { k: 'make', t: ['сделать ', 'сделаем ', 'сделали ', 'hacer ', 'hagan ', 'haga '], s: {} },
  { k: 'look', t: ['get it checked', 'see what s wrong', 'see whats wrong', 'take a peek', 'look into', 'second opinion', 'consult', 'консультац', 'разобраться', 'que lo vea', 'que la vea', 'venga a ver', 'venir a ver', 'dar un vistazo', 'darle una mirada', 'оценит', 'оценка', 'echar un vistazo', 'check', 'checked', 'checkup', 'evaluat', 'test ', 'tested ', 'testing', 'осмотр', 'провер', 'обследов', 'тест ', 'тестирован', 'посмотр', 'глянуть', 'взглянуть', 'take a look', 'come look', 'come and look', 'have a look', 'look at', 'a ver ', 'mirar', 'echar un ojo', 'revis', 'chequ', 'checar', 'evalua', 'prueba'], s: {} },
  { k: 'safe', t: ['safety ', 'seguridad ', 'безопасност', 'is safe', 'are safe', 'it s safe', 'if safe', 'безопасна ', 'безопасно ', 'esta segura', 'es segura', 'esta seguro', 'es seguro', 'sea segura'], s: {} },
  { k: 'inspect', t: ['inspect', 'inspection', 'инспекц', 'видеоинспек', 'inspec', 'safety check', 'безопасност'], s: {} },
  { k: 'diagnose', t: ['figure out why', 'figure out what', 'find out why', 'find out what', 'find the cause', 'track down', 'pinpoint', 'почему', 'в чем дело', 'в чем причина', 'наити причин', 'выяснить', 'averiguar', 'saber por que', 'encontrar la causa', 'cual es el problema', 'diagnos', 'диагност', 'видеодиагност', 'diagnostic'], s: { 'plumbing-diagnostic-visit': 2, 'electrical-diagnostic-visit': 2 } },
  // «непонятный шум», "mystery noise", "buscar quien arregle" say nothing about water: looking for something is a leak search only beside water, a leak, a pipe or a damp place (COMBO)
  { k: 'find', t: ['no idea where', 'no clue where', 'where it s coming', 'where the water', 'where is it coming', 'where water', 'unknown leak', 'не пойму откуда', 'не понимаю откуда', 'неизвестно откуда', 'no se sabe de donde', 'por donde sale', 'por donde entra', 'find a leak', 'find leak', 'find the leak', 'find hidden', 'find where', 'detect ', 'detection', 'locate', 'hidden', 'somewhere', 'mystery', 'can t find', 'don t know where', 'not sure where', 'where the leak', 'where is the leak', 'where it', 'найти теч', 'найти протечк', 'найти где', 'поиск', 'искать теч', 'скрыт', 'где теч', 'где протек', 'откуда', 'где то', 'непонятно', 'не знаю где', 'не видно где', 'encontrar', 'buscar', 'detectar', 'detecc', 'localizar', 'escondid', 'ocult', 'de donde', 'no se donde', 'donde esta'], s: {} },
  // water is heard and nobody uses it: a hidden leak
  { k: 'hearwater', t: ['hear water', 'hear running water', 'sound of water', 'hear dripping', 'water noise', 'water sound', 'noise of water', 'ruido de agua', 'sonido de agua', 'слышно+вод', 'слышу+вод', 'шум воды', 'oye+agua', 'oigo+agua', 'escucho+agua', 'escucha+agua'], s: { 'leak-detection': 14 }, x: ['running', 'noise'] },
  { k: 'spins', t: ['spinning', 'spins ', 'moving', 'крутит', 'вертит', 'gira ', 'girando', 'da vueltas', 'moviendo', 'sigue corriendo', 'corriendo'], s: {} },
  { k: 'stain', t: ['stain', 'oil spot', 'grime', 'dirty', 'algae', 'moss', 'пятн', 'грязн', 'мох ', 'mancha', 'sucio', 'sucia', 'musgo'], s: {} },
  { k: 'clean', t: ['clean', 'cleaning', 'wash ', 'washed ', 'washing ', 'scrub', 'чистк', 'чистит', 'почистит', 'очист', 'мыть ', 'мытье', 'помыть ', 'отмыть ', 'вымыть ', 'limpi', 'lavar', 'lavado ', 'laven '], s: {} },
  { k: 'build', t: ['build', 'construct', 'постро', 'строит', 'строительств', 'возвести', 'construir', 'construc', 'construya'], s: {} },
  { k: 'hang', t: ['attach to the wall', 'fasten', 'affix', 'подвес', 'подвеш', 'повеш', 'приверт', 'приверн', 'вешать', 'развес', 'clavar', 'atornillar', 'sujetar', 'poner en la pared', 'forrar', 'закрепи', 'hang ', 'hanging ', 'hung ', 'mount', 'mounted', 'put up', 'повес', 'навес', 'закреп', 'прикрут', 'прибить', 'зашить', 'обшить', 'монтаж', 'colgar', 'cuelg', 'montar', 'montaje', 'fijar'], s: {} },
  { k: 'assemble', of: [['build', 'furniture'], ['build', 'bed'], ['build', 'ikea'], ['build', 'gym'], ['build', 'grill']], t: ['assembl', 'put together', 'set up', 'собрать', 'сборк', 'соберит', 'собират', 'armar', 'armad', 'arme ', 'armen ', 'ensambl'], s: { 'furniture-assembly': 3, 'bed-or-wardrobe-assembly': 2 } },
  { k: 'remove', t: ['want it gone', 'want them gone', 'want it out', 'make it disappear', 'haul', 'rip out', 'rip up', 'ripped out', 'pull out the', 'pull up the', 'scrape', 'peel off', 'uninstall', 'вырвать', 'отодрать', 'отскрести', 'выкинуть', 'sacar ', 'desmontar', 'desinstalar', 'raspar', 'remov', 'take down', 'take out', 'take off', 'tear out', 'tear down', 'knock down', 'knock out', 'strip ', 'get rid', 'demo ', 'demolish', 'снять', 'снятие', 'удал', 'убрать', 'снести', 'демонтаж', 'содрать', 'ободрать', 'quitar', 'quiten ', 'remover', 'retirar', 'despegar', 'arrancar', 'tumbar'], s: {} },
  { k: 'more', t: ['еще розет', 'еще выключат', 'еще светильник', 'еще ламп', 'еще полк', 'еще точк', 'нужны еще', 'нужно еще', 'надо еще', 'хочу еще', 'хотим еще', 'мало розет', 'не хватает розет', 'faltan enchufes', 'faltan contactos', 'pocos enchufes', 'pocos contactos', 'need more', 'want more', 'not enough outlets', 'too few outlets', 'more plugs', 'there is none', 'there are none', 'there isn t one', 'none there', 'don t have one', 'doesn t have one', 'там нет', 'нет ни одн', 'no hay ninguno', 'no hay ninguna', 'no tengo ninguno', 'add', 'adding', 'another', 'additional', 'one more', 'more outlet', 'run a', 'run wire', 'run gas', 'run power', 'where there is none', 'where there isn', 'where there are no', 'extend', 'добав', 'дополнительн', 'еще одн', 'еще один', 'провести', 'вывести', 'проложить', 'протянуть', 'протяжк', 'подвести', 'где нет', 'agreg', 'anadir', 'otro ', 'otra ', 'adicional', 'mas ', 'extra', 'extender', 'donde no hay', 'llevar'], s: {} },
  { k: 'move', t: ['move ', 'relocat', 'перенести', 'перенос', 'передвин', 'mover ', 'reubicar'], s: {} },
  { k: 'hookup', t: ['hooked', 'запитат', 'подцеп', 'connect', 'hook', 'hookup', 'plug in', 'подключ', 'подсоедин', 'conect', 'conex'], s: {} },
  { k: 'remodel', t: ['redesign', 'overhaul', 'капремонт', 'капиталк', 'переплан', 'remodelad', 'remodel', 'renovat', 'gut ', 'makeover', 'ремодел', 'ремонт под ключ', 'под ключ', 'реконструкц', 'полностью передел', 'капитальн+ремонт', 'renovac', 'renovar', 'remodelac'], s: { 'kitchen-remodel': 4, 'bathroom-remodel': 4 } },
  { k: 'update', t: ['updat', 'modernize', 'modernise', 'modern one', 'into a modern', 'outdated', 'dated ', 'facelift', 'face lift', 'refresh', 'обнов', 'освеж', 'модерниз', 'modernizar', 'actualizar'], s: {} }, // a kitchen is then remodeled, a faucet replaced
  { k: 'convert', t: ['convert', 'conversion', 'turn+into', 'garage into', 'переоборуд', 'конверси', 'из гаража', 'convertir', 'convers', 'transformar', 'hacer+cochera', 'hacer+garaje', 'garaje en'], s: {} },
  { k: 'wholehome', t: ['ремонт квартир', 'ремонт дома', 'ремонт в квартир', 'home remodel', 'house remodel', 'home renovation', 'house renovation', 'remodel house', 'remodel home', 'remodel my house', 'renovate house', 'renovate my house', 'remodelar casa', 'remodelar la casa', 'remodelar mi casa', 'remodelacion de casa', 'renovacion de casa', 'renovar la casa'], s: { 'kitchen-remodel': 8, 'bathroom-remodel': 8, 'flooring-installation-per-room': 7, 'drywall-installation-whole-room': 6 } },
  // ——— where it is, and words that only tell two jobs on one thing apart
  { k: 'insurance', t: ['insurance', 'insurer', 'escrow', 'realtor', 'home inspection', 'home inspector', 'before buying', 'before we buy', 'before i buy', 'before closing', 'buying a house', 'buying a home', 'buying the house', 'bought a house', 'bought the house', 'selling the house', 'selling my house', 'up to code', 'страховая', 'страховои', 'страховк', 'перед покупк', 'покупаем дом', 'купили дом', 'купил дом', 'покупк+дом', 'продаем дом', 'перед продаж', 'риелтор', 'инспектор', 'aseguradora', 'el seguro', 'del seguro', 'antes de comprar', 'comprar+casa', 'compramos+casa', 'compre+casa', 'vender+casa', 'inspector'], s: { 'electrical-safety-inspection': 3 }, x: ['house', 'new'] },
  { k: 'when', t: ['before remodel', 'before the remodel', 'before a remodel', 'before remodeling', 'before we remodel', 'before renovation', 'before the renovation', 'during remodel', 'during the remodel', 'after remodel', 'after the remodel', 'перед ремонтом', 'до ремонта', 'во время ремонта', 'после ремонта', 'antes de remodelar', 'antes de la remodelacion', 'despues de la remodelacion', 'durante la remodelacion'], s: {}, x: ['remodel', 'fix'] },
  { k: 'kitchen', t: ['кухонь', 'kitchen', 'кухн', 'cocina'], s: { 'kitchen-remodel': 2 } },
  { k: 'bathroom', t: ['ванных', 'bath ', 'baths ', 'restroom', 'washroom', 'ensuite', 'en suite', 'ванн+комнат', 'ванных комнат', 'cuarto de bano', 'bathroom', 'powder room', 'half bath', 'master bath', 'guest bath', 'hall bath', 'ваннои ', 'ванная ', 'ванную ', 'туалет', 'санузел', 'санузла', 'басрум', 'bano ', 'banos '], s: { 'bathroom-remodel': 2 } },
  { k: 'bano', t: ['bano '], s: {} }, // "se tapó el baño": in Spanish the toilet is a "bathroom"
  { k: 'undercabw', t: ['под навесн', 'под полк', 'beneath cabinet', 'beneath the cabinet', 'beneath cupboard', 'beneath the cupboard', 'beneath my cabinet', 'below cabinet', 'below the cabinet', 'below the cupboard', 'underneath cabinet', 'underneath the cabinet', 'under upper', 'under the upper', 'under shelves', 'under cabinet', 'undercabinet', 'under the cabinet', 'under kitchen cabinet', 'under my cabinet', 'under upper cabinet', 'under cupboard', 'under the cupboard', 'under counter', 'под шкаф', 'под кухонн', 'под верхн', 'рабоч+зон', 'рабоч+поверхн', 'над столешниц', 'bajo gabinete', 'bajo los gabinete', 'bajo el gabinete', 'bajo la alacena', 'bajo alacena', 'bajo las alacena', 'debajo de los gabinete', 'debajo del gabinete', 'debajo de la alacena', 'debajo de las alacena', 'bajo los muebles', 'debajo de los muebles', 'bajo mueble'], s: { 'under-cabinet-lighting': 2 } },
  { k: 'undercab', of: [['light', 'undercabw'], ['light', 'cabinet', 'under'], ['light', 'counter', 'under']], t: ['undercabinet'], s: { 'under-cabinet-lighting': 9 }, x: ['cabinet', 'furniture', 'bed', 'kitchen', 'counter'] },
  { k: 'drill', t: ['drill', 'просверл', 'сверлит', 'taladr', 'perforar'], s: { 'pictures-mirrors-and-art-hanging': 3, 'shelves-installation': 3, 'tv-wall-mounting': 2, 'wall-cabinet-mounting': 2, 'small-repairs-hourly': 3 }, x: ['hole', 'wallhole'] },
  { k: 'wall', t: ['стенами ', 'стенам ', 'wall ', 'walls ', 'стена ', 'стену ', 'стены ', 'стене ', 'стен ', 'стенои ', 'pared ', 'paredes ', 'muro'], s: { 'drywall-patch-and-repair': 1 } },
  { k: 'techo', t: ['techo '], s: {} },
  { k: 'techoin', of: [['techo', 'room'], ['techo', 'kitchen'], ['techo', 'bathroom'], ['techo', 'paint'], ['techo', 'drywall']], t: [], s: {}, x: ['techo', 'roof'] }, // "techo" is a roof and a ceiling
  { k: 'techolight', of: [['techo', 'light', '!leak', '!outside', '!xmas']], t: [], s: { 'light-fixture-replacement': 6 }, x: ['roof'] },
  { k: 'ceiling', of: [['techoin']], t: ['techos de adentro', 'ceiling', 'потолок', 'потолк', 'cielo raso', 'plafon', 'cielorraso'], s: { 'drywall-patch-and-repair': 1 } },
  { k: 'floor', t: ['floor', 'flooring', 'пол ', 'пола ', 'полу ', 'полы ', 'полов ', 'полом ', 'piso', 'suelo'], s: { 'flooring-installation-per-room': 2, 'squeaky-floor-fix': 1, 'tile-replacement-a-few-tiles': 0, 'leak-detection': 0, 'slab-leak-repair': 0 } },
  // towns made of ordinary words
  { k: 'town', t: ['walnut creek', 'half moon bay', 'menlo park', 'менло парк', 'хаф мун беи', 'халф мун беи'], s: {} },
  { k: 'squeak', t: ['squeak', 'creak', 'creeks ', 'creeking', 'creeky', 'скрип', 'cruj', 'rechin', 'chirri', 'truen'], s: { 'squeaky-floor-fix': 5, 'door-repair-and-adjustment': 2 } },
  { k: 'stairs', t: ['stair', 'stairs', 'step ', 'steps ', 'лестниц', 'ступен', 'escalera', 'escalon', 'peldano'], s: { 'handrail-installation': 1, 'squeaky-floor-fix': 1 } },
  { k: 'basement', t: ['basement', 'crawl', 'cellar', 'подвал', 'подпол', 'sotano'], s: { 'sump-pump-installation-repair': 0 } },
  { k: 'garage', t: ['garage', 'гараж', 'garaje', 'cochera'], s: { 'garage-conversion': 2 } },
  { k: 'outside', t: ['on the deck', 'on my deck', 'on our deck', 'on deck', 'under the deck', 'en la terraza', 'en el deck', 'en mi terraza', 'на террас', 'на веранд', 'на деке', 'в беседк', 'gazebo', 'pergola', 'беседк', 'trees ', 'palm tree', 'palm trees', 'lawn', 'caminito', 'andador', 'patiecito', 'path ', 'pathway', 'camino', 'sendero', 'driveway light', 'outside', 'outdoor', 'exterior', 'yard', 'backyard', 'garden', 'patio', 'porch', 'balcony', 'улиц', 'уличн', 'двор', 'дворе', 'сад ', 'саду ', 'сада ', 'участк', 'участок', 'снаружи', 'наружн', 'крыльц', 'балкон', 'патио', 'afuera', 'fuera ', 'exterior', 'jardin', 'intemperie', 'porche', 'yarda'], s: {} },
  { k: 'room', t: ['studio', 'студи', 'estudio', 'bedroom', 'room ', 'living room', 'комнат', 'спальн', 'гостин', 'зал ', 'зале ', 'зала ', 'cuarto', 'recamara', 'habitacion', 'sala ', 'dormitorio'], s: {} },
  { k: 'half', t: ['часть розет', 'часть свет', 'часть дома', 'часть квартир', 'некоторые розет', 'несколько розеток не', 'unos contactos', 'unos enchufes', 'unas luces', 'algunas luces', 'some lights', 'some of the lights', 'some of the outlets', 'a few outlets', 'half ', 'half my', 'some outlets', 'several outlets', 'some of my', 'половин', 'mitad', 'media casa', 'varios enchufes', 'varios contactos', 'algunos contactos', 'algunos enchufes'], s: {} },
  { k: 'oldhouse', t: ['1900s', '1910', '1910s', '1920', '1920s', '1930', '1930s', '1940', '1940s', 'anos 20', 'anos 30', 'anos 40', '20 х ', '30 х '], s: {} },
  { k: 'microwave', t: ['microwave', 'микроволнов', 'microondas'], s: { 'new-dedicated-circuit': 3, 'small-repairs-hourly': 2 } },
  { k: 'grease', t: ['grease', 'greasy', 'жир ', 'жира ', 'жиром ', 'grasa'], s: { 'sink-tub-or-shower-drain-clearing': 3, 'hydro-jetting': 4 } },
  { k: 'house', t: ['whole house', 'entire house', 'house', 'home', 'whole home', 'дом ', 'дома ', 'доме ', 'дому ', 'квартир', 'casa'], s: {} },
  // "Whole house" is a size: it decides only next to "pipes" (new pipes everywhere) or a clog (every drain at once).
  { k: 'whole', t: ['whole house', 'entire house', 'whole home', 'entire home', 'throughout', 'in the house', 'весь дом', 'во всем доме', 'по всему дому', 'всего дома', 'всему дому', 'toda la casa', 'casa completa', 'casa entera', 'todos los '], s: {} },
  { k: 'strong', t: ['high pressure', 'pressure clean', 'pressure wash', 'jet ', 'под давлением', 'высоким давлением', 'высокого давления', 'сильн+струе', 'сильн+напор', 'a presion', 'alta presion', 'con presion', 'chorro fuerte'], s: {} },
  { k: 'tubseam', t: ['шов между ванн', 'щель между ванн', 'стык ванн', 'шов ванн', 'gap between tub', 'gap between the tub', 'seam around the tub', 'seam between the tub', 'junta de la tina', 'entre la tina y'], s: { 'tub-and-shower-re-caulking': 16 }, x: ['grout'] },
  { k: 'seal', t: ['seal', 'sealed', 'sealing', 'reseal', 'gap ', 'gaps ', 'загерметиз', 'герметизир', 'промаз', 'замаз', 'щель', 'щели', 'щелеи', 'швы ', 'шов ', 'швов ', 'sellar', 'resell', 'sellado', 'sello', 'rendija', 'ranura'], s: {}, x: ['patch', 'patched'] },
  { k: 'counter', t: ['countertop', 'counter', 'backsplash', 'столешниц', 'фартук', 'encimera', 'cubierta', 'barra de la cocina'], s: { 'kitchen-remodel': 1 } },
  { k: 'full', t: ['is full', 'no space', 'no room', 'out of space', 'нет мест', 'не хватает мест', 'переполнен', 'esta llen', 'sin espacio', 'no hay espacio', 'no caben'], s: {} },
  { k: 'appliances', t: ['appliance', 'техник', 'electrodomestic', 'aparatos'], s: {} },
  { k: 'under', t: ['under', 'below', 'beneath', 'behind', 'под раковин', 'под моик', 'под ванн', 'за унитаз', 'за туалет', 'внизу', 'debajo', 'abajo', 'bajo el', 'bajo la', 'detras'], s: {} },
  { k: 'front', t: ['front door', 'entry door', 'exterior door', 'back door', 'sliding door', 'patio door', 'glass door', 'входн+двер', 'раздвижн+двер', 'puerta principal', 'puerta de entrada', 'puerta de la entrada', 'puerta corrediza', 'puerta de la calle'], s: {} },
  { k: 'old', t: ['old ', 'стар', 'viej', 'antigu'], s: {} },
  { k: 'water', t: ['water', 'вода', 'agua'], s: {} },
];

// Object + symptom (or action) combinations that point to one exact job.
const COMBO: { need: string[]; s: Record<string, number> }[] = [
  // taps, sinks, toilets
  { need: ['sink', 'kitchen', 'new'], s: { 'kitchen-sink-installation': 6 } },
  { need: ['sink', 'bathroom', 'new'], s: { 'bathroom-vanity-and-sink-installation': 9 } },
  { need: ['disposal', 'resetbtn'], s: { 'garbage-disposal-repair': 10 } },
  { need: ['disposal', 'trips'], s: { 'garbage-disposal-repair': 8 } },
  { need: ['heater', 'resetbtn'], s: { 'water-heater-repair': 12 } },
  { need: ['disposal', 'new'], s: { 'garbage-disposal-installation': 6 } },
  { need: ['disposal', 'fix'], s: { 'garbage-disposal-repair': 5 } },
  { need: ['disposal', 'clog'], s: { 'garbage-disposal-repair': 8 } },
  { need: ['disposal', 'noise'], s: { 'garbage-disposal-repair': 6 } },
  { need: ['disposal', 'stuck'], s: { 'garbage-disposal-repair': 8 } },
  { need: ['disposal', 'dropped'], s: { 'garbage-disposal-repair': 8 } },
  { need: ['disposal', 'dead'], s: { 'garbage-disposal-repair': 6 } },
  { need: ['disposal', 'leak'], s: { 'garbage-disposal-repair': 6, 'garbage-disposal-installation': 2 } },
  { need: ['valve', 'main'], s: { 'shut-off-valve-replacement': 14 } },
  { need: ['valve', 'under'], s: { 'shut-off-valve-replacement': 12, 'under-sink-leak-repair': 3 } },
  { need: ['leak', 'vanity'], s: { 'under-sink-leak-repair': 16 } },
  { need: ['leak', 'sink'], s: { 'under-sink-leak-repair': 14 } },
  { need: ['leak', 'faucet'], s: { 'faucet-replacement': 11, 'under-sink-leak-repair': 6 } },
  { need: ['water', 'under', 'sink', '!drinking', '!filter'], s: { 'under-sink-leak-repair': 10 } },
  { need: ['leak', 'trap'], s: { 'under-sink-leak-repair': 8 } },
  { need: ['leak', 'supply'], s: { 'under-sink-leak-repair': 8 } },
  { need: ['leak', 'sink', 'pipe'], s: { 'under-sink-leak-repair': 10 } },
  { need: ['toilet', 'new'], s: { 'toilet-installation-replacement': 8 } },
  { need: ['toilet', 'remove'], s: { 'toilet-installation-replacement': 6 } },
  { need: ['leak', 'toilet'], s: { 'running-toilet-repair': 8, 'toilet-reseal-wax-ring': 7 } },
  { need: ['filter', 'sink'], s: { 'reverse-osmosis-system': 9, 'water-filtration-or-softener-installation': 5 } },
  { need: ['drinking', 'sink'], s: { 'reverse-osmosis-system': 9, 'water-filtration-or-softener-installation': 5 } },
  { need: ['leak', 'cistern'], s: { 'running-toilet-repair': 6 } },
  { need: ['toilet', 'atbase'], s: { 'toilet-reseal-wax-ring': 18 } },
  { need: ['wobble', 'toilet'], s: { 'toilet-reseal-wax-ring': 16 } },
  { need: ['running', 'toilet'], s: { 'running-toilet-repair': 14 } },
  { need: ['running', 'cistern'], s: { 'running-toilet-repair': 4 } },
  { need: ['running', 'bano'], s: { 'running-toilet-repair': 12 } },
  { need: ['running', 'water', '!faucet', '!shower', '!hearwater', '!hosebib'], s: { 'running-toilet-repair': 4 } },
  { need: ['dead', 'bano'], s: { 'running-toilet-repair': 7, 'clogged-toilet': 5, 'toilet-installation-replacement': 5 } },
  { need: ['clog', 'toilet'], s: { 'clogged-toilet': 14 } },
  { need: ['clog', 'bano'], s: { 'clogged-toilet': 16 } },
  { need: ['clog', 'noflush'], s: { 'clogged-toilet': 6 } },
  { need: ['dropped', 'toilet'], s: { 'clogged-toilet': 14 } },
  // drains and the sewer
  { need: ['upward', 'drain', 'tub'], s: { 'main-sewer-line-clearing': 10 } },
  { need: ['upward', 'drain', 'shower'], s: { 'main-sewer-line-clearing': 10 } },
  { need: ['clog', 'toilet', 'shower'], s: { 'main-sewer-line-clearing': 20 } },
  { need: ['clog', 'toilet', 'tub'], s: { 'main-sewer-line-clearing': 20 } },
  { need: ['clog', 'toilet', 'sink'], s: { 'main-sewer-line-clearing': 20 } },
  { need: ['clog', 'bathroom', '!toilet', '!bano'], s: { 'sink-tub-or-shower-drain-clearing': 6 } },
  { need: ['clog', 'sink'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['clog', 'shower'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['clog', 'tub'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['clog', 'trap'], s: { 'sink-tub-or-shower-drain-clearing': 9 } },
  { need: ['clog', 'drain'], s: { 'sink-tub-or-shower-drain-clearing': 4, 'main-sewer-line-clearing': 5 } },
  { need: ['stuck', 'drain'], s: { 'sink-tub-or-shower-drain-clearing': 10 } },
  { need: ['dropped', 'drain'], s: { 'sink-tub-or-shower-drain-clearing': 8, 'under-sink-leak-repair': 6 } },
  { need: ['clog', 'sewer'], s: { 'main-sewer-line-clearing': 12, 'hydro-jetting': 4 } },
  { need: ['drain', 'sewer'], s: { 'main-sewer-line-clearing': 4 } },
  { need: ['clog', 'main'], s: { 'main-sewer-line-clearing': 14 } },
  { need: ['clog', 'whole'], s: { 'main-sewer-line-clearing': 14 } },
  { need: ['clog', 'pipe'], s: { 'sink-tub-or-shower-drain-clearing': 3, 'main-sewer-line-clearing': 5 } },
  { need: ['clean', 'sewer'], s: { 'main-sewer-line-clearing': 8, 'hydro-jetting': 4 } },
  { need: ['clean', 'drain'], s: { 'sink-tub-or-shower-drain-clearing': 5, 'main-sewer-line-clearing': 3 } },
  { need: ['camera', 'sewer'], s: { 'sewer-camera-inspection': 16 } },
  { need: ['camera', 'drain'], s: { 'sewer-camera-inspection': 18 } },
  { need: ['camera', 'pipe'], s: { 'sewer-camera-inspection': 18 } },
  { need: ['camera', 'main'], s: { 'sewer-camera-inspection': 18 } },
  { need: ['camera', 'inspect'], s: { 'sewer-camera-inspection': 8 } },
  { need: ['look', 'sewer'], s: { 'sewer-camera-inspection': 9 } },
  { need: ['look', 'drain'], s: { 'sewer-camera-inspection': 9 } },
  { need: ['inspect', 'sewer'], s: { 'sewer-camera-inspection': 12 } },
  { need: ['inspect', 'drain'], s: { 'sewer-camera-inspection': 12 } },
  { need: ['sewer', 'new'], s: { 'sewer-line-repair-replacement': 9 } },
  { need: ['sewer', 'fix'], s: { 'sewer-line-repair-replacement': 7 } },
  { need: ['sewer', 'pipe'], s: { 'sewer-line-repair-replacement': 6 } },
  { need: ['sewer', 'collapse'], s: { 'sewer-line-repair-replacement': 14 } },
  { need: ['pipe', 'collapse'], s: { 'sewer-line-repair-replacement': 8 } },
  { need: ['sewer', 'roots', 'fix'], s: { 'sewer-line-repair-replacement': 8 } },
  { need: ['sewer', 'crack'], s: { 'sewer-line-repair-replacement': 10 } },
  { need: ['sewer', 'leak'], s: { 'sewer-line-repair-replacement': 9 } },
  { need: ['sewer', 'burst'], s: { 'sewer-line-repair-replacement': 14 } },
  { need: ['drain', 'pipe', 'new'], s: { 'sewer-line-repair-replacement': 9 } },
  { need: ['drain', 'pipe', 'fix'], s: { 'sewer-line-repair-replacement': 9 } },
  { need: ['roots', 'fix'], s: { 'sewer-line-repair-replacement': 6 } },
  { need: ['roots', 'pipe'], s: { 'sewer-line-repair-replacement': 5, 'main-sewer-line-clearing': 4 } },
  { need: ['smells', 'drain'], s: { 'sink-tub-or-shower-drain-clearing': 8, 'sewer-camera-inspection': 6 } },
  { need: ['smells', 'sewer'], s: { 'sewer-camera-inspection': 8, 'main-sewer-line-clearing': 4 } },
  { need: ['smells', 'sink'], s: { 'sink-tub-or-shower-drain-clearing': 8 } },
  { need: ['smells', 'toilet'], s: { 'toilet-reseal-wax-ring': 9 } },
  { need: ['sewersmell', 'toilet'], s: { 'toilet-reseal-wax-ring': 14 } },
  // hot water
  { need: ['heater', 'new', '!swap', '!storagetank', '!tankless'], s: { 'tankless-water-heater-installation': 5 } }, // a new one: with a tank or without, the page asks
  { need: ['heater', 'new'], s: { 'tank-water-heater-replacement': 5 } },
  { need: ['tankless', 'new'], s: { 'tankless-water-heater-installation': 8 } },
  { need: ['tankless', 'descale'], s: { 'tankless-flush-and-descaling': 14 } },
  { need: ['tankless', 'clean'], s: { 'tankless-flush-and-descaling': 14 } },
  { need: ['tankless', 'fix'], s: { 'water-heater-repair': 10 } },
  { need: ['tankless', 'dead'], s: { 'water-heater-repair': 10 } },
  { need: ['tankless', 'nohot'], s: { 'water-heater-repair': 6 } },
  { need: ['descale', 'heater'], s: { 'tankless-flush-and-descaling': 10 } },
  { need: ['clean', 'heater'], s: { 'tankless-flush-and-descaling': 8 } },
  { need: ['nohot', 'heater'], s: { 'water-heater-repair': 6 } },
  { need: ['leak', 'heater'], s: { 'water-heater-repair': 8, 'tank-water-heater-replacement': 6 } },
  { need: ['dead', 'heater'], s: { 'water-heater-repair': 6 } },
  { need: ['noise', 'heater'], s: { 'water-heater-repair': 6 } },
  { need: ['smells', 'heater'], s: { 'water-heater-repair': 6 } },
  { need: ['hot', 'longwait'], s: { 'hot-water-recirculation-pump': 18 } },
  { need: ['hot', 'pump'], s: { 'hot-water-recirculation-pump': 14 } },
  { need: ['pump', 'basement'], s: { 'sump-pump-installation-repair': 14 } },
  { need: ['basement', 'burst'], s: { 'sump-pump-installation-repair': 5 } },
  { need: ['basement', 'leak'], s: { 'sump-pump-installation-repair': 5 } },
  // pipes
  { need: ['leak', 'pipe'], s: { 'pipe-leak-repair': 10 } },
  { need: ['fix', 'pipe'], s: { 'pipe-leak-repair': 5, 'burst-pipe-emergency': 2 } },
  { need: ['hole', 'pipe'], s: { 'pipe-leak-repair': 14 } },
  { need: ['burst', 'pipe'], s: { 'burst-pipe-emergency': 8 } },
  { need: ['sos', 'pipe'], s: { 'burst-pipe-emergency': 3 } },
  { need: ['sos', 'leak'], s: { 'burst-pipe-emergency': 3 } },
  { need: ['sos', 'water', '!leak', '!pipe'], s: { 'burst-pipe-emergency': 3 } },
  { need: ['burst', 'wall'], s: { 'burst-pipe-emergency': 6 } },
  { need: ['burst', 'new'], s: { 'leak-detection': 5 } }, // a flood sensor to install: ask, no emergency
  { need: ['leak', 'find'], s: { 'leak-detection': 17 } },
  { need: ['find', 'pipe'], s: { 'leak-detection': 9 } },
  { need: ['find', 'water', '!leak'], s: { 'leak-detection': 3 } },
  { need: ['find', 'stain', '!leak'], s: { 'leak-detection': 3 } },
  { need: ['find', 'mold', '!leak'], s: { 'leak-detection': 3 } },
  { need: ['meter', 'spins'], s: { 'leak-detection': 16 } },
  { need: ['warmfloor', 'hearwater'], s: { 'slab-leak-repair': 14 } },
  { need: ['slab', 'leak'], s: { 'slab-leak-repair': 18 } },
  { need: ['slab', 'pipe'], s: { 'slab-leak-repair': 12 } },
  { need: ['slab', 'burst'], s: { 'slab-leak-repair': 12 } },
  { need: ['main', 'outside'], s: { 'water-service-line-replacement-meter-to-house': 8 } },
  { need: ['main', 'pipe'], s: { 'water-service-line-replacement-meter-to-house': 6 } },
  { need: ['main', 'leak'], s: { 'water-service-line-replacement-meter-to-house': 10 } },
  { need: ['main', 'water'], s: { 'water-service-line-replacement-meter-to-house': 10 } },
  { need: ['main', 'new'], s: { 'water-service-line-replacement-meter-to-house': 5, 'sewer-line-repair-replacement': 5 } },
  { need: ['street', 'water'], s: { 'water-service-line-replacement-meter-to-house': 10 } },
  { need: ['street', 'pipe'], s: { 'water-service-line-replacement-meter-to-house': 4, 'sewer-line-repair-replacement': 4 } },
  { need: ['street', 'sewer'], s: { 'sewer-line-repair-replacement': 9 } },
  { need: ['street', 'drain'], s: { 'sewer-line-repair-replacement': 9 } },
  { need: ['meter', 'pipe'], s: { 'water-service-line-replacement-meter-to-house': 14 } },
  { need: ['meter', 'leak'], s: { 'water-service-line-replacement-meter-to-house': 10, 'leak-detection': 4 } },
  { need: ['whole', 'pipe', 'new'], s: { 'whole-house-repipe-pex-copper': 14 } },
  { need: ['old', 'pipe', 'new'], s: { 'whole-house-repipe-pex-copper': 7 } },
  { need: ['nowater', 'toilet'], s: { 'running-toilet-repair': 10 } },
  { need: ['nowater', 'faucet'], s: { 'faucet-replacement': 5 } },
  { need: ['nowater', 'shower'], s: { 'shower-valve-cartridge-replacement': 9 } },
  { need: ['nowater', 'ice'], s: { 'fridge-water-line-ice-maker': 9 } },
  { need: ['nowater', 'fridge'], s: { 'fridge-water-line-ice-maker': 9 } },
  { need: ['toohigh', 'pressure'], s: { 'pressure-regulator-prv-replacement': 12 } },
  { need: ['pipe', 'noise'], s: { 'plumbing-diagnostic-visit': 14 } },
  { need: ['wall', 'noise', 'water'], s: { 'plumbing-diagnostic-visit': 14 } }, // the pipes knock in the wall when the water runs
  { need: ['look', 'plumber'], s: { 'plumbing-diagnostic-visit': 8 } },
  { need: ['diagnose', 'plumber'], s: { 'plumbing-diagnostic-visit': 12 } },
  // shower and tub
  { need: ['leak', 'shower'], s: { 'shower-valve-cartridge-replacement': 10 } },
  { need: ['fix', 'shower'], s: { 'shower-valve-cartridge-replacement': 5 } },
  { need: ['mixer', 'shower'], s: { 'shower-valve-cartridge-replacement': 8 } },
  { need: ['mixer', 'tub'], s: { 'shower-valve-cartridge-replacement': 6 } },
  { need: ['faucet', 'shower'], s: { 'shower-valve-cartridge-replacement': 12 } },
  { need: ['faucet', 'tub'], s: { 'shower-valve-cartridge-replacement': 8 } },
  { need: ['shower', 'nohot'], s: { 'shower-valve-cartridge-replacement': 6, 'water-heater-repair': 4 } },
  { need: ['shower', 'scald'], s: { 'shower-valve-cartridge-replacement': 6 } },
  { need: ['shower', 'stuck'], s: { 'shower-valve-cartridge-replacement': 6 } },
  { need: ['nohot', 'runsout'], s: { 'water-heater-repair': 12 } },
  { need: ['hot', 'runsout'], s: { 'water-heater-repair': 12 } },
  { need: ['trips', 'heater'], s: { 'water-heater-repair': 9 } },
  { need: ['rot', 'heater'], s: { 'tank-water-heater-replacement': 8 } },
  { need: ['shower', 'new'], s: { 'bathtub-or-shower-installation': 7 } },
  { need: ['tub', 'new'], s: { 'bathtub-or-shower-installation': 12 } },
  { need: ['tub', 'remove'], s: { 'bathtub-or-shower-installation': 12 } },
  { need: ['caulk', 'shower'], s: { 'tub-and-shower-re-caulking': 10 } },
  { need: ['caulk', 'tub'], s: { 'tub-and-shower-re-caulking': 10 } },
  { need: ['caulk', 'mold'], s: { 'tub-and-shower-re-caulking': 10 } },
  { need: ['caulk', 'bathroom'], s: { 'tub-and-shower-re-caulking': 4 } },
  { need: ['mold', 'shower'], s: { 'tub-and-shower-re-caulking': 10, 'grout-repair-and-regrouting': 5 } },
  { need: ['mold', 'tub'], s: { 'tub-and-shower-re-caulking': 12 } },
  { need: ['seal', 'tub'], s: { 'tub-and-shower-re-caulking': 12 } },
  { need: ['seal', 'shower'], s: { 'tub-and-shower-re-caulking': 12 } },
  { need: ['seal', 'bathroom'], s: { 'tub-and-shower-re-caulking': 8, 'caulking-kitchen-bath-windows': 6 } },
  { need: ['seal', 'kitchen'], s: { 'caulking-kitchen-bath-windows': 12 } },
  { need: ['seal', 'window'], s: { 'caulking-kitchen-bath-windows': 10, 'weatherstripping': 6 } },
  { need: ['seal', 'sink'], s: { 'caulking-kitchen-bath-windows': 10 } },
  { need: ['seal', 'counter'], s: { 'caulking-kitchen-bath-windows': 12 } },
  { need: ['seal', 'toilet'], s: { 'toilet-reseal-wax-ring': 12 } },
  { need: ['seal', 'door'], s: { 'weatherstripping': 14 } },
  // machines on water and gas
  // a leaking dishwasher: the hookup under the sink or a leak search, not a new dishwasher
  { need: ['dishwasher', 'leak'], s: { 'under-sink-leak-repair': 12, 'leak-detection': 6, 'plumbing-diagnostic-visit': 4 } },
  { need: ['ice', 'pipe'], s: { 'fridge-water-line-ice-maker': 9 } },
  { need: ['ice', 'hookup'], s: { 'fridge-water-line-ice-maker': 8 } },
  { need: ['fridge', 'water'], s: { 'fridge-water-line-ice-maker': 10 } },
  { need: ['fridge', 'pipe'], s: { 'fridge-water-line-ice-maker': 8 } },
  { need: ['fridge', 'hookup'], s: { 'fridge-water-line-ice-maker': 6 } },
  { need: ['gas', 'leak', '!heater'], s: { 'gas-leak-detection-and-repair': 10 } }, // a gas water heater that leaks leaks water (a smell of gas warns by itself: lib/danger.ts)
  { need: ['gasleak', 'heater'], s: { 'gas-leak-detection-and-repair': 14 } },
  { need: ['gas', 'spark'], s: { 'gas-leak-detection-and-repair': 10 } },
  { need: ['gas', 'smells'], s: { 'gas-leak-detection-and-repair': 14 } },
  // water that smells of eggs or sulfur: the water, or the heater it stands in ("tap water smells like rotten eggs")
  { need: ['eggs', 'water', '!heater', '!hot'], s: { 'water-filtration-or-softener-installation': 16, 'water-heater-repair': 13, 'plumbing-diagnostic-visit': 10 } },
  { need: ['eggs', 'water', 'faucet', '!heater', '!hot'], s: { 'water-filtration-or-softener-installation': 16, 'water-heater-repair': 13 } }, { need: ['eggs', 'water', 'shower', '!heater', '!hot'], s: { 'water-filtration-or-softener-installation': 16, 'water-heater-repair': 13 } },
  { need: ['eggs', 'water', 'hot', '!heater'], s: { 'water-heater-repair': 18, 'water-filtration-or-softener-installation': 10 } },
  { need: ['gas', 'shutoff'], s: { 'seismic-gas-shut-off-valve': 8, 'gas-line-installation-extension': 4 } },
  { need: ['gas', 'grill'], s: { 'gas-line-installation-extension': 16 } },
  { need: ['gas', 'outside'], s: { 'gas-line-installation-extension': 6 } },
  { need: ['gas', 'cooker'], s: { 'gas-appliance-hookup-range-dryer': 4 } },
  { need: ['gasappl', 'hookup'], s: { 'gas-appliance-hookup-range-dryer': 14 } },
  { need: ['gasappl', 'new'], s: { 'gas-appliance-hookup-range-dryer': 12 } },
  { need: ['cooker', 'hookup'], s: { 'gas-appliance-hookup-range-dryer': 6, '240v-appliance-circuit-range-dryer-oven': 4 } },
  // outlets, switches, light
  { need: ['outlet', 'more'], s: { 'new-outlet-new-wire-run': 14 } },
  { need: ['outlet', 'move'], s: { 'new-outlet-new-wire-run': 14 } },
  { need: ['outlet', 'tv'], s: { 'new-outlet-new-wire-run': 14 } },
  { need: ['outlet', 'wall', 'new', '!swap'], s: { 'new-outlet-new-wire-run': 4 } },
  { need: ['outlet', 'wetproof', 'sink'], s: { 'gfci-outlet-installation': 6 } },
  { need: ['outlet', 'wetproof', 'bathroom'], s: { 'gfci-outlet-installation': 12 } },
  { need: ['outlet', 'wall'], s: { 'new-outlet-new-wire-run': 4 } },
  { need: ['outlet', 'swap'], s: { 'outlet-replacement': 5 } },
  { need: ['outlet', 'sink'], s: { 'gfci-outlet-installation': 10 } },
  { need: ['outlet', 'wiring'], s: { 'new-outlet-new-wire-run': 6 } },
  { need: ['outlet', 'dead'], s: { 'troubleshooting-tripping-breaker-partial-outage': 9, 'electrical-diagnostic-visit': 6 } },
  { need: ['outlet', 'light', 'dead'], s: { 'troubleshooting-tripping-breaker-partial-outage': 10 } },
  { need: ['half', 'outlet'], s: { 'troubleshooting-tripping-breaker-partial-outage': 12 } },
  { need: ['outlet', 'new', '!swap'], s: { 'new-outlet-new-wire-run': 6 } }, // "install a new outlet": in place of the old one or where there is none, the page asks
  { need: ['half', 'light'], s: { 'troubleshooting-tripping-breaker-partial-outage': 12 } },
  { need: ['outlet', 'power'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6 } },
  { need: ['outlet', 'dryer'], s: { '240v-appliance-circuit-range-dryer-oven': 14 } },
  { need: ['outlet', 'cooker'], s: { '240v-appliance-circuit-range-dryer-oven': 14 } },
  { need: ['overheat', 'outlet'], s: { 'sparking-outlet-or-burning-smell': 16 } },
  { need: ['overheat', 'switch'], s: { 'sparking-outlet-or-burning-smell': 16 } },
  { need: ['overheat', 'panel'], s: { 'sparking-outlet-or-burning-smell': 12 } },
  { need: ['overheat', 'wiring'], s: { 'sparking-outlet-or-burning-smell': 12 } },
  { need: ['overheat', 'breaker'], s: { 'breaker-replacement': 9, 'sparking-outlet-or-burning-smell': 5 } },
  { need: ['spark', 'outlet'], s: { 'sparking-outlet-or-burning-smell': 12 } },
  { need: ['burnt', 'outlet'], s: { 'sparking-outlet-or-burning-smell': 10, 'outlet-replacement': 3 } },
  { need: ['smells', 'outlet'], s: { 'sparking-outlet-or-burning-smell': 12 } },
  { need: ['spark', 'switch'], s: { 'sparking-outlet-or-burning-smell': 10 } },
  { need: ['spark', 'wiring'], s: { 'sparking-outlet-or-burning-smell': 8 } },
  { need: ['spark', 'panel'], s: { 'sparking-outlet-or-burning-smell': 8 } },
  { need: ['spark', 'smells'], s: { 'sparking-outlet-or-burning-smell': 10 } },
  { need: ['light', 'flicker'], s: { 'electrical-diagnostic-visit': 10 } },
  { need: ['light', 'dead'], s: { 'electrical-diagnostic-visit': 9 } },
  { need: ['electrician', 'problem'], s: { 'electrical-diagnostic-visit': 8 } },
  { need: ['plumber', 'problem'], s: { 'plumbing-diagnostic-visit': 8 } },
  { need: ['light', 'diagnose'], s: { 'electrical-diagnostic-visit': 8 } },
  { need: ['light', 'problem'], s: { 'electrical-diagnostic-visit': 10, 'troubleshooting-tripping-breaker-partial-outage': 5 } },
  { need: ['light', 'concrete'], s: { 'outdoor-and-landscape-lighting': 12 } },
  { need: ['light', 'deck'], s: { 'outdoor-and-landscape-lighting': 12 } },
  { need: ['light', 'fence'], s: { 'outdoor-and-landscape-lighting': 12 } },
  { need: ['garland', 'deck'], s: { 'outdoor-and-landscape-lighting': 6 } },
  { need: ['garland', 'outside'], s: { 'outdoor-and-landscape-lighting': 4 } },
  { need: ['light', 'undercab'], s: { 'under-cabinet-lighting': 14 } },
  { need: ['yardlight', 'swap'], s: { 'light-fixture-replacement': 14 } },
  { need: ['light', 'more'], s: { 'light-fixture-replacement': 2, 'recessed-lighting': 3 } },
  { need: ['light', 'smart'], s: { 'smart-switch-installation': 12 } },
  { need: ['fan', 'techo'], s: { 'ceiling-fan-installation': 12 } }, // "ventilador de techo": there techo is the ceiling
  { need: ['fan', 'ceiling'], s: { 'ceiling-fan-installation': 6 } },
  { need: ['fan', 'dead'], s: { 'electrical-diagnostic-visit': 6 } },
  { need: ['doorbell', 'dead'], s: { 'electrical-diagnostic-visit': 3, 'video-doorbell-installation': 2 } },
  { need: ['doorbell', 'camera'], s: { 'video-doorbell-installation': 12 } },
  { need: ['doorbell', 'smart'], s: { 'video-doorbell-installation': 10 } },
  { need: ['doorbell', 'new'], s: { 'video-doorbell-installation': 6 } },
  // breakers, the panel, wires
  { need: ['power', 'light'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6 } },
  { need: ['power', 'breaker'], s: { 'troubleshooting-tripping-breaker-partial-outage': 6 } },
  { need: ['breaker', 'noreset'], s: { 'breaker-replacement': 9 } },
  { need: ['breaker', 'worn'], s: { 'breaker-replacement': 7 } },
  { need: ['breaker', 'fix'], s: { 'breaker-replacement': 4 } },
  { need: ['breaker', 'spark'], s: { 'breaker-replacement': 8 } },
  { need: ['breaker', 'burnt'], s: { 'breaker-replacement': 8 } },
  { need: ['breaker', 'new'], s: { 'breaker-replacement': 4 } },
  { need: ['onebreaker', 'new'], s: { 'breaker-replacement': 6 } },
  { need: ['panel', 'bigger'], s: { 'panel-upgrade-100a-to-200a': 10 } },
  { need: ['panel', 'new'], s: { 'panel-upgrade-100a-to-200a': 9 } },
  { need: ['panelbox', 'new'], s: { 'panel-upgrade-100a-to-200a': 8 } },
  { need: ['fridge', 'circuit'], s: { 'new-dedicated-circuit': 6 } },
  { need: ['v240', 'circuit'], s: { '240v-appliance-circuit-range-dryer-oven': 6 } },
  { need: ['wiring', 'new'], s: { 'room-rewiring': 6 } },
  { need: ['wiring', 'room'], s: { 'room-rewiring': 6 } },
  { need: ['electrician', 'redo'], s: { 'room-rewiring': 12 } },
  { need: ['wiring', 'oldhouse'], s: { 'knob-and-tube-wiring-replacement': 16 } },
  { need: ['rewire', 'oldhouse'], s: { 'knob-and-tube-wiring-replacement': 16 } },
  { need: ['wiring', 'old'], s: { 'knob-and-tube-wiring-replacement': 6, 'room-rewiring': 4 } },
  { need: ['diagnose', 'electrician'], s: { 'electrical-diagnostic-visit': 14 } },
  { need: ['look', 'electrician'], s: { 'electrical-diagnostic-visit': 10, 'electrical-safety-inspection': 8 } },
  { need: ['look', 'electrician', 'house'], s: { 'electrical-safety-inspection': 8 } },
  { need: ['look', 'electrician', 'safe'], s: { 'electrical-safety-inspection': 12 } },
  { need: ['insurance', 'electrician'], s: { 'electrical-safety-inspection': 18 } },
  { need: ['insurance', 'wiring'], s: { 'electrical-safety-inspection': 14 } },
  { need: ['insurance', 'panel'], s: { 'electrical-safety-inspection': 8 } },
  { need: ['inspect', 'electrician'], s: { 'electrical-safety-inspection': 16 } },
  { need: ['look', 'wiring'], s: { 'electrical-safety-inspection': 12 } },
  { need: ['inspect', 'wiring'], s: { 'electrical-safety-inspection': 16 } },
  { need: ['look', 'panel'], s: { 'electrical-safety-inspection': 10 } },
  { need: ['inspect', 'panel'], s: { 'electrical-safety-inspection': 12 } },
  { need: ['smoke', 'swap'], s: { 'battery-smoke-detector-replacement': 3 } },
  { need: ['smoke', 'cell'], s: { 'battery-smoke-detector-replacement': 14 } },
  { need: ['smoke', 'hardwired'], s: { 'hardwired-smoke-and-co-detectors': 14 } },
  { need: ['smoke', 'wiring'], s: { 'hardwired-smoke-and-co-detectors': 16 } },
  { need: ['smoke', 'beeping'], s: { 'battery-smoke-detector-replacement': 4, 'hardwired-smoke-and-co-detectors': 2 } },
  // on the wall, put together
  { need: ['cabinet', 'hang'], s: { 'wall-cabinet-mounting': 12 } },
  { need: ['vanity', 'hang', '!bsink'], s: { 'wall-cabinet-mounting': 14 } },
  { need: ['bed', 'hang'], s: { 'wall-cabinet-mounting': 12 } }, // «повесить шкаф»
  { need: ['cabinet', 'wall'], s: { 'wall-cabinet-mounting': 8 } },
  { need: ['cabinet', 'new'], s: { 'wall-cabinet-mounting': 4, 'kitchen-remodel': 4 } },
  { need: ['kcabs', 'new', '!hang'], s: { 'kitchen-remodel': 7 } },
  { need: ['cabinet', 'counter'], s: { 'kitchen-remodel': 14 } },
  { need: ['counter', 'new'], s: { 'kitchen-remodel': 10 } },
  { need: ['cabinet', 'fix'], s: { 'cabinet-door-and-drawer-fixes': 9 } },
  { need: ['cabinet', 'wobble'], s: { 'cabinet-door-and-drawer-fixes': 9 } },
  { need: ['shelf', 'wall'], s: { 'shelves-installation': 6 } },
  { need: ['shelf', 'assemble'], s: { 'furniture-assembly': 8 } },
  { need: ['bed', 'assemble'], s: { 'bed-or-wardrobe-assembly': 5 } },
  // walls, doors, windows
  { need: ['hole', 'roof'], s: { 'roof-repair': 10 } },
  { need: ['drywall', 'fix'], s: { 'drywall-patch-and-repair': 5 } },
  { need: ['drywall', 'new'], s: { 'drywall-installation-whole-room': 7 } },
  { need: ['drywall', 'hang'], s: { 'drywall-installation-whole-room': 8 } },
  { need: ['drywall', 'room'], s: { 'drywall-installation-whole-room': 7 } },
  { need: ['drywall', 'garage'], s: { 'drywall-installation-whole-room': 7 } },
  { need: ['drywall', 'basement'], s: { 'drywall-installation-whole-room': 7 } },
  { need: ['drywall', 'house'], s: { 'drywall-installation-whole-room': 5 } },
  { need: ['wall', 'fix'], s: { 'drywall-patch-and-repair': 6 } },
  { need: ['ceiling', 'fix'], s: { 'drywall-patch-and-repair': 6 } },
  { need: ['crack', 'wall'], s: { 'drywall-patch-and-repair': 6 } },
  { need: ['crack', 'ceiling'], s: { 'drywall-patch-and-repair': 6 } },
  { need: ['paint', 'roof'], s: { 'paint-touch-up-one-wall-or-room': 9 } }, // "techo" is a ceiling too
  { need: ['screen', 'window'], s: { 'window-and-door-screen-repair': 14 } },
  { need: ['screen', 'door'], s: { 'window-and-door-screen-repair': 14 } },
  { need: ['hinge', 'door'], s: { 'door-repair-and-adjustment': 12 } },
  { need: ['knob', 'door'], s: { 'door-lock-and-hardware-replacement': 16 } },
  { need: ['door', 'new'], s: { 'interior-door-replacement-pre-hung': 8 } },
  { need: ['door', 'offtrack'], s: { 'door-repair-and-adjustment': 12 } },
  { need: ['drawer', 'offtrack'], s: { 'cabinet-door-and-drawer-fixes': 8 } },
  { need: ['door', 'stuck'], s: { 'door-repair-and-adjustment': 14 } },
  { need: ['door', 'clog'], s: { 'door-repair-and-adjustment': 12 } }, // "la puerta se atora"
  { need: ['door', 'fix'], s: { 'door-repair-and-adjustment': 4 } },
  { need: ['door', 'squeak'], s: { 'door-repair-and-adjustment': 10 } },
  { need: ['lock', 'door'], s: { 'door-lock-and-hardware-replacement': 5 } },
  { need: ['lock', 'smart'], s: { 'door-lock-and-hardware-replacement': 5 } },
  { need: ['window', 'new'], s: { 'window-replacement': 6 } },
  { need: ['window', 'fix'], s: { 'window-replacement': 3 } },
  { need: ['window', 'crack'], s: { 'window-replacement': 4 } },
  { need: ['caulk', 'window'], s: { 'caulking-kitchen-bath-windows': 6 } },
  { need: ['caulk', 'kitchen'], s: { 'caulking-kitchen-bath-windows': 4 } },
  { need: ['caulk', 'sink'], s: { 'caulking-kitchen-bath-windows': 6 } },
  // floors, wood, the yard
  { need: ['tile', 'crack'], s: { 'tile-replacement-a-few-tiles': 5 } },
  { need: ['tile', 'fix'], s: { 'tile-replacement-a-few-tiles': 4 } },
  { need: ['tile', 'wobble'], s: { 'tile-replacement-a-few-tiles': 5 } },
  { need: ['floor', 'new'], s: { 'flooring-installation-per-room': 7 } },
  { need: ['floor', 'squeak'], s: { 'squeaky-floor-fix': 14 } },
  { need: ['stairs', 'noise'], s: { 'squeaky-floor-fix': 12 } },
  { need: ['floor', 'noise'], s: { 'squeaky-floor-fix': 12 } },
  { need: ['stairs', 'squeak'], s: { 'squeaky-floor-fix': 12 } },
  { need: ['board', 'squeak'], s: { 'squeaky-floor-fix': 10 } },
  { need: ['floor', 'leak'], s: { 'leak-detection': 6, 'pipe-leak-repair': 4 } },
  { need: ['fence', 'allaround'], s: { 'new-fence-installation': 4 } },
  { need: ['fence', 'new'], s: { 'new-fence-installation': 9 } },
  { need: ['fence', 'build'], s: { 'new-fence-installation': 10 } },
  { need: ['fence', 'make'], s: { 'new-fence-installation': 6 } },
  { need: ['fence', 'hang'], s: { 'new-fence-installation': 6 } },
  { need: ['fence', 'fix'], s: { 'fence-and-gate-repair': 7 } },
  { need: ['fence', 'wobble'], s: { 'fence-and-gate-repair': 7 } },
  { need: ['deck', 'build'], s: { 'deck-building': 8 } },
  { need: ['deck', 'make'], s: { 'deck-building': 6 } },
  { need: ['deck', 'new'], s: { 'deck-building': 5 } },
  { need: ['deck', 'board'], s: { 'deck-board-replacement-small-area': 12 } },
  { need: ['deck', 'fix'], s: { 'deck-board-replacement-small-area': 9 } },
  { need: ['clean', 'concrete'], s: { 'pressure-washing': 14 } },
  { need: ['clean', 'siding'], s: { 'pressure-washing': 14 } },
  { need: ['clean', 'deck'], s: { 'pressure-washing': 14 } },
  { need: ['clean', 'fence'], s: { 'pressure-washing': 14 } },
  { need: ['stain', 'concrete'], s: { 'pressure-washing': 16 } },
  { need: ['stain', 'siding'], s: { 'pressure-washing': 14 } },
  { need: ['stain', 'outside'], s: { 'pressure-washing': 10 } },
  { need: ['stain', 'house'], s: { 'pressure-washing': 5 } },
  { need: ['clean', 'outside'], s: { 'pressure-washing': 10 } },
  { need: ['strong', 'outside'], s: { 'pressure-washing': 10 } },
  { need: ['strong', 'concrete'], s: { 'pressure-washing': 10 } },
  { need: ['pour', 'slab'], s: { 'concrete-patio-or-driveway': 12 } },
  { need: ['leak', 'ceiling', 'roof'], s: { 'roof-repair': 8 } },
  { need: ['rot', 'floor'], s: { 'structural-framing-repair': 7, 'flooring-installation-per-room': 3 } },
  { need: ['leak', 'roof'], s: { 'roof-repair': 8 } },
  // the house itself
  { need: ['water', 'ceiling'], s: { 'leak-detection': 8, 'pipe-leak-repair': 7, 'roof-repair': 6 } },
  { need: ['pour', 'water'], s: { 'burst-pipe-emergency': 16, 'pipe-leak-repair': 4 } }, // water pours, not concrete
  { need: ['pour', 'ceiling'], s: { 'burst-pipe-emergency': 12 } },
  { need: ['pour', 'pipe'], s: { 'burst-pipe-emergency': 12 } },
  { need: ['leak', 'ceiling'], s: { 'leak-detection': 8, 'pipe-leak-repair': 7, 'roof-repair': 6 } },
  { need: ['leak', 'wall'], s: { 'leak-detection': 7, 'pipe-leak-repair': 7 } },
  { need: ['kitchen', 'remodel'], s: { 'kitchen-remodel': 10 } },
  { need: ['bathroom', 'remodel'], s: { 'bathroom-remodel': 10 } },
  { need: ['kitchen', 'redo', '!electrician', '!wiring', '!plumber'], s: { 'kitchen-remodel': 12 } },
  { need: ['bathroom', 'redo', '!electrician', '!wiring', '!plumber'], s: { 'bathroom-remodel': 12 } },
  { need: ['kitchen', 'fix'], s: { 'kitchen-remodel': 6 } },
  { need: ['bathroom', 'fix'], s: { 'bathroom-remodel': 6 } },
  { need: ['wall', 'framing', 'remove'], s: { 'interior-wall-removal': 10 } },
  { need: ['wall', 'remove'], s: { 'interior-wall-removal': 14 } },
  { need: ['wall', 'move'], s: { 'interior-wall-removal': 14 } },
  { need: ['garage', 'convert'], s: { 'garage-conversion': 18 } },
  { need: ['garage', 'room'], s: { 'garage-conversion': 6 } },
  { need: ['room', 'build'], s: { 'room-addition': 10 } },
  { need: ['bathroom', 'more'], s: { 'room-addition': 9 } },
  { need: ['room', 'more'], s: { 'room-addition': 8 } },
  { need: ['house', 'more'], s: { 'room-addition': 2 } },
  { need: ['house', 'fix'], s: { 'small-repairs-hourly': 5 } },
  { need: ['house', 'settling'], s: { 'foundation-repair': 6 } },
  { need: ['house', 'crack'], s: { 'foundation-repair': 4 } },
  { need: ['house', 'reinforce'], s: { 'foundation-repair': 5, 'structural-framing-repair': 8 } },
  { need: ['house', 'build'], s: { 'adu-construction': 8, 'room-addition': 4 } },
  { need: ['living', 'build'], s: { 'adu-construction': 6 } },
  { need: ['living', 'make'], s: { 'adu-construction': 6 } },
  { need: ['leak', 'foundation'], s: { 'slab-leak-repair': 14 } },
  { need: ['comesup', 'floor'], s: { 'slab-leak-repair': 14 } },
  { need: ['comesup', 'foundation'], s: { 'slab-leak-repair': 8 } },
  { need: ['crack', 'foundation'], s: { 'foundation-repair': 6 } },
];
const REPLACE = ['replac', 'new ', 'install', 'chang', 'swap', 'upgrad', 'put in', 'put a', 'put new', 'putting in', 'замен', 'новыи ', 'новая ', 'новое ', 'новые ', 'новую ', 'нового ', 'новои ', 'новых ', 'новым ', 'новому ', 'новом ', 'новыми ', 'постав', 'установ', 'помен', 'менять ', 'смен', 'вставить', 'врезать', 'апгреид', 'положить', 'уложить', 'укладк', 'постелить', 'настелить', 'стелить', 'cambi', 'nuev', 'instal', 'reemplaz', 'poner', 'ponga', 'pongan', 'pongo ', 'coloc', 'sustitu', 'fitted', 'fit a ', 'fit an ', 'fit new', 'fit the ', 'bought', 'купил', 'купили', 'куплен', 'ставить ', 'ставим ', 'ставят ', 'меняем ', 'меняю ', 'compre ', 'compramos', 'comprado', 'meter un', 'switch from', 'switching from', 'switching to', 'switch out the', 'switch out my', 'switch out old', 'switch to a', 'switch to an', 'switch to led', 'quiero otro', 'quiero otra', 'otro igual', 'otra igual', 'нужен другои', 'нужна другая', 'хочу друг', 'want another', 'need another one'];
const REPAIR = ['repair', 'fix', 'fixing', 'broke', 'broken', 'break ', 'busted', 'adjust', 'restor', 'refurbish', 'почин', 'починк', 'чинить', 'ремонт', 'отремонт', 'устран', 'сломал', 'сломан', 'поломан', 'поломк', 'отрегул', 'регулир', 'разбит', 'разбил', 'отвалил', 'оторвал', 'arregl', 'repar', 'compon', 'ajust', 'roto ', 'rota ', 'rotos ', 'rotas ', 'rompi', 'romper', 'quebrad', 'quebro', 'descompuest', 'descompus', 'danad', 'averiad', 'mal estado', 'fell off', 'came off', 'falling', 'fell out', 'pulled out', 'сорвал', 'вывалил', 'выпал', 'выпада', 'слетел', 'слетает', 'соскочил', 'отошел', 'отходит', 'отклеил', 'приклеи', 'переклеи', 'пролом', 'проломи', 'se salio', 'se sale ', 'pegar', 'glue', 'snapped', 'came loose', 'came apart', 'fell apart', 'soft spot', 'mend', 'tighten', 'reattach', 'lubricat', 'servicing ', 'tune up', 'подтянуть', 'подкрутить', 'закрутить', 'наладить', 'настроить', 'смазать', 'выровнять', 'подправить', 'apretar', 'enderezar', 'nivelar', 'alinear', 'lubricar', 'engrasar', 'aceitar', 'afianzar', 'volver a pegar', 'volver a poner'];
for (const c of C) if (c.k === 'new') c.t = REPLACE; else if (c.k === 'fix') c.t = REPAIR;

// What a job does. The action and the thing are two questions: "unclog the sink" names a sink, and the job that installs one
// is no answer to it. A job that does what is asked gets a little more, one that does something else to the same thing keeps
// less than half. `*`: a visit that takes whatever it is.
const DOES: Record<string, string> = {
  'faucet-replacement': 'new fix leak', 'kitchen-sink-installation': 'new', 'bathroom-vanity-and-sink-installation': 'new', 'garbage-disposal-installation': 'new', 'garbage-disposal-repair': 'fix clog leak', 'shut-off-valve-replacement': 'new fix leak', 'under-sink-leak-repair': 'leak fix',
  'running-toilet-repair': 'fix leak', 'toilet-installation-replacement': 'new remove', 'toilet-reseal-wax-ring': 'leak fix', 'clogged-toilet': 'clog', 'bidet-seat-installation': 'new',
  'sink-tub-or-shower-drain-clearing': 'clog clean', 'main-sewer-line-clearing': 'clog clean', 'hydro-jetting': 'clog clean', 'sewer-camera-inspection': 'look', 'sewer-line-repair-replacement': 'new fix leak', 'cleanout-installation': 'new',
  'water-heater-repair': 'fix leak look', 'tank-water-heater-replacement': 'new', 'tankless-water-heater-installation': 'new', 'tankless-flush-and-descaling': 'clean', 'expansion-tank-installation': 'new', 'hot-water-recirculation-pump': 'new fix',
  'leak-detection': 'leak look', 'pipe-leak-repair': 'leak fix', 'burst-pipe-emergency': 'leak fix', 'whole-house-repipe-pex-copper': 'new', 'pressure-regulator-prv-replacement': 'new fix', 'outdoor-spigot-hose-bib-replacement': 'new fix leak', 'slab-leak-repair': 'leak fix', 'water-service-line-replacement-meter-to-house': 'new fix leak',
  'shower-valve-cartridge-replacement': 'new fix leak', 'showerhead-or-handheld-shower-install': 'new fix', 'bathtub-or-shower-installation': 'new remove', 'tub-and-shower-re-caulking': 'new fix clean remove',
  'dishwasher-installation': 'new', 'washing-machine-hookup': 'new', 'fridge-water-line-ice-maker': 'new fix leak', 'water-filtration-or-softener-installation': 'new', 'reverse-osmosis-system': 'new fix',
  'gas-leak-detection-and-repair': 'leak fix look', 'gas-line-installation-extension': 'new move', 'seismic-gas-shut-off-valve': 'new', 'gas-appliance-hookup-range-dryer': 'new', 'backflow-preventer-testing': 'look fix', 'sump-pump-installation-repair': 'new fix', 'plumbing-diagnostic-visit': '*',
  'outlet-replacement': 'new fix', 'gfci-outlet-installation': 'new fix', 'usb-or-smart-outlet': 'new', 'light-switch-or-dimmer-replacement': 'new fix', 'smart-switch-installation': 'new', 'new-outlet-new-wire-run': 'new move',
  'light-fixture-replacement': 'new fix hang remove', 'recessed-lighting': 'new', 'ceiling-fan-installation': 'new fix hang remove', 'chandelier-installation': 'new hang', 'under-cabinet-lighting': 'new', 'outdoor-and-landscape-lighting': 'new',
  'troubleshooting-tripping-breaker-partial-outage': 'fix look', 'breaker-replacement': 'new fix', 'new-dedicated-circuit': 'new', '240v-appliance-circuit-range-dryer-oven': 'new', 'panel-upgrade-100a-to-200a': 'new', 'subpanel-installation': 'new', 'whole-home-surge-protector': 'new',
  'level-2-ev-charger-installation': 'new', 'ev-charger-with-panel-upgrade': 'new', 'generator-transfer-switch-or-interlock': 'new', 'home-battery-backup-preparation': 'new', 'hardwired-smoke-and-co-detectors': 'new', 'electrical-safety-inspection': 'look', 'sparking-outlet-or-burning-smell': 'fix',
  'knob-and-tube-wiring-replacement': 'new remove', 'aluminum-wiring-remediation': 'new fix', 'room-rewiring': 'new', 'video-doorbell-installation': 'new fix', 'smart-thermostat-installation': 'new', 'hot-tub-or-spa-wiring': 'new', 'outdoor-outlet-weatherproof': 'new', 'electrical-diagnostic-visit': '*',
  'tv-wall-mounting': 'hang new', 'shelves-installation': 'hang new fix', 'pictures-mirrors-and-art-hanging': 'hang new', 'curtain-rods-and-blinds': 'hang new', 'wall-cabinet-mounting': 'hang new',
  'furniture-assembly': 'assemble', 'bed-or-wardrobe-assembly': 'assemble', 'outdoor-furniture-and-grill-assembly': 'assemble', 'exercise-equipment-assembly': 'assemble', 'kids-playset-assembly': 'assemble new build',
  'drywall-patch-and-repair': 'fix', 'paint-touch-up-one-wall-or-room': 'paint fix', 'caulking-kitchen-bath-windows': 'fix new', 'wallpaper-removal-small-area': 'remove',
  'door-repair-and-adjustment': 'fix', 'door-lock-and-hardware-replacement': 'new fix', 'interior-door-replacement-pre-hung': 'new hang', 'weatherstripping': 'new fix', 'window-and-door-screen-repair': 'fix new', 'cabinet-door-and-drawer-fixes': 'fix',
  'baseboard-and-trim-repair': 'fix new', 'fence-and-gate-repair': 'fix', 'deck-board-replacement-small-area': 'fix new', 'handrail-installation': 'new fix', 'gutter-cleaning': 'clean clog', 'pressure-washing': 'clean',
  'grout-repair-and-regrouting': 'fix new clean', 'tile-replacement-a-few-tiles': 'new fix', 'squeaky-floor-fix': 'fix', 'battery-smoke-detector-replacement': 'new', 'hvac-filter-replacement': 'new', 'childproofing': 'new', 'holiday-lights-installation': 'hang new remove', 'small-repairs-hourly': '*',
  'kitchen-remodel': 'remodel new fix', 'bathroom-remodel': 'remodel new fix', 'interior-wall-removal': 'remove move', 'drywall-installation-whole-room': 'new hang', 'flooring-installation-per-room': 'new', 'window-replacement': 'new fix', 'adu-construction': 'build', 'room-addition': 'build new', 'garage-conversion': 'remodel build new',
  'deck-building': 'build new', 'new-fence-installation': 'build new', 'concrete-patio-or-driveway': 'build new fix', 'foundation-repair': 'fix look', 'roof-repair': 'fix leak', 'siding-repair': 'fix new', 'structural-framing-repair': 'fix new',
};
// The same words as in DOES, by what is said: "hook up" and "add" ask for something new, a trouble asks for a repair.
const ACT: Record<string, string> = { new: 'new', more: 'new', hookup: 'new', make: 'build new', redo: 'remodel new fix', update: 'fix', fix: 'fix', problem: 'trouble', dead: 'fix', burnt: 'fix', worn: 'fix', stuck: 'fix clog', wobble: 'fix', noise: 'fix', running: 'fix leak', squeak: 'fix', noreset: 'fix', stain: 'clean', dropped: 'fix clog', rot: 'fix', patch: 'fix', clog: 'clog', mainsewer: 'clog', leak: 'leak', look: 'look', inspect: 'look', diagnose: 'look', clean: 'clean', descale: 'clean', build: 'build', hang: 'hang', assemble: 'assemble', remove: 'remove', move: 'move', remodel: 'remodel', convert: 'remodel' };

// Words that name no job and no trouble: rooms, sizes, brands, family, time, small talk. They are no typos ("bosch" is no
// "bush"), no beginnings of other words ("back" is no backflow) and no names of people.
const FILL = `
sound sounds one two three four five six ten several few couple some many all both every each multiple single double pair small big large tiny huge little long short tall high heavy cheap quick quickly fast urgent urgently asap today tomorrow tonight now soon good bad best better nice great local nearby near trusted licensed certified experienced professional pro pros affordable free estimate quote price prices cost much how what who where when why which can could would should will want wants wanted like looking find someone somebody person people guy guys man men worker company contractor service services job jobs work works working project task thing things stuff something anything everything nothing none again still always never sometimes just only also too very really then than because since after before during while until about through off out down up over onto into from have has had having got get gets getting give make makes made does did doing done goes going gone come comes coming came keep keeps keeping say says see seen found find think know start started stop stopped turn turns turned wont won cant doesnt doesn dont don isnt isn wasnt didnt didn our you your they them their his her its this that these those there here any other same different kind type size brand model inch inches foot feet square gallon gallons amp amps volt volts watt
car cars truck tire tires bike phone laptop computer dress wedding party food music school lesson lessons paper towel holder bar soap where
bedroom hallway hall entry entryway foyer laundry closet attic nursery dining living office den master guest upstairs downstairs upper lower unit apartment condo townhouse rental tenant landlord building place area corner side front back left right top bottom middle behind next old older ugly
navien rinnai moen kohler delta grohe bradford white rheem noritz takagi smith bosch samsung whirlpool maytag kenmore kitchenaid frigidaire miele zero viking wolf leviton lutron caseta siemens eaton cutler hammer homeline hunter hampton wayfair amazon costco lowes depot target west elm ashley toto american standard kwikset schlage yale sonos vizio sony hisense
black brown gray grey blue red green gold silver chrome brass nickel bronze stainless steel copper iron cast pvc plastic metal wood wooden marble granite quartz stone brick custom modern vintage antique existing current broken-down
wife husband kid kids son daughter mom mother dad father parents grandma grandpa elderly dog cat neighbor friend boss family day days week weeks month months year years hour hours morning night weekend ask call called help need needs needed send please hello thanks thank ago last first second third time times pane night proof ready properly correctly completely totally suddenly shut close closed open opened leave left went fell blew kept
venga vengan ver vea vean viene llegar llega llegan luego antes despues termina terminar falta faltan busque hablar taller letter letters bunch maybe seized stiff spoon holding prong prongs san santa clara cruz rosa palo portola babysitter chewed rats rat mice ants honda solar solares pasto hojas leaves leaf line lines linea lineas ingles taxi pastel haircut
линия линию линии линиеи время вроде пошел пошла пошло приедет приехать приезд вызвать вызов включается включить включаю включаешь включать включили города город дерево деревья держит достать закрыта закрыт закрыто закрытых закрыть кабель кабеля камин камином кончается кончилась крысы крыса мыши листья листьями письменныи письменного подготовить пожилои почернел почернела почернели приставка приставку страховая требует щелкает камина
uno dos tres cuatro cinco seis varios varias algunos algunas pequeno pequena chico chica grande grandes largo larga corto alto alta barato barata rapido rapida urgente hoy manana ahora pronto bueno buena bueno malo mala mejor mejores cercano profesional precio precios cuanto cuesta como donde cuando quien porque cual quiero quisiera quieren puedo puede pueden podria necesitamos busco buscando alguien algo todo toda todos todas nada servicio servicios trabajo trabajos cosa cosas otra vez siempre nunca solo tambien muy mas menos desde hasta sobre contra sin para esta estan este estos estas esto eso esa ese hay tiene tengo tenemos tienen hace hacen hacia sale salen queda quedo viene viejo vieja viejos viejas antiguo principal carro carros coche llanta celular computadora fiesta boda clases comida ropa casa hogar sala comedor recamara pasillo entrada esquina lado atras adelante izquierda derecha blanco blanca negro negra gris cafe madera metal plastico cobre acero fierro hierro marca modelo nino ninos nina bebe esposo esposa hijo hija mama papa abuela abuelo perro gato vecino vecina amigo familia dia dias semana semanas mes meses ano anos hora horas noche tarde favor gracias hola senor senora pasa pasando paso pasado ocurre ocurrio sucede sucedio tipo pie pies pulgadas galones amperios voltios unos unas mis sus nos les
один одна одно два две три четыре пять шесть несколько пара пару много мало мелкии маленькии маленькая маленькую большои большая большую длинныи короткии высокии высокая низкии тяжелыи дешево недорого быстро срочно сегодня завтра сеичас скоро хорошии хорошая плохои плохо плохая лучшии сколько стоит цена как где когда кто что чего почему какои какая какую который можно хочу хотим хотел хотела хотелось нужен нужна нужны нужно надо нам нас вам вас наш наша наше наши мои моя мое мою моеи моем свои свою ищу ищем наити человек мастер мастера люди помогите помощь пожалуиста спасибо здравствуите привет вообще очень тоже опять снова всегда никогда только уже еще потом после перед чтобы если или есть был была было были будет стал стала стало стали стоит стоят лежит идет сделать сделаите делать делаете дел работа работы работу услуга услуги вещь вещи что-то
спальня спальне спальню спальни гостиная гостинои коридор коридоре прихожая прихожеи кладовка чердак чердаке этаж этаже верхнии верхняя нижнии нижняя правая левая левыи правыи слева справа сзади спереди угол углу сторона место месте старыи старая старое старые старую старого старои белыи белая черныи серыи красныи синии зеленыи желтыи коричневыи деревянныи деревянная деревянную деревянныи металлическии пластиковыи пластиковая медныи медная меднои медную железныи чугунныи стальнои мраморныи каменныи современныи
жена муж мама мамы папа дети ребенок сын дочь бабушка бабушки дедушка сосед соседи соседеи собака кошка кот друг семья день дня днеи неделя недели неделю месяц месяца год года лет час часа часов утро вечер ночь ночью первыи второи третии сам сама сами весь вся все всю всего всех теплая теплыи тепло
машина машину машины телефон компьютер свадьба свадьбу велосипед одежда еда
карлос полностью просто совсем немного чуть
`;
// First names are no typos ("Maria" is no "marco"), and alone they name no job: the frame is a "marco de puerta".
const NAMES = new Set(norm(`aaron adam alan albert alex alexa alexander alice amanda amy andrea andrew andy angela ann anna anne anthony arthur ashley barbara ben benjamin beth betty brad brandon brenda brian bruce bryan carl carol caroline catherine charles charlie chris christina christine christopher cindy craig cynthia dan daniel danny david deborah debra dennis derek diana diane donald donna dorothy doug douglas dylan ed eddie edward elizabeth emily emma eric erica erik erin ethan eugene evan frank fred gary george gerald greg gregory hannah harold harry helen henry howard ian jack jackie jacob jake james jamie jane janet jason jay jeff jeffrey jennifer jenny jeremy jerry jesse jessica jill jim jimmy joan joe joel john johnny jonathan jordan joseph josh joshua joyce judy julia julie justin karen kate katherine kathy katie keith kelly ken kenneth kevin kim kimberly kyle larry laura lauren lawrence lee leo leonard linda lisa logan louis lucas lucy luke maggie margaret mark martha martin mary matt matthew max megan melissa michael michelle mike molly nancy natalie nathan nicholas nick nicole noah olivia oscar pamela patricia patrick paul peter phil philip rachel ralph randy raymond rebecca richard rick rob robert roger ron ronald roy russell ryan sam samantha samuel sara sarah scott sean sharon shawn shirley simon sophia stacy stanley stephanie stephen steve steven stuart sue susan sylvia taylor ted teresa terry theresa thomas tim timothy todd tom tommy tony tracy travis tyler vanessa victor victoria vincent virginia walter wayne wendy william zach zachary
alberto alejandra alejandro alfonso alfredo alicia alma alvaro ana andres antonio armando arturo beatriz benito bernardo camila carla carlos carmen carolina cecilia cesar claudia cristian cristina daniela diego dolores eduardo elena emilio enrique ernesto esteban esperanza eva felipe fernanda fernando francisca francisco gabriel gabriela gerardo gilberto gloria gonzalo guadalupe guillermo gustavo hector hugo ignacio irene isabel ivan jaime javier jesus joaquin jorge jose josefina juan juana julian julio leticia lorena lorenzo lucia luis luisa manuel marco marcos margarita maria mariana mario marta mateo mauricio mercedes miguel monica natalia nestor norma octavio olga oswaldo pablo paola patricio pedro rafael ramiro ramon raul ricardo rigoberto roberto rocio rodolfo rodrigo rogelio ruben salvador sandra santiago santos sergio silvia sofia susana valentina veronica vicente ximena yolanda
александр александра алексей алексеи алена алина алиса алла анастасия анатолий анатолии ангелина андрей андреи анна антон аня аркадий артем артур боря борис вадим валентин валентина валера валерий валерия ваня варвара василий вася вера вероника виктор виктория виталий витя влад владимир владислав володя вячеслав галина галя геннадий георгий глеб григорий гриша давид дарья даша денис дима дмитрий евгений евгения егор екатерина елена елизавета женя зоя иван игорь илья инна ира ирина карина катя кирилл константин коля костя ксения лариса лев лена леонид леша лида лиза любовь люда людмила максим макс марина мария марк маша миша михаил надежда настя наталья наташа никита николай нина оксана олег олеся ольга оля павел паша петр петя полина рита роман рома руслан рустам саша света светлана семен сергей серега слава снежана соня софия софья станислав степан таня тамара татьяна тимур толя федор эдуард элла юлия юля юра юрий яна ярослав
aleksandr aleksei alexey andrei andrey anton artem boris dasha denis dima dmitri dmitriy dmitry evgeny fedor igor ilya inna irina kirill konstantin ksenia lena leonid liza ludmila maksim marina masha mikhail misha nadia natasha nikita nikolai oksana oleg olya pavel petr roman ruslan sasha sergei sergey slava stas svetlana tanya tatiana timur vadim valery vasily viktor vitaly vlad vladimir yana yulia yuri zhenya`).split(' '));
/** The words ask for something new or replaced ("change the water heater", "поставить розетку"), not only name a thing. */
export const asksNew = (query: string) => hear(query).asks.has('new');
/** They speak only of a trouble or a repair ("fix a stuck window", "the porch light is out"). */
export const asksFix = (query: string) => { const a = [...hear(query).asks]; return a.length > 0 && a.every((x) => /^(fix|trouble|leak|clog|clean|look)$/.test(x)); };

export type Hit<S> = { s: S; score: number; /** the words name one more thing, or ask to do something, that this job has nothing to do with */ open?: boolean };

// ——— How one word is read. The triggers are cut once.
type Trig = { text: string; st: string; ks: string[] };
const WORD = new Map<string, string[]>(), STEM = new Map<string, string[]>(), NEAR = new Map<string, Trig[]>(), SAID: { text: string; n: number; k: string }[] = [], PAIR: string[] = [], PART = new Map<string, { p: string; i: number }[]>(), SPOKEN = new Set<string>();
const put = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (!l) m.set(k, [v]); else if (!l.includes(v)) l.push(v); };
const two = (w: string) => w.slice(0, 2);
for (const c of C) for (const t of c.t) {
  const text = norm(t), whole = t.endsWith(' ');
  if (t.includes('+')) { t.split('+').forEach((x, n) => { const p = norm(x) + (x.endsWith(' ') ? ' ' : ''); put(PART, two(p), { p, i: 2 * PAIR.length + n }); if (p.length > 3) SPOKEN.add(stem(p.trim())); }); PAIR.push(c.k); }
  else if (text.includes(' ')) { SAID.push({ text: ` ${text}${whole ? ' ' : ''}`, n: text.split(' ').length, k: c.k }); for (const w of text.split(' ')) if (w.length > 3) SPOKEN.add(stem(w)); }
  else if (whole) put(WORD, text, c.k);
  else { const st = stem(text), same = NEAR.get(two(text))?.find((x) => x.text === text); put(STEM, st, c.k); if (!same) put(NEAR, two(text), { text, st, ks: [c.k] }); else if (!same.ks.includes(c.k)) same.ks.push(c.k); }
}
const FILLER = new Set(FILL.split(/\s+/).flatMap((w) => [w, stem(w)]));
// What may stand after the beginning of a word: "leak-ing", "gote-ando", "протек-ает"; "dent-ist" is no dent.
const END = /^([bdfgklmnprtz]?(ed|ing|er|ers|ings|y)|e?s|e|d|n|r|age|al|ements?|[aeio]s?|[aei]?(r|n|ndo|d[ao]s?|r(on|l[aeo]s?|me|se)|ba[ns]?|ci?on(es)?|mientos?|dor[ae]?s?)|ion(es)?|it[ao]s?|er[ao]s?)$/;
const begins = (w: string, t: string) => t.length > 3 && w.startsWith(t) && (/[а-я]/.test(t) ? w.length - t.length <= (t.length < 6 ? 5 : 9) : t.length > 4 ? w.length - t.length <= t.length : END.test(w.slice(t.length)));
/** One word typed and one word of a name or a pair (and its stem): the same, but for the ending. */
const like = (w: string, t: string, st = stem(t)) => w === t || stem(w) === st || begins(w, t) || (st.length > 4 && begins(w, st));
/** What a whole word says. A word the search knows as it is means only itself ("wall" is no wallpaper), else the longest beginning counts. */
const says = kept((w): string[] => {
  const st = stem(w), sure = [...(WORD.get(w) ?? []), ...(STEM.get(st) ?? [])]; if (sure.length) return [...new Set(sure)];
  if (FILLER.has(w) || FILLER.has(st)) return [];
  let best = 3, out: string[] = [];
  for (const { text, st: cut, ks } of NEAR.get(two(w)) ?? []) { const n = begins(w, text) ? text.length : cut.length > 4 && begins(w, cut) ? cut.length : 0; if (n > best) { best = n; out = [...ks]; } else if (n && n === best) out.push(...ks); }
  return [...new Set(out)];
});
const known = (w: string) => STOP.has(w) || BEFORE.has(w) || FILLER.has(w) || FILLER.has(stem(w)) || NAMES.has(w) || says(w).length > 0;
/** True for a word that means something here (a thing, an action, small talk), false for a name or a word never met. */
export const knows = (word: string) => { const w = norm(word); return !NAMES.has(w) && known(w); };
/** A word still being typed ("fauc") may become any of these. */
const grows = kept((w): string[] => [...new Set((NEAR.get(two(w)) ?? []).filter((x) => x.text.startsWith(w)).flatMap((x) => x.ks))]);
const pieces = kept((w): number[] => (PART.get(two(w)) ?? []).filter(({ p }) => (p.endsWith(' ') ? `${w} ` === p : like(w, p))).map((x) => x.i));

// ——— How the whole wish is read.
// Words before a place: "an outlet next to the stove", "полка в ванной". What stands there is where, not what.
const BEFORE = new Set('in on at behind above over near by beside between around inside next across from under below beneath after along в во на над за возле около у рядом между внутри от из под после вдоль en sobre encima arriba detras junto cerca entre dentro desde bajo debajo despues'.split(' '));
const BELOW = /^(under|below|beneath|под|bajo|debajo)$/;
// What a thing is for: "an outlet for the dryer". It tells which outlet, and is not what is asked for.
const FOR = /^(for|для|para)$/, UNDER = /(ои|еи|ом|ем|ами|ями|ью)$/; // «под раковиной» is a place, «под зарядку» what it is for
// "Replace the tub with a shower", «поменять ковролин на винил», "cambiar la tina por una ducha": the new thing stands after it.
const INSTEAD = /^(with|to|into|на|por|a)$/;
const WANT = /^(want|need|like|quiero|queremos|quisiera|necesito|necesitamos|хочу|хотим|хотел|хотела|хотели|хотелось|нужен|нужна|нужно|нужны|надо)$/, OWN = /(^| )(my|our|the|this|to|help|mi|mis|la|el|las|los|que|мои|мою|моя|наш|нашу|чтобы)( |$)/;
// «на террасе» is a place, «на вентилятор» is what is wanted instead
const WHERE = /([^ыи]и|е|ах|ях|ои|ом|еи)$/;
const PLACE = new Set('kitchen bathroom bano wall techo ceiling floor outside room house basement garage water stairs undercab counter'.split(' '));
// Words that are no thing by themselves: how it is, what is wrong with it, who does it. The other topics are things, and a job
// that has nothing to do with a thing named is not surely the one.
const LOOSE = new Set('town sos gasleak whole under front old smells hot seal strong board smart innards seat heatpart boiler vessel valve duct cell handyman mainsewer pressure toohigh flicker atbase nohot longwait spark rusty rot burst crack hole patch mold power beeping trips settling slab find spins wholehome dedicated panelbox onebreaker cbreaker lightswitch roofer hardwired plumber electrician capacity drill taste flushing noflush street half noreset stain oldhouse microwave grease hearwater sewersmell whenflush scale rain backup reinforce living nearby full appliances alum pour post baby hvac trex hose swap ksink bsink tubs2 bowl pjump scald burnhot eggs resetbtn bigger outbuilding overheat shock offtrack upward plug2 wetpatch nowater hotgone insurance when ikea antitip barewire anchor wetproof luzpanel runsout storagetank openup undercabw techoin update elect cleanoutw waterline decorate safe level2 allaround waterunder comesup collapse kcabs vanlight'.split(' '));
const THING = new Set(C.map((c) => c.k).filter((k) => !LOOSE.has(k) && !PLACE.has(k) && !ACT[k]));
/** All of them are named, and none of those with "!". */
const named = (at: Map<string, number[]>, need: string[]) => need.every((k) => (k[0] === '!' ? !at.has(k.slice(1)) : at.has(k)));
type Heard = { q: string; words: string[]; at: Map<string, number[]>; asks: Set<string>; /** things that only tell where or what for */ aside: Set<string>; place: Set<string>; use: Set<string>; /** guessed from a word typed by half */ half: Set<string>; far: boolean[]; main: string[]; solid: boolean; /** "I want a …", and nothing is wrong with it */ wish: boolean };
const PLACES = ['room', 'kitchen', 'bathroom', 'garage', 'basement', 'house'];
const hear = kept((query): Heard => {
  const q = norm(query), pad = ` ${q} `, words = q ? q.split(' ') : [], at = new Map<string, number[]>(), own = new Set<number>(), inner = new Set<number>(), half = new Set<string>(), last = words.length - 1;
  for (const { text, n, k } of SAID) { const p = pad.indexOf(text); if (p >= 0) { const i = p ? pad.slice(1, p).split(' ').length : 0; for (let j = i; j < i + n; j++) { put(at, k, j); own.add(j); if (j > i) inner.add(j); } } }
  words.forEach((w, i) => { if (!at.get('town')?.includes(i)) for (const k of w.length > 1 && !STOP.has(w) ? says(w) : WORD.get(w) ?? []) put(at, k, i); });
  const got = new Map<number, number[]>(); words.forEach((w, i) => { if (w.length > 1) for (const p of pieces(w)) put(got, p, i); });
  for (const [p, l] of got) { const m = p % 2 ? undefined : got.get(p + 1); if (m && l.some((i) => m.some((j) => i !== j))) for (const i of [...l, ...m]) put(at, PAIR[p / 2], i); }
  // the last word may be half typed, and "refrig", "electr" are short for the whole word
  const paired = new Set([...got.values()].flat().filter((i) => [...at.values()].some((l) => l.includes(i))));
  words.forEach((w, i) => { if (!own.has(i) && !paired.has(i) && w.length >= (i === last ? 3 : 6) && !known(w)) for (const k of grows(w)) { if (!at.has(k)) half.add(k); put(at, k, i); } });
  for (const c of C) if (c.of && !at.has(c.k)) { const o = c.of.find((need) => named(at, need)); if (o) at.set(c.k, [...new Set(o.flatMap((k) => at.get(k) ?? []))]); }
  for (const c of C) if (c.x && at.has(c.k)) for (const k of c.x) at.delete(k);
  // "Renovar la lechada": to renovate a thing is to do it again; a kitchen, a bathroom or a garage is remodeled.
  if (at.has('remodel') && !['kitchen', 'bathroom', 'garage', 'wholehome'].some((k) => at.has(k)) && [...at.keys()].some((k) => THING.has(k) || k === 'electrician')) { at.set('redo', at.get('remodel')!); at.delete('remodel'); }
  // "New electrical in the kitchen": no outlet, no panel, but the wires of the room.
  if (at.has('elect') && at.has('new') && PLACES.some((k) => at.has(k)) && ![...at.keys()].some((k) => THING.has(k) && k !== 'wiring')) { put(at, 'rewire', at.get('elect')![0]); at.delete('wiring'); }
  if (at.has('level2') && ['build', 'more', 'make'].some((k) => at.has(k)) && ![...at.keys()].some((k) => THING.has(k))) at.set('addition', at.get('level2')!);
  if (at.has('update')) { const l = at.get('update')!; if (['kitchen', 'bathroom', 'garage'].some((k) => at.has(k)) && ![...at.keys()].some((k) => THING.has(k) || k === 'electrician' || k === 'plumber')) at.set('remodel', l); else for (const i of l) put(at, 'new', i); }
  // "Convert the tub to a shower" asks for a new thing, "convert the garage" for a remodel.
  if (at.has('convert') && !at.has('tub') && !at.has('stall') && ['bathroom', 'kitchen'].some((k) => at.has(k))) put(at, 'remodel', at.get('convert')![0]);
  else if (at.has('convert') && !['garage', 'room', 'basement', 'house'].some((k) => at.has(k))) { for (const i of at.get('convert')!) { put(at, 'new', i); put(at, 'swap', i); } at.delete('convert'); }
  // "Replace the toilet flapper" is a repair; "the tank cracked, I need a new toilet" is not: what stands closer to "new" counts.
  const near = (i: number, l: number[]) => Math.min(99, ...l.map((j) => Math.abs(i - j))), parts = C.filter((c) => c.part && at.has(c.k)).flatMap((c) => at.get(c.k)!), wholes = [...at].flatMap(([k, l]) => (THING.has(k) && !C.some((c) => c.k === k && c.part) ? l.filter((i) => !parts.includes(i)) : []));
  if (parts.length && at.has('new') && at.get('new')!.every((i) => near(i, parts) <= near(i, wholes))) { at.set('fix', at.get('new')!); at.delete('new'); at.delete('swap'); }
  const asks = new Set<string>(); for (const k of at.keys()) if (ACT[k]) for (const a of ACT[k].split(' ')) asks.add(a);
  // The words after "in the …", "next to the …", up to the first verb: 1 a place, 2 what it is for, 3 what stood there before.
  const what = words.map(() => 0); // 1: a thing or a place, 2: an action or a trouble
  for (const [k, l] of at) for (const i of l) what[i] = Math.max(what[i], ACT[k] ? 2 : 1);
  const isThing = (i: number) => [...at].some(([k, l]) => THING.has(k) && l.includes(i)), things1 = words.map((_, i) => what[i] === 1 && isThing(i));
  // «Хочу измельчитель», "need a water heater", "quiero un ventilador": a thing wished for, and no trouble named, is a new one.
  const wish = !asks.size && words.some((w, i) => WANT.test(w) && !OWN.test(words.slice(i + 1, i + 4).join(' ')) && things1.slice(i + 1, i + 5).includes(true));
  const zone: number[] = words.map(() => 0); let left = 0, met = false, below = false, kind = 1;
  words.forEach((w, i) => {
    const next = words[i + 1] ?? '';
    if (at.has('swap') && INSTEAD.test(w) && things1.slice(0, i).includes(true) && things1.slice(i + 1, i + 5).includes(true) && !(w === 'на' && WHERE.test(next)) && !at.get('breaker')?.some((j) => j > i)) { for (let j = 0; j < i; j++) if (things1[j]) zone[j] = 3; left = 0; return; }
    // «у меня» is nobody's place, «заменить бак на проточный» names the new thing after «на».
    if ((BEFORE.has(w) || FOR.test(w)) && !(inner.has(i) && /^(in|on)$/.test(w)) && !(w === 'на' && asks.has('new') && things1.slice(0, i).includes(true) && !WHERE.test(next)) && !(w === 'у' && /^(меня|нас|него|нее|них|мамы)$/.test(next))) { left = 4; met = false; kind = FOR.test(w) || (w === 'под' && !UNDER.test(next)) ? 2 : 1; below = kind === 1 && BELOW.test(w); return; }
    if (left && (what[i] === 2 || w === 'to' || (met && !what[i] && !STOP.has(w)))) left = 0;
    if (left && !(below && at.get('sink')?.includes(i))) zone[i] = kind; // under the sink it is a job of its own
    if (left) { left--; if (what[i]) met = true; }
  });
  const things = [...at.keys()].filter((k) => THING.has(k)), main = things.filter((k) => at.get(k)!.some((i) => !zone[i])), solid = main.length > 0;
  return { q, at, words, asks, half, solid, wish, far: words.map((_, i) => solid && zone[i] > 0), aside: new Set(solid ? things.filter((k) => !main.includes(k)) : []), place: new Set(solid ? things.filter((k) => at.get(k)!.every((i) => zone[i] === 1)) : []), use: new Set(solid ? things.filter((k) => at.get(k)!.every((i) => zone[i] === 2)) : []), main: solid ? main : things };
}, 300);

const TOPIC_HELPERS = new Set('town sos tank valve innards heatpart panelbox onebreaker techo gasline lightswitch roofer plumber electrician handyman mainsewer nohot dead more hookup build fix look inspect diagnose find spins clean hang assemble remove move hot longwait atbase wobble beeping under front old house whole room wall outside strong seal counter dedicated hardwired board smart screen new swap stuck problem burnt floor make redo bano living nearby full appliances vessel boiler trips cell dropped worn patch patched wallhole tankpart'.split(' '));
/** What a text is about: the everyday things and troubles it names ("faucet", "leak") in any of the three languages, and the
 *  stems of its other words. Two questions that say one thing in different words, or languages, share the topics (lib/similar.ts). */
export function topicsOf(text: string): { topics: string[]; words: string[] } {
  const { at, words } = hear(text), used = new Set<number>(); for (const l of at.values()) for (const i of l) used.add(i);
  const topics = [...at.keys()].filter((k) => !TOPIC_HELPERS.has(k)); if (at.has('new')) topics.push('new');
  return { topics, words: [...new Set(words.filter((w, i) => w.length > 1 && !STOP.has(w) && !used.has(i)).map(stem).filter((w) => w.length > 2))] };
}

// The names of the jobs are cut once and kept, and what each word typed says to them.
type Cut = { names: string[]; words: [string, string][]; group: [string, string][]; said: Map<string, number> };
const CUT = new WeakMap<Searchable, Cut>();
const list = (s: string) => [...new Set(norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)))].map((w): [string, string] => [w, stem(w)]);
const cutOf = (s: Searchable): Cut => { let c = CUT.get(s); if (!c) { c = { names: [s.name, s.ru, s.es].map(norm), words: list(`${s.name} ${s.es} ${s.ru}`), group: list(`${s.group} ${s.groupRu} ${s.groupEs}`), said: new Map() }; CUT.set(s, c); } return c; };
/** 3: the word stands in the job's name, 1: in the name of its group. */
const inName = (c: Cut, w: string, half: boolean) => {
  const key = half ? `${w}*` : w; let n = c.said.get(key);
  if (n === undefined) { const has = (l: [string, string][]) => l.some(([x, st]) => like(w, x, st) || (half && x.startsWith(w))); n = has(c.words) ? 3 : has(c.group) ? 1 : 0; if (c.said.size > 3000) c.said.clear(); c.said.set(key, n); }
  return n;
};

// A noise or a smell in a room names no job: "strange noise in the wall" is not the painting of that wall, «запах в ванной» no new
// bathroom. The page then shows the pros and "Describe the problem". (A floor or a stair that makes noise squeaks, see COMBO.)
const ONLY_WHERE = new Set('noise smells wall room house kitchen bathroom bano garage basement ceiling techo living nearby whole old worn problem find look diagnose sos when'.split(' '));
const SOUND = /^(sounds?|звук[а-я]*|sonidos?|шорох[а-я]*|шурш[а-я]*|скреб[а-я]*|scratching)$/;
const noThing = ({ at, words }: Heard) => (at.has('noise') || at.has('smells') || words.some((w) => SOUND.test(w))) && [...at.keys()].every((k) => ONLY_WHERE.has(k));

export function rankExact<S extends Searchable>(services: S[], query: string): Hit<S>[] {
  const heard = hear(query), { q, at, asks, aside, place, use, half, words, far, main, solid, wish } = heard; if (!q || NAMES.has(q) || noThing(heard)) return [];
  const bonus = new Map<string, number>(), about = new Map<string, Set<string>>(), firm = new Set<string>();
  const add = (id: string, n: number, keys: string[]) => { bonus.set(id, (bonus.get(id) ?? 0) + n); const a = about.get(id) ?? new Set(); for (const k of keys) a.add(k); about.set(id, a); };
  // A place says little beside a thing: "a tap in the kitchen" is no new kitchen.
  for (const c of C) if (at.has(c.k)) for (const id in c.s) { add(id, c.s[id] * (use.has(c.k) ? 0.6 : aside.has(c.k) || (solid && PLACE.has(c.k)) ? 0.3 : 1), [c.k]); if (c.s[id] && !PLACE.has(c.k) && !half.has(c.k)) firm.add(id); }
  for (const c of COMBO) if (named(at, c.need)) { const f = c.need.some((k) => place.has(k)) ? 0.5 : solid && !c.need.some((k) => THING.has(k)) && c.need.some((k) => PLACE.has(k)) ? 0.4 : 1; for (const id in c.s) { add(id, c.s[id] * f, c.need); if (!c.need.some((k) => half.has(k))) firm.add(id); } }
  const last = words.length - 1, seen = new Set<string>();
  const said = words.map((w, i) => ({ w, st: stem(w), far: far[i], half: i === last && !known(w), place: says(w).length > 0 && says(w).every((k) => PLACE.has(k)), weak: says(w).some((k) => ACT[k] || k === 'water' || k === 'house' || k === 'find' || k === 'smells' || k === 'sos') }))
    .filter((x) => x.w.length > 2 && !x.weak && !STOP.has(x.w) && !FILLER.has(x.w) && !FILLER.has(x.st) && !seen.has(x.st) && seen.add(x.st));
  const met = new Set<string>(); // words that stand in some job's name
  const hits = services.map((s): Hit<S> => {
    const c = cutOf(s); let sc = bonus.get(s.id) ?? 0, mine = sc > 0, sure = firm.has(s.id);
    if (c.names.includes(q)) return { s, score: sc + 30 };
    for (const x of said) { const n = inName(c, x.w, x.half); if (n) { met.add(x.w); sc += x.far ? 1 : n; mine = true; if (n > 1 && !x.place && !x.half) sure = true; } }
    if (!mine || sc <= 0) return { s, score: 0 };
    const does = DOES[s.id] ?? '*', n = does === '*' ? Number(asks.has('look')) : [...asks].filter((a) => (a === 'trouble' ? /fix|leak|clog|look/.test(does) : does.includes(a))).length, other = asks.size > 0 && does !== '*' && !n;
    const beside = main.some((k) => !about.get(s.id)?.has(k));
    // who asks for a new one wants no repair, whatever is wrong with the old one
    sc = (other ? sc * 0.4 : (sc + 3 * Math.min(n, 2) + (wish && does.includes('new') ? 3 : 0)) * (asks.has('new') && at.has('new') && does !== '*' && !does.includes('new') ? 0.75 : 1)) * (beside ? 0.8 : 1);
    return other || beside || !sure ? { s, score: sc, open: true } : { s, score: sc };
  }).filter((h) => h.score > 0).sort((a, b) => b.score - a.score);
  // An unknown word may change it all («выключатель с …»): then one bare thing is not enough to be sure.
  if (hits.length && hits[0].score < 9 && said.some((x) => x.w.length > 3 && !/\d/.test(x.w) && !met.has(x.w) && !known(x.w))) hits[0].open = true;
  return hits;
}

// Typos ("leek", "plumer", "toilit"): an unknown word is swapped for the closest word the search knows: one that sounds the
// same ("repiza", "bentana"), or has 1 wrong, missing, extra or swapped letter. Words of 5+ letters
// always; 4-letter words only when the words as typed find nothing, so "tree root" is not read as "roof".
export function dist(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let old: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], old[j - 2] + 1); low = Math.min(low, row[j]); }
    if (low > max) return max + 1; old = prev; prev = row;
  }
  return prev[b.length];
}
const sound = kept((w) => (/[а-я]/.test(w) ? w.replace(/[ьъ]/g, '').replace(/о/g, 'а').replace(/[еэы]/g, 'и').replace(/щ/g, 'ш')
  : w.replace(/ph/g, 'f').replace(/(^|[^cst])h/g, '$1').replace(/z|x|c(?=[ei])/g, 's').replace(/ck|qu?|c/g, 'k').replace(/v/g, 'b').replace(/g(?=[ei])/g, 'j').replace(/y/g, 'i')).replace(/(.)\1+/g, '$1'));
// Short typos the letter-distance rule leaves alone (a 4-letter word is fixed only when nothing else matched, so real
// words such as "well" or "gone" are never changed): the common ones, fixed also next to other words ("leek under sink").
const SHORT = new Map<string, string>([['leek', 'leak'], ['leeks', 'leaks'], ['sinc', 'sink'], ['wier', 'wire'], ['fuze', 'fuse'], ['watr', 'water'], ['lite', 'light'], ['dor', 'door'], ['rof', 'roof'], ['celing', 'ceiling']]);
const lead = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; }; // letters the two words start with in common
const SHOW = new Map<string, string[]>(), READ = new WeakSet<Searchable>(); // stem → the words to show: from the jobs' names, else the search's own
let CLOSE = new Map<string, [string, string][]>(); // by the first sound: stem and its sound
/** The known word an unknown one was meant to be, or ''. */
let closest = kept((_) => '');
const nearest = (w: string): string => {
  const st = stem(w), so = sound(st), list = CLOSE.get(so[0]) ?? [];
  // Another form of a known word ("instalar" next to "instalación") is no typo.
  if (SHOW.has(st) || SPOKEN.has(st) || list.some(([k]) => k[0] === st[0] && (begins(w, k) || (lead(st, k) >= 6 && Math.abs(st.length - k.length) >= 2)))) return '';
  let best = '', bd = 9;
  // It sounds the same, or one letter of the whole word is wrong, or one of a long stem (two from 8 letters on). A typo keeps
  // the first letter, or its sound: "couch" is a real word, not "touch"; "night light" stays as typed.
  for (const [k, sk] of list) {
    const long = Math.min(st.length, k.length), same = k[0] === st[0], d = so === sk && so.length > 3 ? 0.1 : Math.min(same && long > 5 ? dist(st, k, long > 7 ? 2 : 1) : 9, Math.min(so.length, sk.length) > 5 ? dist(so, sk, 1) + 0.5 : 9, same && SHOW.get(k)!.some((f) => dist(w, f, 1) < 2) ? 1 : 9);
    if (d < bd && d < (long > 7 ? 2.1 : 1.6)) { bd = d; best = k; }
  }
  return (SHOW.get(best) ?? ['']).reduce((a, b) => (dist(w, b, 9) < dist(w, a, 9) ? b : a));
};
/** The query with its typos fixed, or null when nothing was fixed (or the fixed words find no job). */
export function fixTypos<S extends Searchable>(services: S[], query: string): string | null {
  const words = norm(query).split(' ').filter(Boolean), odd = words.filter((w) => w.length > 2 && !/\d/.test(w) && (SHORT.has(w) || (w.length > 3 && !known(w)))); if (!odd.length) return null;
  if (services.some((s) => !READ.has(s))) {
    for (const s of services) if (!READ.has(s)) { READ.add(s); for (const w of norm(`${s.name} ${s.ru} ${s.es}`).split(' ')) { const st = stem(w); if (st.length > 3 && !STOP.has(w)) put(SHOW, st, w); } }
    for (const l of NEAR.values()) for (const t of l) if (t.st.length > 3 && !SHOW.has(t.st)) SHOW.set(t.st, [t.text]);
    CLOSE = new Map(); for (const k of SHOW.keys()) { const so = sound(k); put(CLOSE, so[0], [k, so]); } closest = kept(nearest);
  }
  const min = rankExact(services, query).length ? 5 : 4;
  const out = words.map((w) => (odd.includes(w) ? SHORT.get(w) ?? (w.length < min ? w : closest(w) || w) : w)), fixed = out.join(' ');
  return fixed !== words.join(' ') && rankExact(services, fixed).length ? fixed : null;
}
export function rank<S extends Searchable>(services: S[], query: string): Hit<S>[] {
  return rankExact(services, fixTypos(services, query) ?? query);
}

/** True when the top result is clearly the job (no need to ask "repair or replace?"). One word in common with a job's name
 *  ("garage", "fridge", "окно") is not enough, nor is a job that leaves a named thing unsaid: then the page asks what needs doing. */
export const confident = <S>(hits: Hit<S>[]) => hits.length > 0 && hits[0].score >= 6 && !hits[0].open && (hits.length === 1 || hits[0].score >= 1.6 * hits[1].score);
