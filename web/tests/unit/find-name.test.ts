// Finding a pro or a company by name (lib/find-name.ts), and the names suggested while a client types (lib/find-typing.ts).
// Run: npx tsx tests/unit/find-name.test.ts
import { nameFit } from '../../lib/find-name';
import { askWords, namesFor, onEnter, pageWords, placeSaid, typingFit, wordsBefore, type Found } from '../../lib/find-typing';

let bad = 0; const ok = (what: string, x: boolean, more: unknown = '') => { if (!x) { bad++; console.log('FAIL', what, more); } };
// 1) A typed name and a name on the site: other letters, another spelling, a short form, a slip.
const SHOULD: [string, string][] = [['Максим', 'Maksim'], ['Максим', 'Maxim'], ['максим', 'Maksym'], ['Алексей', 'Alexey'], ['Сергей', 'Sergei'], ['Дмитрий', 'Dmitriy'], ['Юрий', 'Iurii'], ['Евгений', 'Yevgeniy'], ['Щербаков', 'Shcherbakov'], ['Хаким', 'Khakim'],
  ['Карлос', 'Carlos'], ['Оксана', 'Oxana'], ['Филипп', 'Philip'], ['Хосе', 'Jose'], ['Хуан', 'Juan'], ['Nuñez', 'Nunez'], ['jose pena', 'José Peña 9b0dn'], ['maks', 'Maksim'], ['Segrey', 'Sergey'], ['Alexy', 'Alexey'], ['Джон', 'John'], ['mike', 'Michael Rivera'], ['Саша', 'Alexander Kim'],
  ['Макса', 'Max Solo'], ['Макс Соло', 'Max Solo'], ['Том', 'Tom Tech'], ['сантехник Максим', 'Maksim Petrov'], ['plumber max', 'Max Solo'], ['peninsula pipe', 'Peninsula Pipe Co'], ['smith and sons', 'Smith & Sons LLC'], ['harbor', 'Test Harbor Plumbing'], ['alpha', 'Alpha Plumbing']];
// Another person's name, or the words of a job: nobody.
const NOT: [string, string][] = [['Marina', 'Karina'], ['Ivan', 'Evan'], ['Carlos', 'Carla'], ['Oleg', 'Olga'], ['Алексей', 'Alexander'], ['Pavel', 'Paul'], ['pipe', 'Peninsula Pipe Co'], ['water heater', 'Walter Smith'], ['plumbing', 'Bay Test Plumbing'], ['сантехник', 'Bay Test Plumbing'],
  ['faucet', 'Fausto Lopez'], ['течёт кран', 'Max Solo'], ['clogged toilet', 'Tom Tech'], ['light', 'Light Electric'], ['company', 'Peninsula Pipe Co'], ['outlet', 'Otto Lee'], ['drain', 'Drew Lane']];
for (const [a, b] of SHOULD) ok(`"${a}" finds ${b}`, nameFit(a, [b]) > 0);
for (const [a, b] of NOT) ok(`"${a}" does not find ${b}`, !nameFit(a, [b]) && !typingFit(a, [b]));
ok('the whole name is told from a part of it', nameFit('tom tech', ['Tom Tech']) === 4 && nameFit('Alpha Plumbing', ['Alpha Plumbing']) === 4 && nameFit('tom', ['Tom Tech']) === 3 && nameFit('jose pena', ['José Peña 9b0dn']) === 3);

// 2) Letter by letter: once a name is found it stays found until it is typed to the end.
for (const n of ['Max Solo', 'Tom Tech', 'Tara Techtest', 'Bay Test Plumbing', 'Test Harbor Plumbing', 'Alpha Plumbing', 'José Peña', 'Francisco Lopez', 'Patricia Diaz', 'Grace Lee', 'Vincent Tran', 'Christopher Hall', 'Yevgeny Popov', 'Joaquin Vega', 'Sean Murphy', "O'Brien Plumbing", 'Smith & Sons LLC', "Nick's Fix-It Shop"]) {
  let was = false; for (let i = 3; i <= n.length; i++) { const f = typingFit(n.slice(0, i), [n]) > 0; ok(`${n} stays at "${n.slice(0, i)}"`, f || !was); was = f; }
  ok(`${n} is found when typed whole`, was);
}
ok('Russian letters, the second word just begun', typingFit('макс с', ['Max Solo']) === 1 && typingFit('том те', ['Tom Tech']) === 1 && typingFit('макс т', ['Max Solo']) === 0);
ok('the same word is not counted twice', !typingFit('tom t', ['Tom Solo']) && !typingFit('max m', ['Max Solo']));
ok('a trade word just begun finds nobody', !typingFit('plu', ['Alpha Plumbing']) && !typingFit('electr', ['Test Valley Electric']) && !typingFit('pl', ['Alpha Plumbing']));

