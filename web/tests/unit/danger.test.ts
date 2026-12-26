// The danger warnings (lib/danger.ts): a gas leak, fire or shock, water spreading. A gas smell warns also when it is typed in a
// hurry; planned gas work and words that only look alike do not. Run: npx tsx tests/unit/danger.test.ts
import { dangerOf, floodDanger, gasDanger, gasPlanned, worstDanger } from '../../lib/danger';
let bad = 0; const ok = (what: string, good: boolean, got?: unknown) => { if (!good) { bad++; console.log('FAIL', what, got === undefined ? '' : JSON.stringify(got)); } };

// 1) A gas leak, in the words people type: right, with mistakes, in another order, with words between.
const GAS = [
  // Russian
  'пахнет газом', 'пахнит газом', 'пахнит газам', 'газом пахнит', 'газам пахнет', 'пахнед газом', 'пахнет гасом', 'похнет газом', 'пахнут газом трубы', 'пахнет газами', 'пахнет газ', 'пахнет сильно газом', 'на кухне пахнет как будто газом', 'пахнет, кажется, газом', 'газом сильно пахнет',
  'попахивает газом', 'припахивает газом', 'воняет газом', 'воняит газом', 'ваняет газом', 'газом воняит на кухне', 'завоняло газом', 'запахло газом', 'пахло газом вчера', 'начало пахнуть газом', 'прёт газом', 'несёт газом', 'из духовки несет газом', 'тянет газом с кухни', 'разит газом',
  'запах газа', 'запох газа', 'запохом газа', 'из-за запаха газа', 'странный запах газа в подъезде', 'запах природного газа', 'чувствую запах газа', 'чуствую газ', 'утечка газа', 'утичка газа', 'утечька газа', 'утека газа', 'утечку газа', 'с утечкой газа', 'газовая утечка', 'протечка газа', 'утечка в газовой трубе', 'найти утечку на газовой трубе',
  'газ течёт', 'газ тичет', 'течёт газ', 'газ выходит из трубы', 'газ травит', 'газ травет', 'газ шипит', 'газ утекает', 'газ утикает', 'просачивается газ', 'газовый кран течёт', 'течёт газовый шланг', 'газовая труба лопнула', 'повредили газовую трубу', 'газовая плита воняет', 'странный запах у газовой плиты', 'тухлыми яйцами пахнет', 'гнилыми яйцами воняет', 'pahnet gazom', 'utechka gaza',
  // English
  'I smell gas', 'smel gas', 'gas smel', 'i smeel gas', 'semll gas', 'i smell gaz', 'smelling gas', 'smeling gas in the garage', 'smelt gas last night', 'smells like gass', 'smells strongly of gas', 'smells really bad like gas', 'smells a bit like gas', 'smell a little gas', 'kitchen stinks of gas', 'it reeks of gas', 'gas odor', 'gas oder in basement', 'odor of gas', 'faint odr of gas', 'gas stove smells', 'gas dryer smells weird',
  'gas leak', 'gas leek', 'gas leack', 'gas laek', 'gaz leak', 'gass leaking', 'gas leeking', 'gas-leak', 'gasline leaking', 'gas line leaking', 'leaking gas', 'leaky gas valve', 'leak in the gas line', 'gas is escaping', 'gas is coming out of the pipe', 'gas hissing', 'house full of gas', 'hit a gas line while digging', 'burst gas pipe', 'the gas pipe is broken', 'smells like rotten eggs', 'roten eggs smell', 'rotting egg smell', 'propane leak', 'i smell propain',
  // Spanish
  'huele a gas', 'huele gas', 'uele a gas', 'guele a gas', 'huela a gas', 'hule a gas', 'huele ha gas', 'huele a gaz', 'huele al gas', 'huele mucho a gas', 'huele la cocina a gas', 'huele como a gas', 'huele raro como gas', 'me huele a gas', 'huelo gas', 'huelo a gas', 'empezó a oler a gas', 'olía a gas anoche', 'apesta a gas', 'olor a gas', 'olor a gaz', 'holor a gas', 'olor gas', 'olor de gas', 'olor muy fuerte a gas', 'olor raro en la cocina a gas',
  'fuga de gas', 'fuga gas', 'fuga del gas', 'fugas de gas', 'fuja de gas', 'fuga d gas', 'fuga de gaz', 'escape de gas', 'escape gas', 'escapes de gas', 'se sale el gas', 'el gas se sale', 'sale gas de la estufa', 'tira gas la estufa', 'fuga en la tubería de gas', 'arreglar tubo de gas que tiene fuga', 'se reventó el tubo de gas', 'manguera de gas rota', 'huele a huevo podrido', 'la estufa de gas huele mal',
];
for (const q of GAS) ok(`"${q}" is a gas leak`, dangerOf(q) === 'gas', dangerOf(q));

