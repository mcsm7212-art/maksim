// The danger warnings (lib/danger.ts): a gas leak, fire or shock, water spreading. A gas smell warns also when it is typed in a
// hurry; planned gas work and words that only look alike do not. Run: npx tsx tests/unit/danger.test.ts
import { readFileSync } from 'node:fs';
import { dangerOf, floodDanger, gasDanger, gasDenied, gasPlanned, worstDanger } from '../../lib/danger';
import { nobodyFor } from '../../lib/who-asked';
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
// 5) The second look: the forms (a request to several pros, a question, a call back, a booking) know a leak only by its words, there
// is no list of jobs to lean on. More ways to say it, other gases, carbon monoxide, a pipe that was hit.
for (const q of [
  'подтекает газ', 'газ подтекает', 'газ сифонит', 'сифонит газ', 'газ свистит', 'газовый шланг шипит', 'газовый баллон шипит', 'труба газовая шипит', 'вентиль газовый пропускает', 'кран газовый травит', 'шипит труба газовая', 'плита травит',
  'запх газа', 'газ!!! пахнет', 'пахнет чем-то вроде газа', 'пахнет как-то газом', 'чем то газовым пахнет', 'газовый запах на кухне', 'газ запах', 'газ утечка', 'вонь газа', 'пахне газом', 'витік газу', 'пахнет пропаном', 'запах пропана', 'утечка пропана',
  'запах серы на кухне', 'пахнет серой', 'сернистый запах', 'газ не перекрывается', 'не закрывается газовый кран и пахнет', 'задели газовую трубу экскаватором', 'просверлил газовую трубу', 'сломали газовую трубу',
  'угарный газ в доме', 'угарный газ от котла', 'датчик CO пищит', 'ночью два раза срабатывал датчик угарного газа',
  'cut the gas pipe by accident', 'accidentally cut the gas line', 'gas line got hit', 'gas line was cut', 'nail in gas line', 'leaking propane tank', 'gas valve on stove leaks when open', 'gas line behind the stove is leaking', 'gas hose behind the dryer leaks',
  'my stove leaks', 'smell-gas', 'smells gassy in here', 'smells like eggs near the furnace', 'gas wont shut off', 'gas everywhere', 'lots of gas in the kitchen', 'carbon monoxide leak', 'carbon monoxide in the house', 'furnace leaking carbon monoxide', 'high co levels',
  'co2 alarm going off', 'the CO detector is showing 60 ppm',
  'huele agas', 'olor agas', 'fuga degas', 'gas fuga', 'siento gas en la cocina', 'la estufa tiene una fuga', 'estufa tirando gas', 'hay gas en la casa y huele fuerte', 'huele a azufre en la cocina', 'detector de CO pitando', 'suena el detector de CO',
  'alarma de CO sonando', 'monóxido de carbono en la casa', 'fuga de monóxido',
]) ok(`"${q}" is a gas leak (second look)`, dangerOf(q) === 'gas', dangerOf(q));
for (const q of [
  // gas of another kind, water that smells, burnt food, a leak that is repaired, a company named "Co"
  'sewer gas smell in bathroom', 'sewer gas in the house', 'ac gas leak', 'refrigerant gas leak in ac', 'fuga de gas del aire acondicionado', 'fuga de gas refrigerante', 'утечка газа из кондиционера', 'кондиционер утечка фреона',
  'smells like sulfur only hot water', 'hot water smells like eggs', 'вода пахнет серой', 'от горячей воды запах серы', 'газовая плита пахнет горелым маслом', 'gas stove smells like burnt food', 'gas leak was fixed, now patch the wall', 'утечку газа устранили',
  'smith and co leak detection', 'abc plumbing co leak repair', 'high co plumbing', 'co 80202',
  // planned work and questions
  'need someone to cut the gas line to old stove', 'cut and cap gas line', 'gas valve replacement, toilet leaks', 'gas meter near leaking pipe', 'pipe near the gas meter leaks water', 'stove hood leaking grease', 'water leaking behind stove', 'fuga de agua en la cocina',
  'carbon monoxide detector in the house', 'no carbon monoxide in the house', 'датчик на угарный газ в доме', 'no sale gas', 'no siento gas', 'газ не поступает', 'шланг газовый купить', 'кран газовый поменять', 'серая плитка', 'проверьте газ, протечки воды и розетки',
]) ok(`"${q}" is no danger (second look)`, dangerOf(q) === null, dangerOf(q));
// Notes as people write them in the forms: many words about gas, water and wires, and no danger now.
for (const q of [
  'The gas line is already there behind the stove. Please bring a new flex hose, the old range goes to the garage.',
  'Gas stove, 4 burners. The hood above it is broken and the kitchen sink leaks a little under the cabinet.',
  'Our CO detector is 10 years old, we want new ones, hardwired with battery backup.',
  'Toilet runs all night. The overflow tube may be too low, I already changed the flapper.',
  'The power line to the shed goes under the lawn, we want a second outlet there.',
  'La estufa de gas ya está comprada, solo hay que conectarla. La llave de gas está detrás.',
  'Se cayó la puerta del garaje de los rieles, hay que ajustarla.',
  'Нужно перенести газовую трубу на другую стену, метра два, и закрыть старый вывод.',
  'Вода из горячего крана идёт слабо, а холодная хорошо. Дом старый.',
  'Телевизионный кабель висит на стене, хочется спрятать его в канал.',
]) ok(`a calm note: "${q}"`, dangerOf(q) === null, dangerOf(q));
// A wire that fell, a shock, water that spreads.
for (const q of ['power line down in yard', 'downed power line', 'fallen power line in the backyard', 'провод упал во двор', 'оборвался провод на улице', 'после ветра упал провод со столба', 'se cayó un cable de luz', 'me dio un toque la lavadora', 'me da calambre la lavadora']) ok(`"${q}" is fire or shock (second look)`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of ['run power line down to the shed', 'install power line down the driveway', 'порвался кабель интернета', 'провод антенны оборвался', 'провод от звонка оборвался', 'se cayó el cable del internet', 'кабель-канал упал']) ok(`"${q}" is no fallen power line`, dangerOf(q) === null, dangerOf(q));
for (const q of ['water heater burst', 'toilet overflowing wont stop', 'sink is overflowing', 'sale agua a chorros', 'se me inundó la casa', 'el techo está chorreando agua', 'cae agua del techo', 'вода по всему полу', 'вся кухня в воде', 'течёт с потолка', 'с потолка бежит вода']) ok(`"${q}" is water spreading (second look)`, dangerOf(q) === 'flood', dangerOf(q));
for (const q of ['luz de inundación', 'instalar reflector de inundación', 'tub overflow drain cover', 'overflow valve', 'вода везде слабая', 'горячая вода по всей квартире еле тёплая', 'ржавая вода везде', 'roof leaking', 'gotera en el techo', 'крыша течёт']) ok(`"${q}" is no flood`, dangerOf(q) === null, dangerOf(q));
for (const q of ['gas hose', 'gas appliances', 'gas guy', 'gas man', 'gas to kitchen island', 'gas safety', 'need gas', 'gas para la cocina', 'quiero gas en la cocina', 'trabajos de gas', 'no sale gas', 'газовые работы', 'подвод газа', 'газовик', 'газ в дом', 'газ в гараж', 'нужен газ', 'газовый шланг', 'fuga de gas refrigerante',
  // water that smells of eggs or sulfur is the water: the search page shows no gas warning over it either
  'tap water smells like rotten eggs', 'вода пахнет тухлыми яйцами', 'el agua huele a huevo podrido', 'от горячей воды запах серы']) ok(`"${q}" is planned work (second look)`, gasPlanned(q));