// 3) When the server is asked.
const asks: [string, string | null][] = [['', null], ['ma', null], ['max', 'max'], [' Max  ', 'max'], ['max s', null], ['Max So', 'max so'], ['Том', 'том'], ['яна', 'яна'], ['Nick’s Fix-It', 'nick’s fix it'], ['my kitchen faucet is leaking', 'my kitchen faucet is leaking'], ['my old kitchen faucet is leaking', null], ['x'.repeat(81), null], ['...', null], ['911', '911']];
for (const [q, a] of asks) ok(`asks for "${q}"`, askWords(q) === a, askWords(q));
ok('a half-typed last word', wordsBefore('max so') === 'max' && wordsBefore('max sol') === null && wordsBefore('max') === null && wordsBefore('bay test pl') === 'bay test');

// 4) Whom the box shows, from people and companies like those in the test database.
const who = (kind: 'pro' | 'co', name: string, firm: string | null = null): Found => ({ kind, slug: name.toLowerCase().replace(/\W+/g, '-'), name, trade: 'plumbing', custom: null, firm, area: '', fresh: false, paused: false, fit: 0 });
const ALL = [who('co', 'Test Harbor Plumbing'), who('co', 'Alpha Plumbing'), who('co', 'Test Valley Electric'), who('pro', 'Bay Test Plumbing'), who('pro', 'José Peña 9b0dn'), who('pro', 'Max Solo'), who('pro', 'Nick Solo', "Nick's Fix-It Shop"), who('pro', 'Rita Persontest', 'Rita Test Electric LLC'),
  who('pro', 'Tara Techtest', 'Test Harbor Plumbing'), who('pro', 'Theo Techtest', 'Test Harbor Plumbing'), who('pro', 'Toby Techtest', 'Test Harbor Plumbing'), who('pro', 'Tom Tech'), who('pro', 'Tom Techtest', 'Test Valley Electric')];
const shown = (q: string) => namesFor(q, ALL).map((n) => n.name).join(', ');
const lists: [string, string][] = [['max', 'Max Solo'], ['Max Solo', 'Max Solo'], ['tom tech', 'Tom Tech, Tom Techtest'], ['tom te', 'Tom Tech, Tom Techtest'], ['jose pena', 'José Peña 9b0dn'], ['bay test plumbing', 'Bay Test Plumbing'], ['alpha plumbing', 'Alpha Plumbing'], ['nick fix', 'Nick Solo'], ["nick's fix", 'Nick Solo'],
  // The company is one line; its technicians come by their own names, with nobody else of the team.
  ['harbor', 'Test Harbor Plumbing'], ['test harbor plumbing', 'Test Harbor Plumbing'], ['tara techtest', 'Tara Techtest'], ['theo', 'Theo Techtest'],
  ['plumber', ''], ['кран', ''], ['electr', ''], ['leaking faucet', '']];
for (const [q, l] of lists) ok(`"${q}" shows [${l}]`, shown(q) === l, shown(q));
ok('four at most', namesFor('jose', Array.from({ length: 9 }, (_, i) => who('pro', `Jose Test${i}`))).length === 4);
ok('the whole name before a longer one', namesFor('jose li', [who('pro', 'Jose Lima'), who('pro', 'Jose Li')])[0].name === 'Jose Li');

