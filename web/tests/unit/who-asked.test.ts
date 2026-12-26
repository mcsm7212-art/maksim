// Words that ask for a person, not a job, and work nobody here does (lib/who-asked.ts). Run: npx tsx tests/unit/who-asked.test.ts
import { cityOf } from '../../lib/areas';
import { SERVICES } from '../../lib/catalog';
import { askedHref, nobodyFor, whoAsked } from '../../lib/who-asked';
let bad = 0; const ok = (what: string, good: boolean, got?: unknown) => { if (!good) { bad++; console.log('FAIL', what, got === undefined ? '' : JSON.stringify(got)); } };
const say = (q: string) => { const a = whoAsked(q); return a ? [a.trade ?? 'all', ...a.f, a.sort && `by ${a.sort}`, a.lang, a.loc && `@${a.loc}`].filter(Boolean).join(' ') : ''; };

// 1) A trade by its name, in any form, and the choices the words make.
const ASKS: [string, string][] = [
  ['plumber', 'plumbing'], ['Plumbers', 'plumbing'], ['plumbing', 'plumbing'], ['best plumber near me', 'plumbing by near'], ['a good plumber in San Mateo', 'plumbing @San Mateo'], ['plumbing company', 'plumbing co'], ['plumbing contractor', 'plumbing'], ['licensed plumber', 'plumbing lic'],
  ['cheap plumber', 'plumbing by price'], ['emergency plumber', 'plumbing by soon'], ['24/7 plumber', 'plumbing by soon'], ['plumber today', 'plumbing today'], ['russian speaking plumber', 'plumbing Russian'], ['plumber 94401', 'plumbing @94401'], ['plumer', 'plumbing'],
  ['electrician', 'electrical'], ['I need an electrician', 'electrical'], ['electrical', 'electrical'], ['electrical services', 'electrical'], ['electritian', 'electrical'], ['independent electrician', 'electrical solo'], ['electrician sf', 'electrical @San Francisco'], ['electrical contractor', 'electrical'],
  ['handyman', 'handyman'], ['handy man', 'handyman'], ['handymen near me', 'handyman by near'], ['contractor', 'construction'], ['general contractor', 'construction'], ['builders', 'construction'], ['construction company', 'construction co'],
  ['сантехник', 'plumbing'], ['Сантехники', 'plumbing'], ['нужен сантехник', 'plumbing'], ['лучший сантехник рядом', 'plumbing by near'], ['San Mateo', 'all @San Mateo'], ['94010', 'all @94010'], ['хороший сантехник в Сан-Матео', 'plumbing @San Mateo'], ['сантехник недорого', 'plumbing by price'], ['дешёвый сантехник', 'plumbing by price'], ['срочно сантехник', 'plumbing by soon'],
  ['сантехник на завтра', 'plumbing tomorrow'], ['частный сантехник', 'plumbing solo'], ['сантехническая компания', 'plumbing co'], ['сантехник с лицензией', 'plumbing lic'], ['русскоговорящий сантехник', 'plumbing Russian'], ['ближайший сантехник', 'plumbing by near'], ['пламбер', 'plumbing'], ['вызвать сантехника на дом', 'plumbing'],
  ['электрик', 'electrical'], ['електрик', 'electrical'], ['электрика', 'electrical'], ['найти электрика в Окленде', 'electrical @Oakland'], ['лучших электриков', 'electrical'], ['сколько стоит электрик', 'electrical by price'], ['мастер на все руки', 'handyman'], ['муж на час', 'handyman'], ['хендимен', 'handyman'], ['хэндимен', 'handyman'],
  ['строители', 'construction'], ['подрядчик', 'construction'], ['контрактор', 'construction'], ['строительная компания', 'construction co'],
  ['plomero', 'plumbing'], ['plomeros cerca de mí', 'plumbing by near'], ['plomero barato', 'plumbing by price'], ['plomero de emergencia', 'plumbing by soon'], ['necesito un plomero', 'plumbing'], ['el mejor plomero en San José', 'plumbing @San Jose'], ['fontanero', 'plumbing'], ['empresa de plomería', 'plumbing co'], ['plomero con licencia', 'plumbing lic'], ['plomero que hable español', 'plumbing Spanish'],
  ['electricista', 'electrical'], ['electricistas independientes', 'electrical solo'], ['cuánto cobra un electricista', 'electrical by price'], ['manitas', 'handyman'], ['mil usos', 'handyman'], ['contratista', 'construction'], ['constructora', 'construction'],
  // Nobody's trade is named: everybody.
  ['лучшие мастера', 'all'], ['pros near me', 'all by near'], ['компании', 'all co'], ['частники', 'all solo'], ['técnicos', 'all'], ['поиск мастера', 'all'], ['поиск специалиста', 'all'], ['поиск сантехника', 'plumbing'],
];
for (const [q, a] of ASKS) ok(`"${q}" asks for [${a}]`, say(q) === a, say(q));