for (const q of ['gas help', 'gas emergency', 'need help with gas', 'ayuda con el gas', 'газ в доме', 'газ на кухне', 'с газом что-то не так', 'rotten egg smell', 'запах тухлых яиц на кухне', 'huele a azufre']) ok(`"${q}" is not called planned`, !gasPlanned(q));
// Wiring and water in the words people use and with their mistakes: smoke out of a wall, a burning smell "of something", a shock, a pipe that tore.
for (const q of [
  'outlet is sparkin', 'smokin outlet', 'burnin smell from outlet', 'panel is buzzing and hot', 'outlet burnt', 'i got a shock from the faucet', 'got a shock when i touched the washer', 'i got electrocuted', 'outlet zapped me', 'live wire hanging from ceiling', 'exposed live wires in garage',
  'smoke coming from the wall', 'water dripping from the ceiling light', 'huele quemado', 'guele a quemado', 'sale humo de la pared', 'el breaker echa humo', 'da toques la regadera', 'me electrocuté con el apagador', 'cables pelados con corriente',
  'разетка искрит', 'заискрила розетка', 'праводка искрит', 'пахнет чем-то горелым', 'пахнит горелым', 'воняет горелым', 'пахнет палёной проводкой', 'запах жжёной проводки', 'дым из стены', 'из стены идёт дым', 'шнур плавится', 'тройник дымит', 'коротит проводка',
  'щиток гудит и греется', 'оголённый провод под напряжением', 'током бьёт', 'ударяет током', 'током шибануло',
]) ok(`"${q}" is fire or shock (third look)`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of [
  'busted pipe', 'pipe bursted', 'my pipe just busted', 'basement is floding', 'toilet wont stop overflowing', 'toilet over flowing', 'water comming through ceiling', 'water coming thru the ceiling', 'water main broke', 'water shooting out of pipe',
  'se rebentó la tubería', 'tubo quebrado', 'se quebró la tubería', 'fuga grande de agua', 'sale mucha agua de la pared', 'inundasion en la cocina',
  'сорвало кран', 'вырвало кран', 'порвало трубу', 'порвало шланг стиральной машины', 'лопнул шланг', 'лопнула батарея', 'лопнул бойлер', 'кран сорвало', 'топим соседей', 'залили соседей снизу', 'вода фонтаном', 'фонтан воды из трубы', 'вода бьёт из трубы', 'вода льётся из стены',
]) ok(`"${q}" is water spreading (third look)`, dangerOf(q) === 'flood', dangerOf(q));
for (const q of [
  'smoke detector on the ceiling', 'clean cigarette smoke from the walls', 'remove smoke stains from ceiling', 'burnt out light bulb', 'switch out burned light bulb', 'water resistant light in shower', 'water heater light blinking', 'shock absorber', 'bug zapper installation', 'busted garage door', 'phone line busted',
  'overflow drain cover', 'water main replacement', 'wires hanging from ceiling need new light', 'dar toques de pintura', 'quitar manchas de humo del techo', 'detector de humo y breaker nuevo', 'lavado con chorro de agua a presión', 'cables sueltos del internet', 'tubo de cortina quebrado', 'se quebró el vidrio',
  'не пахнет горелым', 'горит лампочка на бойлере', 'зарядка горит красным', 'греющий кабель не греется', 'вентилятор оторвался', 'порвался шланг пылесоса', 'порвался душевой шланг', 'оторвалась трубка домофона', 'водосточную трубу сорвало ветром', 'вывести дымовую трубу из стены', 'дымоход почистить',
  'узо для защиты от удара током', 'вода течёт тонкой струёй', 'сделать фонтан во дворе', 'соседи не топят', 'у нас плохо топят', 'сорвал резьбу крана', 'треснула плитка', 'провод торчит из стены', 'тянет холодом из розетки',
]) ok(`"${q}" is no danger (third look)`, dangerOf(q) === null, dangerOf(q));
// Smoke out of a machine of the house, a burnt outlet: the three languages say the same.
for (const [en, es, ru] of [
  ['my dryer is smoking', 'mi secadora echa humo', 'сушилка дымит'], ['smoke from the washing machine', 'sale humo de la lavadora', 'дым из стиральной машины'], ['water heater is smoking', 'el calentador de agua echa humo', 'водонагреватель дымит'],
  ['smoke coming out of my ac', 'sale humo del aire acondicionado', 'из кондиционера идёт дым'], ['electric panel smoking', 'panel eléctrico echando humo', 'щиток дымит'], ['smoke from the electric meter', 'medidor de luz echando humo', 'дым из счётчика'],
  ['outlet smoking', 'enchufe humeando', 'дымится розетка'], ['melted outlet', 'contacto derretido', 'розетка расплавилась'], ['breaker is burnt', 'breaker quemado', 'сгорел автомат'], ['burnt outlet', 'enchufe quemado', 'сгорела розетка'],
  ['outlet has burn marks', 'marcas de quemado en el enchufe', 'розетка почернела'], ['smoke in the house', 'hay humo en la casa', 'дым в доме'],
]) for (const q of [en, es, ru]) ok(`"${q}" is fire or shock (machines)`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of [
  'wildfire smoke coming from the vents', 'fireplace smoke coming out of the vents', 'smoke in the house from fireplace', 'smoke test for the sewer line', 'replace furnace filter wildfire smoke', 'install range hood for smoke', 'water heater and outlet', 'water heater leaking', 'heater not heating', 'black outlet covers',
  'instalar enchufe para campana de humo', 'extractor de humo del techo', 'chimenea echa humo', 'instalar enchufe para el calentador de agua caliente', 'panel solar', 'fusible quemado', 'extensión de la casa', 'detector de humo y calentador',
  'камин дымит', 'котёл и дымоход', 'дым сигарет из потолка', 'сгорела лампочка', 'перегорел предохранитель', 'почернел потолок от плесени', 'водонагреватель протекает', 'сушилка не дымит, просто не греет', 'вентилятор в ванную поставить',
]) ok(`"${q}" is no fire (machines)`, dangerOf(q) !== 'elec', dangerOf(q));