// 2) Planned gas work, a smell or a leak said not to be there, and words that only look alike.
const CALM = [
  // English
  'gas line for a stove', 'small gas grill hookup', 'smal gas stove', 'sell my gas stove', 'order a gas range', 'install gas dryer', 'gas line installation cost', 'move the gas line', 'cap off a gas line', 'gas pressure test', 'gas leak test', 'seismic gas valve', 'gas water heater leaking water', 'gas water heater leaking', 'leaking gas water heater',
  'hot water smells like rotten eggs', 'smell from the drain', 'smells like sewer gas', 'gas heater smells musty', 'gasoline smell in the garage', 'gas station', 'gazebo assembly', 'gaz grill assembly', 'no gas smell', "I don't smell gas", 'cant smel gas', 'not a gas leak', 'no gas leak', 'it no longer smells like gas', 'install gas leak detector', 'new gas leek detector', 'gas detector chirping',
  'gas stove and a leaking faucet', 'leak under the sink next to the gas meter', 'gas fireplace not working', 'gas stove not working', 'smart lock smells new', 'leek soup',
  // Russian
  'подключить газовую плиту', 'газовая плита не зажигается', 'провести газ к плите', 'перенести газовую трубу', 'замена газового шланга', 'газон', 'постелить газон', 'запах газонной травы', 'пахнет газоном', 'газонокосилка', 'газобетон', 'газета', 'газовая колонка течёт водой', 'течёт газовая колонка', 'газовая колонка течёт', 'газовый котёл течёт',
  'не пахнет газом', 'не пахнит газом', 'газом не пахнет', 'пахнет не газом', 'больше не воняет газом', 'нет запаха газа', 'без запаха газа', 'запаха газа нет', 'не чувствую запаха газа', 'не чуствую газ', 'утечки газа нет', 'газ не идёт', 'нет газа', 'заглушить газ', 'отключить газ', 'газовый счётчик', 'датчик утечки газа установить', 'купить датчик протечки газа', 'опрессовка газовой трубы',
  'пахнет сыростью', 'воняет канализацией', 'запах из раковины', 'утечка воды', 'течёт кран', 'уточка в ванной', 'газовая плита пахнет краской', 'протечка у газона', 'вода пахнет тухлыми яйцами', 'пахнет в туалете, вызвать мастера',
  // Spanish
  'instalar línea de gas', 'línea de gas para la estufa', 'conectar estufa de gas', 'cambiar manguera de gas', 'manguera de hule para gas', 'cortar el gas', 'medidor de gas', 'estufa de gas no prende', 'calentador de gas tira agua', 'calentador de gas gotea', 'fuga de agua en el calentador de gas', 'no huele a gas', 'ya no huele a gas', 'no guele a gas', 'no hay olor a gas', 'no hay fuga de gas', 'sin olor a gas', 'no sale gas de la estufa',
  'huele a drenaje', 'huele a caño', 'huele a gasolina', 'instalar detector de fuga de gas', 'prueba de fuga de gas', 'gasfitero', 'huella en el piso', 'gastos de gas', 'línea de gas y fuga de agua', 'el agua huele a huevo podrido', 'tubo de escape',
];
for (const q of CALM) ok(`"${q}" is no gas leak`, !gasDanger(q), dangerOf(q));
ok('enough phrases of both kinds', GAS.length >= 60 && CALM.length >= 60, [GAS.length, CALM.length]);
// Half a word is no leak yet: the search box reads every letter as it is typed.
for (const whole of ['small gas grill', 'gazebo', 'газонокосилка', 'gas line for a stove', 'подключить газовую плиту', 'conectar estufa de gas']) for (let n = 1; n <= whole.length; n++) ok(`"${whole.slice(0, n)}" on the way to "${whole}"`, !gasDanger(whole.slice(0, n)));