// 2) A job, a name or an unknown word: not a list of a trade.
for (const q of ['', 'leaking faucet', 'течёт кран', 'faucet', 'plumber Max', 'сантехник Максим', 'Alpha Plumbing', 'Bravo Rooter', 'Test Valley Electric', 'electrician outlet', 'сантехник поменять кран', 'plomero para cambiar grifo', 'no electricity', 'нет электричества', 'no hay electricidad', 'electric car charger',
  'today', 'cheap', 'срочно', 'ремонт', 'repair', 'работа', 'house', 'дом', 'private', 'Rita Test Electric LLC', 'the', 'Handy Andy', 'Jose', 'Garcia Construction', 'new construction plumbing', 'water company', 'electrician school', 'plumbing jobs hiring salary']) ok(`"${q}" is no list of a trade`, say(q) === '', say(q));
for (const s of SERVICES) for (const n of [s.name, s.ru, s.es]) ok(`the job "${n}" is not read as a trade`, whoAsked(n) === null, say(n));

// 3) The address.
ok('an address with every choice', askedHref(whoAsked('срочно частный электрик с лицензией в Сан-Хосе')!) === '/search?trade=electrical&new=1&f=solo%2Clic&sort=soon&loc=San+Jose', askedHref(whoAsked('срочно частный электрик с лицензией в Сан-Хосе')!));
ok('the place from the box stays', askedHref(whoAsked('plumber')!, { loc: 'Belmont' }) === '/search?trade=plumbing&new=1&loc=Belmont');

// 4) Work nobody here does, and the jobs beside it that are done.
for (const q of ['fridge not cooling', 'refrigerator repair', 'washer broken', 'washing machine won\'t spin', 'dryer not heating', 'fix my oven', 'dishwasher not working', 'microwave broken', 'холодильник не морозит', 'стиралка не крутит', 'ремонт стиральной машины', 'сломалась посудомойка', 'духовка не греет', 'refrigerador no enfría', 'lavadora no centrifuga', 'reparar secadora', 'estufa descompuesta',
  'air conditioner', 'AC not cooling', 'A/C repair', 'furnace', 'heat pump', 'hvac', 'кондиционер', 'печка не греет', 'отопление', 'aire acondicionado', 'calefacción', 'garage door', 'garage door opener', 'garage door broken', 'гаражные ворота', 'гараж дор', 'puerta del garaje', 'house cleaning', 'cleaning lady', 'cleaning service', 'maid', 'уборка', 'уборка квартиры', 'клининг', 'limpieza de casa',
  'pest control', 'mice', 'тараканы', 'cucarachas', 'lawn', 'gardener', 'tree removal', 'садовник', 'jardinero', 'movers', 'переезд', 'mudanza', 'батарея холодная', 'батареи не греют', 'radiator not heating', 'батарея шумит', 'батарея стучит', 'вентиль на батарее', 'el radiador no calienta', 'solar panels', 'locked out', 'security cameras', 'камеры наблюдения']) ok(`nobody here for "${q}"`, nobodyFor(q));
for (const q of ['dishwasher leaking', 'install dishwasher', 'washing machine hookup', 'подключить стиральную машину', 'посудомойка течёт', 'instalar lavavajillas', 'dryer outlet', 'fridge water line', 'connect gas stove', 'подключить газовую плиту', 'hvac filter', 'smart thermostat', 'garage conversion', 'гараж', 'outlet in the garage', 'drain cleaning', 'gutter cleaning', 'pressure washing', 'прочистка канализации', 'чистка водостоков', 'limpieza de canaletas',
  'water heater not working', 'нет горячей воды', 'бойлер не греет', 'calentador no calienta', 'garden hose faucet', 'landscape lighting', 'hot tub wiring', 'locksmith', 'video doorbell', 'sewer camera', 'smoke alarm', 'faucet broken', 'сломался кран', 'grifo roto', 'door lock', 'плитка на кухне', 'поменять плитку', 'washer leaking', 'moving an outlet', 'mirror', 'plants', 'refrigerator circuit', 'стиральная машина не сливает', 'dishwasher won\'t drain', 'fence', 'tile repair', 'починить плитку', 'air in pipes', 'acrylic tub', 'place', 'factory', 'батарея течёт', 'radiator leaking', 'поменять батарейку в датчике дыма']) ok(`"${q}" has its pros`, !nobodyFor(q));
for (const s of SERVICES) for (const n of [s.name, s.ru, s.es]) ok(`the job "${n}" has its pros`, !nobodyFor(n));

// 5) A city in Russian letters.
for (const [t, c] of [['Сан-Матео', 'San Mateo'], ['в Окленде', 'Oakland'], ['сан франциско', 'San Francisco'], ['Южный Сан-Франциско', 'South San Francisco'], ['Маунтин-Вью', 'Mountain View'], ['Редвуд Сити', 'Redwood City'], ['San José', 'San Jose'], ['South San Francisco', 'South San Francisco'], ['сантехник', null], ['', null]] as [string, string | null][]) ok(`"${t}" is ${c}`, cityOf(t) === c, cityOf(t));
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