// Under that warning the search says that nobody here repairs such a machine ("No pros for this here yet"); a water heater and an outlet have their pros.
for (const q of ['my dryer is smoking', 'mi secadora echa humo', 'сушилка дымит', 'fridge is smoking', 'el refrigerador echa humo', 'холодильник дымит', 'washing machine smoking', 'sale humo de la lavadora', 'дым из стиральной машины', 'из стиралки идёт дым', 'плита дымит', 'horno echa humo']) ok(`nobody here for "${q}"`, nobodyFor(q));
for (const q of ['water heater is smoking', 'el calentador echa humo', 'бойлер дымит', 'outlet smoking', 'enchufe humeando', 'розетка дымит', 'датчик дыма на кухне у плиты', 'estufa con campana de humo', 'вытяжка, чтобы дым от плиты уходил']) ok(`"${q}" has its pros`, !nobodyFor(q));

// A broken gas pipe is gas, however it is written: "close the main water valve" would be the wrong advice.
for (const q of ['gas pipe busted', 'gas pipe bursted', 'busted gas pipe', 'the gas line brust', 'gas hose burst', 'se rebentó el tubo de gas', 'se rebentó la tubería de gas', 'reventó la manguera del gas', 'лопнула газовая труба', 'прорвало газовую трубу', 'сорвало газовый шланг', 'gaz lik']) ok(`"${q}" is gas, not water`, dangerOf(q) === 'gas', dangerOf(q));
for (const q of ['replace gas pipe after flood', 'new gas line to prevent flooding', 'труба для газа']) ok(`"${q}" is no water spreading`, dangerOf(q) !== 'flood', dangerOf(q));
// A fire in a machine or in the house, said the other way round, with "'s", with what it is about ("after cleaning").
for (const q of [
  'fire in my dryer', "my dryer's smoking", 'smoke coming from dryer after cleaning', 'my dryer caught fire', 'fridge catching fire', 'fire behind the washing machine', 'flames coming out of the furnace', 'house is on fire', 'kitchen fire: fire in the kitchen', 'oven is on fire', 'grease fire on the stove', 'the wall is burning',
  'se está quemando la lavadora', 'mi lavadora se está incendiando', 'la secadora agarró fuego', 'fuego en la secadora', 'se incendió el refrigerador', 'se está quemando la casa', 'hay fuego en la cocina', 'incendio en el garaje', 'huele a cable', 'huele a chamuscado',
  'горит холодильник', 'загорелась стиральная машина', 'горит микроволновка', 'холодильник горит', 'у меня загорелся бойлер', 'сушилка загорелась', 'пожар', 'пожар на кухне', 'горит дом', 'мы горим', 'загорелась кухня',
]) ok(`"${q}" is fire`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of [
  'clean smoke from the dryer vent', 'paint the wall after smoke damage', 'smoke stains on the ceiling above the stove', 'prevent fire from dryer lint', 'fire damage repair kitchen', 'rebuild the garage after a fire', 'no flame in my furnace', 'furnace flame goes out', 'fire rated door for the garage', 'install fire pit on the deck', 'wood burning stove installation', 'my room is burning hot', 'burner on the stove does not light',
  'se quemó el motor de la lavadora', 'se quemó el refrigerador, no enfría', 'el calentador no arde', 'reparar la cocina después del incendio', 'huele a quemado la comida', 'chimenea nueva',
  'на холодильнике горит лампочка', 'горит индикатор на стиральной машине', 'обогреватель не горит', 'не горит бойлер', 'котёл горит, но не греет', 'ремонт после пожара', 'пожарная лестница', 'в доме горит свет', 'на посудомойке горит ошибка', 'не горит конфорка',
]) ok(`"${q}" is no fire`, dangerOf(q) !== 'elec', dangerOf(q));
// Water from above, a broken pipe; and what is only spoken of after a flood.
for (const q of ['broken pipe', 'broken water pipe in the wall', 'burst pip', 'water dripping from ceiling', 'ceiling is leaking water badly', 'water leaking through the ceiling', 'gotea agua del techo', 'está entrando agua por el techo', 'вода капает с потолка', 'с потолка капает вода']) ok(`"${q}" is water`, dangerOf(q) === 'flood', dangerOf(q));
for (const q of ['paint after flood', 'french drain to stop flooding', 'pintar después de la inundación', 'ремонт после потопа', 'сушка после затопления', 'broken drain pipe', 'broken sprinkler head', 'сломанная трубка', 'ceiling fan is leaking oil']) ok(`"${q}" is no water spreading`, dangerOf(q) !== 'flood', dangerOf(q));
// Said not to be there: the job these words lead to (a gas leak) does not bring the warning back (app/search/page.tsx).
for (const q of ["I don't smell gas", 'no huele a gas', 'нет запаха газа', 'газом не пахнет', 'запаха газа нет', 'no gas smell', 'not a gas leak', 'no hay fuga de gas', 'утечки газа нет']) ok(`"${q}" says there is none`, gasDenied(q) && dangerOf(q) !== 'gas', dangerOf(q));
for (const q of ['gas problem', 'проблема с газом', 'gas', 'problema con el gas', 'I smell gas', 'пахнет газом']) ok(`"${q}" does not say so`, !gasDenied(q));
// A detector beside a machine is a job of the electricians, a burning machine is nobody's here.
for (const q of ['smoke detector above stove', 'smoke alarm near dryer', 'smoke detector by washing machine', 'detector de humo cerca de la estufa', 'датчик дыма над плитой', 'carbon monoxide detector near the dryer']) ok(`"${q}" has its pros`, !nobodyFor(q) && dangerOf(q) === null, [nobodyFor(q), dangerOf(q)]);
for (const q of ['fire in my dryer', "my dryer's smoking", 'my fridge is on fire', 'se está quemando la lavadora', 'горит холодильник', 'загорелась стиральная машина']) ok(`nobody here for "${q}"`, nobodyFor(q));

