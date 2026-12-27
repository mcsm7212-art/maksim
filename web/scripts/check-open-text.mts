// Checks the rules for texts that others read (lib/open-text.ts: rude words, phones, emails, street addresses; lib/clean-words.ts:
// the rude words) on many texts in three languages, and that the database has the same patterns, letter for letter
// (migration 0094: public.open_text, public.bad_text_plain). With PGHOST set it also asks the database and compares every answer.
// Run: node --experimental-strip-types scripts/check-open-text.mts   (from the web folder)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
// the site's files import each other without ".ts"
registerHooks({ resolve: (s, c, next) => { try { return next(s, c); } catch (e) { if (s.startsWith('.') && !/\.\w+$/.test(s)) return next(`${s}.ts`, c); throw e; } } });
const { ADDRESS_RULES, EMAIL_RULE, PHONE_RULES, THING_NO, UNSEEN, WIDE_SPACES, openProblems } = await import('../lib/open-text.ts');
const { PLAIN_NUMBER, RUDE_ANY, RUDE_START, RUDE_WORD, VALVES } = await import('../lib/clean-words.ts');

/** What people should be able to write: every one of these must pass. */
const FINE = [
  // numbers of a trade
  '200 amp panel, is it enough for an EV charger?', 'I need a 3-way switch in the hallway', 'Replaced a 50 gallon water heater in San Carlos', '100 amp to 200 amp upgrade, 42 circuits',
  'A 40 gal tank from 2009, 12 years old', '12 gauge wire on a 20 amp breaker', 'The furnace is 80000 BTU, the house is 1200 sq ft', 'Price was $1,200-1,500 for the whole job', '1200 square feet, 3 bedrooms, 2 baths',
  'It is a 20 minute drive from Belmont', '10 amps each way', '220 240 volts, 30 amp', 'pressure is 80 psi at the street', 'Model 2319456789, is the part still made?', 'Serial no. 6505550199 on the label',
  'part number 415-555-0199-B', 'Permit 2024 0155 200 was closed', 'Rheem model XE50T10H45U1', 'License 1098765 is on the page', 'CSLB #1098765', 'between 800 and 1200 dollars', '$450 550 1200 are the three quotes',
  '2 car garage, 4 wheel cart, 10 years ago', 'took 45 minutes both ways', 'The pipe is 3/4 inch, 60 feet long', '1928 house with knob and tube', 'We waited 3 weeks for the inspection', '2x4 and 2x6 studs, 16 inches on center',
  'Use a 1 1/2 inch slip joint', 'Set it to 120 degrees', '15 outlets on the second floor', '12 outlets near Main Street go dead', 'a street light on Elm St is out', 'Highway 101 exit Holly St is closed', 'I live near 5th Avenue in San Mateo',
  'We are in 94063, Redwood City', 'ZIP 94010', 'the 2022 code asks for GFCI here', 'Two leaks on Elm Street this week', '200 sheetrock screws each way', '300 feet from the road', 'photo 2024-12-24 10:30',
  'It cost 455 dollars', 'A 455 sq ft garage', '$455 for the part', 'We planted 10 large street trees', 'There are 20 old street lights here', '2022 model garage door drive belt', 'I paid 1500 cash way too much', '1950 ranch, 3 bedrooms',
  'Take Hwy 92 to Ralston Ave', 'Highway 101 exit 412 Holly St', 'I waited 200 days for the city', '1725 rpm motor drive', 'The 2019 code, page 210', '24 hour street parking', 'Install 10 switches along Main St', '4 GFCI outlets, 2 on each side', 'Modelo 6505550199', 'Модель 6505550199, есть запчасти?',
  // help lines
  'Smell gas? Leave and call PG&E at 1-800-743-5000', 'PG&E: 800-743-5000, or 911', '1 (800) 743-5000 is their free line', 'Call 811 two days before you dig', 'Call 911 first', '+1 800 743 5000',
  // trade words that look rude
  'The ball cock in the toilet tank is worn out', 'The sillcock drips', 'Close the stop cock first', 'gas cock behind the stove', 'pipe nipple 3/4', 'a sex bolt for the closet door', 'use a bastard file on the edge', 'flame retardant paint', 'a niggling drip in the shower', 'an old Matsushita fan', 'unisex bathroom', 'analog thermostat', 'assembly and class', 'Hello, my basin is cracked', 'The grape arbor',
  // Spanish
  '¿Cuánto cuesta cambiar un calentador de 50 galones?', 'La disputa con el vecino terminó', 'El técnico llega en 20 minutos', 'Vivo cerca de la calle Elm', 'Llame al 911 si huele a gas', 'Hace 3 años cambié la tubería', 'La cocina mide 200 pies cuadrados',
  // Russian
  'Нужно ослаблять гайку или нет?', 'Вы страхуете работу?', 'Мы страхуем каждую работу', 'Подстрахуй меня в пятницу', 'Какой герметик употреблять в ванной?', 'Хуже всего с горячей водой', 'Дублёр выключателя не нужен', 'Не надо усугублять протечку', 'Углублять траншею до 18 дюймов',
  'Щит на 200 ампер, 42 места', 'Котёл 2009 года, 12 лет', 'Стоит от 300 до 500 долларов', 'Дом 1928 года, проводка старая', 'Живу рядом с El Camino в Сан-Матео', 'Звоните 911, если пахнет газом', 'Сухие стены, рублёвая цена', 'Он дал скидку 10%', 'Психую из-за этой трубы', 'Оскорблять никого не надо',
  '', '   ',
];
FINE.push('A 3/4 brass street elbow leaks', '1/2 galvanized street 90', 'It is a 2 way street here', 'a 1 way street, park on the side', '3 phase street power', '14 mm hex drive', '10 mm drive socket', '15 clients drive here every week', '12 day road test',
  'Fixed 2 leaks on Main St', '2 leaks Main St San Mateo', '10 people drive to the site', 'I had 3 bids, 2 of them from Elm Street', 'the 2nd street light', '5 star court of reviews', '30 minute drive', '24 volt gear drive', '20 long drives', '4 lane road', '90 degree street elbow',
  '18v impact drive', 'Turn it 1 full circle', '12 inch terrace tiles', '6 new street trees', 'Call 5 pros on your street', '8 hours on the road', 'We have 2 stories and 1 long lane of pavers', '1 bath, 2 beds, court side', 'Нужно 2 крана на Main St', 'Vivo a 2 cuadras de Elm St');