// 5) Enter: a name opens its page (or the results with the names on top), a job its job.
const enter = (q: string, names = namesFor(q, ALL)) => { const to = onEnter(q, null, names); return to === null ? `words ${pageWords(q, names)}` : typeof to === 'string' ? `job ${to}` : `page ${to.name}`; };
for (const n of ['Max Solo', 'Tom Tech', 'Bay Test Plumbing', 'Test Harbor Plumbing', 'Alpha Plumbing', 'Tara Techtest', 'Test Valley Electric', "Nick's Fix-It Shop"]) ok(`Enter opens ${n}`, enter(n) === `page ${ALL.find((x) => x.name === n || x.firm === n)!.name}`, enter(n));
const keys: [string, string][] = [['leaking faucet', 'job faucet-replacement'], ['broken faucet', 'job faucet-replacement'], ['течёт кран', 'job faucet-replacement'], ['кран', 'job faucet-replacement'], ['clogged toilet', 'job clogged-toilet'],
  // A trade opens its whole list and work nobody here does gets an honest answer: both on the results page (lib/who-asked.ts).
  ['plumber', 'words plumber'], ['сантехник', 'words сантехник'], ['cheap plumber near me', 'words cheap plumber near me'], ['electrician', 'words electrician'], ['dishwasher not working', 'words dishwasher not working'], ['install dishwasher', 'job dishwasher-installation'],
  ['large painting', 'job pictures-mirrors-and-art-hanging'], ['large painting job', 'job paint-touch-up-one-wall-or-room'], ['large painting projects', 'job paint-touch-up-one-wall-or-room'], ['large painting contractor', 'job paint-touch-up-one-wall-or-room'],
  ['jose pena', 'words jose pena'], ['max', 'words max'], ['plumber max', 'words plumber max'], ['сантехник максим', 'words сантехник максим'], ['max so', 'words max'], ['electr', 'words electr']];
for (const [q, r] of keys) ok(`Enter on "${q}": ${r}`, enter(q) === r, enter(q));
ok('a company name keeps its words also before the names have come', enter('alpha plumbing', []) === 'words alpha plumbing' && enter('сантехник максим', []) === 'words сантехник максим' && enter('garcia construction', []) === 'words garcia construction');
ok('a long sentence with a trade word is a problem, not a name', enter('need a plumber, gas leak detector found a leak', []) === 'job gas-leak-detection-and-repair');
ok('two people with one name: the list, not one of them', enter('Jose Li', [who('pro', 'Jose Li'), who('pro', 'Jose Li')].map((n) => ({ ...n, fit: 4 }))) === 'words Jose Li');
// 6) A place among the words of a job: Enter still opens the job, and the place goes to the place field.
for (const [q, job, loc] of [['clogged toilet in San Mateo', 'clogged-toilet', 'San Mateo'], ['faucet replacement 94010', 'faucet-replacement', '94010'], ['засор унитаза Сан Матео', 'clogged-toilet', 'San Mateo'], ['destapar inodoro en San José', 'clogged-toilet', 'San Jose'], ['clogged toilet in Montara', 'clogged-toilet', 'Montara'], ['clogged toilet Richmond District San Francisco', 'clogged-toilet', 'San Francisco']])
  ok(`"${q}": ${job} in ${loc}`, enter(q, []) === `job ${job}` && placeSaid(q, [])?.loc === loc, `${enter(q, [])} ${JSON.stringify(placeSaid(q, []))}`);
const town = { ...who('co', 'San Mateo Plumbing'), fit: 4 };
ok('a company named after a town is a name, not a place', placeSaid('San Mateo Plumbing', [town]) === null && placeSaid('San Mateo Plumbing', null) === null);
const sam = { ...who('pro', 'Sam Martinez'), fit: 3 }, ana = { ...who('pro', 'Ana Martinez'), trade: 'other' as const, custom: 'Roofing', fit: 3 };
ok('a surname that is a town: the plumber called Martinez, when there is one', placeSaid('plumber Martinez', [sam]) === null && placeSaid('plumber Martinez', null) === null);
ok('and a plumber in Martinez, when there is none', placeSaid('plumber Martinez', [])?.loc === 'Martinez' && placeSaid('plumber in Martinez', [sam])?.loc === 'Martinez');
for (const q of ['electrician Martinez', 'roofer Martinez', 'handyman Martinez', 'electricista Martinez', 'электрик Мартинес']) ok(`"${q}": not the plumber with that name, but the town`, placeSaid(q, [sam])?.loc === 'Martinez', placeSaid(q, [sam]));
ok('a trade in the own words of a pro', placeSaid('roofer Martinez', [sam, ana]) === null && placeSaid('electrician Martinez', [sam, ana])?.loc === 'Martinez');
ok('and a job in that town keeps the place', placeSaid('roof repair san mateo', [{ ...town, fit: 3 }])?.loc === 'San Mateo');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