// The second reviewer's last part: natural gas and propane, leaks denied, machines and ovens that burn, windows that burst.
for (const q of ['I hit a natural gas line while digging', 'propane pipe burst', 'broken propane pipe', 'the propane hose burst', 'natural gas pipe is damaged', 'propane line was hit', 'screw went into the natural gas line', 'propane tank ruptured', 'se reventó la manguera de propano', 'лопнула труба с газом', 'сорвало шланг с пропаном']) ok(`"${q}" is gas`, dangerOf(q) === 'gas', dangerOf(q));
for (const q of ['gas line is not leaking', "my stove isn't leaking gas", 'stove is not leaking gas', 'the gas pipe never leaks', 'the dryer does not leak gas']) ok(`"${q}" says there is no leak`, dangerOf(q) !== 'gas' && gasDenied(q), dangerOf(q));
for (const q of ["gas line doesn't stop leaking", 'the stove is not leaking but I smell gas', 'not only leaking gas but hissing', 'gas line leaking not only at the valve']) ok(`"${q}" is a leak all the same`, dangerOf(q) === 'gas', dangerOf(q));
for (const q of [
  'my dryer is burning', 'my washing machine is burning', 'my dryer just caught on fire', 'my electric oven is smoking', 'smoke coming out of the oven', 'the stove is smoking', 'toaster caught fire', 'outlet caught on fire', 'my dryer is burning help',
  'el horno eléctrico está echando humo', 'sale humo del horno', 'la estufa echa humo', 'загорелась духовка', 'дым из электрической духовки', 'духовка дымит', 'у меня загорелась плита', 'дым от плиты',
]) ok(`"${q}" is fire`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of [
  'my dryer is burning clothes', 'the dryer is burning too much electricity', 'heater burning out', 'oven smokes when baking', 'oven burning food on one side', 'smoke from the oven after cooking bacon', 'oven hood vent smoke', 'wood stove smoking', 'stove burner replacement', 'oven is not smoking',
  'el horno echa humo cuando cocino', 'horno de leña echa humo', 'limpiar el humo de la estufa', 'cocina nueva', 'духовка дымит когда готовлю', 'дым от еды на плите', 'духовка не дымит', 'плита горит, но не греет', 'вытяжка над плитой', 'установить плиту',
]) ok(`"${q}" is no fire`, dangerOf(q) !== 'elec', dangerOf(q));
for (const q of ['se reventó la ventana', 'se reventó el resorte del garaje', 'se me reventó una llanta', 'la ventana del baño se reventó', 'se reventó el vidrio de la puerta']) ok(`"${q}" is no water spreading`, dangerOf(q) === null, dangerOf(q));
for (const q of ['se reventó un tubo', 'se me reventó la tubería', 'la tubería del baño se reventó', 'se reventó la llave del agua', 'reventó el calentador', 'se nos reventó anoche la manguera de la lavadora', 'se reventó el tinaco', 'se reventó']) ok(`"${q}" is water`, dangerOf(q) === 'flood', dangerOf(q));