const PHONE = [
  'Call me at 650-555-0199', '(650) 555-0199', '650.555.0199 after 5', '6505550199', '+1 650 555 0199', '1-650-555-0199', 'my number is 650 555 01 99', 'text 555-0199', 'llámame al 650 555 0199', 'Звоните 650 555 01 99', 'тел. 555-0199',
  '+52 55 1234 5678', '+7 916 123-45-67', 'WhatsApp +44 20 7946 0958', 'wa.me/16505550199', 'Moen 1225 or call 650/555/0199', '650 – 555 – 0199', 'model 5262, my cell 415 555 0134', 'tel:650-555-0199', 'Call or text (415)555-0134!', '650\u00a0555\u00a00199', '65\u200b0-555-0199', 'apart 650-555-0199', '+1 (650) 555-0199',
];
const EMAIL = ['write me: joe@example.com', 'joe.smith+site@mail.example.co.uk', 'Пишите на ivan@example.ru', 'JOE@EXAMPLE.COM'];
const ADDRESS = [
  '7 Elm Street', '7 Elm St, San Carlos', 'The leak is at 7 Elm Street', 'Please visit 42 Oak Drive', '15 Hamilton Court', '5 5th Ave', '9 El Cerrito Ave', '3 Laurel Ln', '12 Rolling Hill Road', '88 Oak Knoll Dr', '7B Elm Ave', 'Я живу на 7 Elm Street', 'Vivo en 42 Oak Drive', '1 Main St',
  '1234 Elm St', 'I live at 1234 Elm Street, San Mateo', '22 5th Ave', '500 Old County Rd, Belmont', '1500 Old Middlefield Way', '815 Hamilton Court', '1234 Arroyo Way', '1200 El Camino Real', '1200 S. El Camino Real', '500 Broadway, Redwood City', '3000 Alameda de las Pulgas',
  '1234B Elm Ave', '1234 1/2 Oak Grove Ave', '100 St Francis Way', '45 E 3rd Ave', '2500 calle Alvarado', 'come to 77 Park Blvd #4', 'Адрес 1234 Elm St, приезжайте', 'Vivo en 1234 Laurel Street', '200 amp panel at 1234 Elm St', '1234-1236 Elm St', '10 Martin Luther King Jr Blvd', '650 Elm Street Redwood City', '1234\u00a0Elm\u00a0St', "55 O'Neill Ave", '300 22nd St',
];
const WORDS = [
  'This is shit work', 'what the f*ck', 'sh1t happens', 'You are an asshole', 'stupid bitch', 'half ass job', 'es una mierda', 'pendejo', '¡Cabrón!', 'полное дерьмо', 'сука', 'Иди нахуй', 'похуй', 'Охуенная работа', 'блять', 'Бля, опять течёт', 'блядская труба', 'пиздец', 'заебал', 'говно, а не мастер', 'cock', 'pidor',
];