// 3) Fire or shock, and water spreading: the gas words must not change them.
for (const q of ['sparks from the outlet', 'outlet is hot', 'burning smell from the panel', 'smells like burning plastic', 'gas stove smells like burning plastic', 'smoke from the light switch', 'water in the outlet', 'wet outlet', 'i got shocked by the switch',
  'розетка искрит', 'искрит щиток', 'пахнет гарью', 'пахнет горелым', 'газовая плита пахнет гарью', 'вода попала в розетку', 'розетка горячая', 'бьёт током', 'из розетки идёт дым',
  'el enchufe echa chispas', 'huele a quemado', 'huele a quemado la estufa de gas', 'sale humo del enchufe', 'enchufe mojado', 'se quemó el contacto', 'me dio toques']) ok(`"${q}" is fire or shock`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of ['burst pipe', 'pipe burst in the garage', 'basement is flooding', 'water everywhere in the kitchen', 'water pouring from the ceiling', 'прорвало трубу', 'лопнула труба', 'потоп в ванной', 'соседи заливают', 'хлещет вода', 'se reventó la tubería', 'se inundó la cocina', 'agua por todos lados', 'tubo roto']) ok(`"${q}" is water spreading`, dangerOf(q) === 'flood', dangerOf(q));
for (const q of ['', '  ', 'leaking faucet', 'dripping tap', 'clogged toilet', 'outlet replacement', 'install ceiling fan', 'smoke detector beeping', 'replace smoke detector', 'floodlight install', 'spark plug', 'light bulb burned out', 'water heater leaking', 'smart outlet near the sink',
  'течёт кран', 'забился унитаз', 'замена розетки', 'поставить датчик дыма', 'перегорела лампочка', 'не горит люстра', 'горит свет', 'мойка высокого давления', 'влагозащищённая розетка', 'нет света', 'течь под раковиной',
  'gotea la llave', 'cambiar enchufe', 'instalar lámpara', 'foco fundido', 'detector de humo', 'baño tapado', 'fuga debajo del fregadero', 'instalar ventilador de techo']) ok(`"${q}" is no danger`, dangerOf(q) === null, dangerOf(q));
ok('a broken gas pipe is no water emergency', worstDanger('лопнула газовая труба') === 'gas' && worstDanger('se reventó el tubo de gas') === 'gas');
ok('gas comes before fire, fire before water', worstDanger('розетка искрит', 'пахнет газом') === 'gas' && worstDanger('burst pipe', 'sparks from the outlet') === 'elec' && worstDanger(null, undefined, 'burst pipe') === 'flood' && worstDanger(null) === null);
ok('the water rule alone', floodDanger('burst pipe') && !floodDanger('flood light'));

// 4) A list that begins with the gas-leak job (/search) warns too, unless the words name planned gas work, a bill or a machine that
// only does not start.
for (const q of ['gas', 'gas problem', 'something with the gas', 'gas in the house', 'проблема с газом', 'газ на кухне', 'что-то с газом', 'gas en la casa', 'problema con el gas']) ok(`"${q}" names no planned work`, !gasPlanned(q));
for (const q of ['gas meter', 'gas bill', 'gas pressure test', 'annual gas safety check', 'turn gas back on', 'gas fireplace repair', 'gas plumber', 'gas permit', 'gas stove not working', 'no gas', 'new gas pipe', 'cost of a gas line',
  'проверка газового оборудования', 'заглушить газ', 'включить газ', 'мастер по газу', 'газовщик', 'нет газа', 'газовая плита не зажигается', 'поставить газовый счётчик', 'сколько стоит провести газ', 'газовая колонка течёт', 'газовый котёл течёт',
  'revisar gas', 'inspección de gas', 'cerrar el gas', 'tanque de gas', 'técnico de gas', 'no hay gas', 'estufa de gas no prende', 'precio de línea de gas']) ok(`"${q}" is planned work`, gasPlanned(q));
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