// Whatever it is that burns: the words of fire themselves say it.
for (const q of [
  'tv is smoking', 'my laptop battery is smoking', 'fire on the balcony', 'trash can fire: fire in the trash can', 'la tele está echando humo', 'дымит чайник', 'телевизор задымился и дымит', 'air fryer on fire', 'christmas tree on fire', 'candle set curtains on fire', 'tv caught fire', 'laptop battery on fire', 'my sofa is in flames', 'flames in oven', 'fire in the microwave', 'tree fell on power line', 'tree branch touching the power lines',
  'incendio en mi horno', 'hay fuego en el horno', 'la freidora se está quemando', 'se incendió la tele', 'las cortinas agarraron fuego', 'hay un incendio', 'mi casa huele a humo', 'humo en el cuarto de lavado', 'un árbol cayó sobre los cables de luz',
  'загорелся телевизор', 'загорелась вытяжка', 'горит балкон', 'горит чайник', 'вспыхнула занавеска', 'дым в подъезде', 'в квартире пахнет дымом', 'дерево упало на провода',
]) ok(`"${q}" is fire`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of [
  'sprinkler on fire line leaks', 'phone line in the house', 'battery for smoke detector', 'повесить телевизор над камином', 'repair wall after stove caught fire', 'can a dryer catch fire', 'so it does not catch fire', 'fire table for the patio', 'house caught fire last year, rebuild kitchen', 'no flames in oven', 'yellow flame in oven', 'trim a tree near the power line', 'install a fire place',
  'reparar cocina después de que se incendió', 'evitar que se incendie la secadora', 'se está quemando la comida', 'quitar olor a humo de la casa', 'no hay fuego en la estufa', 'olor a humo de cigarro', 'podar un árbol',
  'загорелся индикатор на котле', 'загорелась ошибка на посудомойке', 'загорелась красная лампочка', 'ремонт кухни после того, как загорелась вытяжка', 'убрать запах дыма', 'пахнет дымом от камина', 'не загорелась конфорка', 'телевизор повесить', 'спилить дерево у забора',
]) ok(`"${q}" is no fire`, dangerOf(q) !== 'elec', dangerOf(q));