let bad = 0; const say = (s: string) => { bad++; console.log(s); };
const wanted: [string, string[]][] = [...FINE.map((t) => [t, []] as [string, string[]]), ...PHONE.map((t) => [t, ['phone']] as [string, string[]]), ...EMAIL.map((t) => [t, ['email']] as [string, string[]]),
  ...ADDRESS.map((t) => [t, ['address']] as [string, string[]]), ...WORDS.map((t) => [t, ['words']] as [string, string[]]), ['Fuck, call 650-555-0199 or joe@example.com, 1234 Elm St', ['words', 'phone', 'email', 'address']]];
for (const [t, want] of wanted) { const got = openProblems(t); if (got.join() !== want.join()) say(`JS  ${JSON.stringify(t)}: got ${got.join() || 'fine'}, want ${want.join() || 'fine'}`); }

// The database has the same lists, letter for letter.
const file = (n: string) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');
const PLAIN_FN = /create or replace function public\.bad_text_plain\([\s\S]*?\n\$\$;/; // (0103 and 0109 wrote the words again: the last text counts)
const sql = file('0094_safety').replace(PLAIN_FN, () => file('0109_after_the_review').match(PLAIN_FN)![0]);
const lists: [string, string][] = [['THING_NO', THING_NO], ['EMAIL', EMAIL_RULE], ['RUDE_ANY', RUDE_ANY], ['RUDE_WORD', RUDE_WORD], ['RUDE_START', RUDE_START], ['VALVES', VALVES], ['PLAIN_NUMBER', PLAIN_NUMBER], ['WIDE_SPACES', WIDE_SPACES], ['UNSEEN', UNSEEN],
  ...PHONE_RULES.map((r, i) => [`phone ${i + 1}`, r] as [string, string]), ...ADDRESS_RULES.map((r, i) => [`address ${i + 1}`, r] as [string, string])];
for (const [name, src] of lists) if (!sql.includes(`$r$${src}$r$`)) say(`the database does not have the pattern ${name}:\n  ${src}`);
const n = (sql.match(/\$r\$/g) ?? []).length / 2;
if (n !== lists.length) say(`the database has ${n} patterns, the site ${lists.length}`);

// With a database at hand: the same answer for every text.
if (process.env.PGHOST) {
  const lit = (s: string) => `'${s.replace(/'/g, "''")}'`; const texts = wanted.map(([t]) => t);
  const db = execFileSync('psql', ['-Atc', `select coalesce(public.open_text(t), '-') from unnest(array[${texts.map(lit).join(',')}]::text[]) with ordinality as x(t, n) order by n`], { encoding: 'utf8' }).split('\n').slice(0, texts.length);
  texts.forEach((t, i) => { const js = openProblems(t)[0] ?? '-'; if (db[i] !== js) say(`DB  ${JSON.stringify(t)}: database ${db[i]}, site ${js}`); });
}
console.log(bad ? `${bad} problem(s)` : `open texts: ${wanted.length} texts, ${lists.length} patterns agree${process.env.PGHOST ? ' (site and database)' : ''}`);
process.exit(bad ? 1 : 0);