// Said in other words (the second reviewer's last look): a fire is a fire whatever else the sentence says, and one that is over is a job.
for (const q of ['se reventó el tanque de gas', 'se reventó el tanque de propano', 'explotó el tanque de gas', 'se rompió el cilindro de gas', 'el tanque de gas está roto', 'лопнул газовый баллон', 'порвался газовый шланг', 'взорвался газовый баллон', 'взрыв газа на кухне', 'взорвалась газовая колонка', 'propane tank exploded', 'gas cylinder ruptured', 'gas explosion in the garage', 'explotó el calentador de gas', 'explosión de gas en la cocina', 'reventaron los tanques de gas']) ok(`"${q}" is gas`, dangerOf(q) === 'gas', dangerOf(q));
for (const q of [
  'flames coming out of my oven', 'flames shooting out of the stove', 'my couch is on fire what can I do', 'battery is on fire what can I do', "my air fryer is on fire and I can't turn it off", 'my kitchen is on fire after using the oven', "I don't know what to do my house is on fire",
  'smoke coming out of my laptop', 'smoke coming from the TV', 'smoke coming from the battery', "my oven is smoking and I'm not cooking anything", 'the oven is smoking even when I am not cooking', 'there is a fire in the kitchen', 'help fire', "the dryer won't stop smoking", 'my dryer started to catch fire', 'after I turned it on it caught fire',
  'smoke is filling the kitchen', 'There was a small fire at the outlet, it is out now but the wall is black and hot', 'Hi, my dryer started smoking today and now it does not turn on. Can you come?', 'dishwasher smoke', 'smoke detector going off and I see smoke', 'smoke alarm going off and there is smoke in the hall', 'battery pack burning', 'laptop battery swelling and smoking', 'light bulb smoking', 'smoke out the back of the fridge', 'wall is hot and smoking', 'dryer vent fire', 'heater blowing smoke', 'furnace is blowing black smoke', 'e-bike battery exploded and is burning', 'theres a fire', 'I see flames', "fire won't go out", 'chimney fire', 'smoke is coming from under the car in the garage', 'the light fixture is smoking', 'something is burning in the wall', 'my house is burning down', 'coffee maker is smoking', 'smoke pouring out of the furnace',
  'se quema la casa', 'Hola, mi secadora empezó a echar humo hoy, ¿puede venir?', 'se prendió la estufa y no se apaga el fuego', 'se prendió el aceite de la sartén', 'la sartén se prendió', 'arde la cocina', 'se me prendió la cortina', 'sale humo de la televisión', 'sale humo de la computadora', 'mi carro se está incendiando en el garaje', 'mi sofá está en llamas qué hago', 'sale humo del horno y no estoy cocinando', 'hay llamas saliendo del horno', 'ayuda fuego', 'el refrigerador echa humo', 'se prendió fuego la cortina', 'la pared está humeando',
  'в квартире дым', 'в стене что-то горит', 'Стиральная машина задымилась во время стирки', 'горит масло на плите', 'горит мусорка', 'валит дым', 'валит чёрный дым', 'сильный дым', 'полно дыма на кухне', 'не могу потушить огонь', 'дымит духовка', 'сильно дымит духовка', 'дымит газовая плита', 'дымится духовка', 'духовка дымит, хотя ничего не готовлю', 'из телевизора идёт дым', 'дым из ноутбука', 'у нас пожар', 'горит диван', 'квартира в огне', 'из духовки вырывается пламя', "I can't use the outlet without smoke coming out", "can't turn the oven on without smoke coming out", 'не могу включить чайник без дыма', 'дым идёт от стены', 'загорелась ёлка', 'задымился чайник',
]) ok(`"${q}" is fire`, dangerOf(q) === 'elec', dangerOf(q));
for (const q of [
  'dryer caught fire last week and needs repair', 'repair after microwave caught fire', 'replace wiring after electrical fire', 'replace outlet after it caught fire', 'oven is burning pizza', 'oven is burning cookies', 'we had a small kitchen fire, need to repaint', 'last month my dryer caught fire, need a new vent', 'repair drywall damaged by fire',
  'fire', 'smoke', 'smoke det', 'firepl', 'no fire in the fireplace', 'there was a fire in the kitchen, need new cabinets', 'exhaust fan to get smoke out of the bathroom', 'range hood does not pull smoke', 'Dryer takes two cycles to dry, vent may be clogged and I am afraid of a fire', 'Our house burned down in 2017 and we are rebuilding, need rough plumbing', 'my new oven smokes the first time', 'electric fireplace flame effect not working', 'smoke from neighbors bbq comes in the window', 'stop cigarette smoke coming through outlets', 'smoke detector goes off when I cook', 'fire sprinkler head broken', 'low flame on burner', 'fire extinguisher install', 'fire wall in garage', 'fire blocking in the attic', 'fire ants in the yard', 'fire clearance around the house', 'smoke detector chirping in the hallway', 'install a smoke alarm in the kitchen', 'range hood does not pull the smoke out of the kitchen', 'smoke smell in walls from the previous owner', 'neighbor smokes and it comes into my apartment', 'hardwired smoke detectors for the bedrooms', 'проводные детекторы дыма поставить в спальнях', 'chimney sweep', 'wood stove smoking', 'grill smoking', 'can my dryer catch fire',
  'yellow flame from the burner', 'pilot light goes out', 'clean smoke stains off the ceiling', 'light the fire in the living room fireplace', 'air filter for wildfire smoke', 'fire rated door', 'candle wax on the carpet', 'heater not burning', 'oven does not smoke anymore', 'burning fuel oil heater conversion',
  'se incendió la secadora la semana pasada', 'reparar la cocina después del incendio', 'daños por fuego en la pared', 'humo', 'fuego en la chimenea', 'ventilador para sacar el humo del baño', 'La secadora tarda mucho, tengo miedo de un incendio', 'Se prendió la luz de error en el lavaplatos', 'la estufa echa humo cuando frío', 'el foco se prendió', 'se prendió la luz', 'la flama del quemador es amarilla', 'la casa se quemó el año pasado', 'instalar detector de humo', 'extractor de humo para la cocina', 'el horno echa humo porque cocino pollo', 'alarma contra incendios', 'la chimenea echa humo', 'para que no se incendie la casa', 'puerta contra fuego', 'el fuego de la estufa está bajo', 'mi vecino fuma y entra el humo', 'pintar la pared manchada de humo',
  'на прошлой неделе загорелась духовка, нужна новая', 'после пожара покрасить стены', 'установить датчик дыма', 'дым', 'огонь', 'горит', 'на щитке что-то горит красным', 'вентилятор, чтобы вытягивал дым из кухни', 'Сушилка плохо сушит, боюсь пожара, почистите вентканал', 'На котле загорелась красная лампочка', 'дымит камин', 'дымит дымоход', 'первый раз включил духовку, дымит', 'горит ошибка e1 на котле', 'огонь в камине', 'вытяжка не вытягивает дым', 'дымчатое стекло', 'пламя маленькое', 'пожарная сигнализация', 'дымоход почистить', 'камин дымит', 'духовка дымит, когда жарю мясо', 'дым от соседей', 'чтобы не загорелась проводка', 'горит лампочка на бойлере', 'загорелась ошибка на котле', 'пламя на плите жёлтое', 'не дымит, но не греет', 'противопожарная дверь', 'печка дымит', 'был пожар, нужно заменить окно',
]) ok(`"${q}" is no fire`, dangerOf(q) !== 'elec', dangerOf(q));

// Two thousand sentences more (danger-more.json), by what each must say: burning machines, smoking hoods, burst gas appliances, fires that are
// out, fires that are only feared, food, chimneys, cigarettes. After a change of the rules read every sentence that comes out differently.
const MORE = JSON.parse(readFileSync(new URL('./danger-more.json', import.meta.url), 'utf8')) as Record<string, string[]>;
for (const [want, list] of Object.entries(MORE)) for (const q of list) ok(`"${q}" says ${want}`, String(dangerOf(q)) === want, dangerOf(q));

// Long texts stay quick: the box reads the words at every letter.
for (const bit of ['труб', 'замыкание', 'дым', 'лопнул', 'smoke', 'fire ', 'my dryer ', 'smoke from ', 'last week ', 'if the ', 'hace dos ', 'despues de ', 'после ', 'дымит ', 'из-за ', 'not in it ', 'tree on the ', 'arbol en los ', 'загорелся ', 'пахнет дымом ', 'hay fuego en ', 'huele a humo ', 'se reventó ', 'llave ', 'the oven is ', 'духовка ', 'дым из ', 'natural gas ', 'not leaking ', 'clean ', 'fire in my ', 'fire ', 'house is ', 'se esta quemando ', 'лампочка ', 'горит ', 'холодильник ', 'smoke from the dryer ', 'heater is ', 'humo de la secadora ', 'secadora con ', 'сушилка ', 'дым из котла ', 'розетка сгорел ', 'smoke from ', 'humo de ', 'дым из ', 'труба ', 'проводка ', 'пахнет ', 'gas line ', 'gas ', 'smell ', 'запах ', 'газовая труба ', 'провод ', 'agua ', 'fuga ', 'вода ', 'my dryer all of a sudden ', 'smokes ', 'gives off ', 'dryer gives ', 'empezó a ', 'echando ', 'secadora echa ', 'campana ', 'humo de la campana ', 'вытяжка ', 'дымиться ', 'начал гореть ', 'caught fire but ', 'fire it ', 'put out ', 'we put ', 'fire is ', 'apagamos el ', 'se incendió y ', 'потушили ', 'пожар ', 'горела и ', 'gas heater ', 'exploded ', 'explosion in ', 'лопнул газовый ', 'лопнул ', 'газовый котел ', 'reventó ', 'tanque de gas ', 'what if ', 'worried my ', 'if my dryer ', 'can we ', 'hood ', 'oven. ', 'smoke. oven ', 'no pudimos ', 'не можем ']) { const t = bit.repeat(Math.ceil(4000 / bit.length)).slice(0, 4000); const from = performance.now(); worstDanger(t); const ms = performance.now() - from; ok(`4,000 letters of "${bit.trim()}" are read quickly`, ms < 250, Math.round(ms)); }
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
