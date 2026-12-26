// Bay Area cities for the "Online now" map. Positions are city centers only: pros are shown by city, never by exact location.
export const CITIES: { name: string; lat: number; lon: number }[] = [
  { name: 'San Francisco', lat: 37.7749, lon: -122.4194 }, { name: 'Daly City', lat: 37.6879, lon: -122.4702 },
  { name: 'South San Francisco', lat: 37.6547, lon: -122.4077 }, { name: 'San Bruno', lat: 37.6305, lon: -122.4111 },
  { name: 'Millbrae', lat: 37.5985, lon: -122.3872 }, { name: 'Burlingame', lat: 37.5841, lon: -122.3661 },
  { name: 'San Mateo', lat: 37.563, lon: -122.3255 }, { name: 'Foster City', lat: 37.5585, lon: -122.2711 },
  { name: 'Belmont', lat: 37.5202, lon: -122.2758 }, { name: 'San Carlos', lat: 37.5072, lon: -122.2605 },
  { name: 'Redwood City', lat: 37.4852, lon: -122.2364 }, { name: 'Menlo Park', lat: 37.453, lon: -122.1817 },
  { name: 'Palo Alto', lat: 37.4419, lon: -122.143 }, { name: 'Los Altos', lat: 37.3852, lon: -122.1141 },
  { name: 'Mountain View', lat: 37.3861, lon: -122.0839 }, { name: 'Sunnyvale', lat: 37.3688, lon: -122.0363 },
  { name: 'Santa Clara', lat: 37.3541, lon: -121.9552 }, { name: 'Cupertino', lat: 37.323, lon: -122.0322 },
  { name: 'San Jose', lat: 37.3382, lon: -121.8863 }, { name: 'Milpitas', lat: 37.4323, lon: -121.8996 },
  { name: 'Fremont', lat: 37.5485, lon: -121.9886 }, { name: 'Hayward', lat: 37.6688, lon: -122.0808 },
  { name: 'Oakland', lat: 37.8044, lon: -122.2712 }, { name: 'Half Moon Bay', lat: 37.4636, lon: -122.4286 },
];
/** Lower case without accents: "San José" is found as San Jose. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// The same cities as people write them in Russian ("Сан-Матео", "в Окленде"); the longer names first.
const RU: [string, string][] = [
  ['южный сан франциско', 'South San Francisco'], ['саут сан франциско', 'South San Francisco'], ['сан франциско', 'San Francisco'], ['сан франциске', 'San Francisco'], ['дейли сити', 'Daly City'], ['дэйли сити', 'Daly City'], ['дали сити', 'Daly City'],
  ['сан бруно', 'San Bruno'], ['милбрей', 'Millbrae'], ['милбрэй', 'Millbrae'], ['миллбрей', 'Millbrae'], ['бурлингейм', 'Burlingame'], ['берлингейм', 'Burlingame'], ['сан матео', 'San Mateo'], ['санматео', 'San Mateo'], ['фостер сити', 'Foster City'],
  ['белмонт', 'Belmont'], ['бельмонт', 'Belmont'], ['сан карлос', 'San Carlos'], ['редвуд сити', 'Redwood City'], ['рэдвуд сити', 'Redwood City'], ['редвуд', 'Redwood City'], ['рэдвуд', 'Redwood City'], ['менло парк', 'Menlo Park'], ['пало альто', 'Palo Alto'], ['пало алто', 'Palo Alto'], ['лос альтос', 'Los Altos'],
  ['маунтин вью', 'Mountain View'], ['маунтейн вью', 'Mountain View'], ['маунтен вью', 'Mountain View'], ['маунтинвью', 'Mountain View'], ['саннивейл', 'Sunnyvale'], ['санивейл', 'Sunnyvale'], ['саннивэйл', 'Sunnyvale'], ['санта клара', 'Santa Clara'], ['купертино', 'Cupertino'],
  ['сан хосе', 'San Jose'], ['сан хосэ', 'San Jose'], ['санхосе', 'San Jose'], ['милпитас', 'Milpitas'], ['фримонт', 'Fremont'], ['фремонт', 'Fremont'], ['хейворд', 'Hayward'], ['хейвард', 'Hayward'], ['хэйвард', 'Hayward'], ['хэйворд', 'Hayward'], ['окленд', 'Oakland'], ['оукленд', 'Oakland'], ['оклэнд', 'Oakland'], ['хаф мун бей', 'Half Moon Bay'], ['хаф мун бэй', 'Half Moon Bay'],
];
// The short names people type, only as whole words.
const SHORT: Record<string, string> = { sf: 'San Francisco', сф: 'San Francisco', ssf: 'South San Francisco', sj: 'San Jose', rwc: 'Redwood City', hmb: 'Half Moon Bay' };
// The same towns in other words: how people shorten them, a part of a city with a name of its own, and the slips made most.
// Longer words first, so "S. San Francisco" is not San Francisco. ("sanmateo" needs no line here: a missing space is no slip.)
const ALSO: [string, string][] = `South San Francisco=south sf,so sf,s sf,south s f,so s f,s s f,s san francisco,so san francisco,sur san francisco,south city|San Francisco=s f,san fran,san fransisco,san francsico,san fransico,san franciso,san francico,san fansisco|San Mateo=san matteo,san meteo|Millbrae=milbrae,millbre,millbrea,milbrea
Burlingame=burligame,burlinggame,berlingame,burlingham|Redwood City=redwood shores,redwod city,red wood city|Mountain View=mt view,mtn view,mountan view,mountian view,mountain veiw|Menlo Park=menlow park,melno park,menlo|Palo Alto=palo alta|East Palo Alto=e palo alto|Los Altos=los altas|Sunnyvale=sunyvale,sunny vale,sunnyval
Cupertino=cuppertino,coupertino,cupertion|San Jose=san hose,willow glen|Milpitas=millpitas,milpitis|Fremont=freemont|Hayward=heyward,hayword|Oakland=okland,rockridge|Daly City=daley city,daily city|Foster City=forster city|Belmont=belmond|San Bruno=san brunno|Santa Clara=santa clare
Berkeley=berkley,berkely|Alameda=alemeda|Pleasanton=pleasenton,pleasonton,plesanton|Livermore=livermoore|Walnut Creek=walnut creak|San Rafael=san raphael,san rafeal|Sausalito=sausolito,sausilito|Petaluma=petulama|Hillsborough=hillsboro|Emeryville=emoryville|Lafayette=layfayette|Pittsburg=pittsburgh`
  .split(/[|\n]/).flatMap((x) => { const [name, words] = x.split('='); return words.split(',').map((w): [string, string] => [w, name]); }).sort((a, b) => b[0].length - a[0].length);
/** The right name of a town written in another way ("Mtn View", "S.F."), or null. */
export const rightName = (typed: string): string | null => { const t = fold(typed).replace(/[^a-z]+/g, ' ').trim(); return ALSO.find(([w]) => w === t)?.[1] ?? null; };
/** Every way the towns are written here, for the reader of whole sentences (lib/who-asked.ts). */
export const CITY_WORDS: { name: string; words: string; short: boolean }[] = [...CITIES.map((c) => ({ name: c.name, words: c.name, short: false })), ...RU.map(([words, name]) => ({ name, words, short: false })), ...[...Object.entries(SHORT), ...ALSO].map(([words, name]) => ({ name, words, short: true }))];
/** The last 60 signs before a place in a text: enough for every rule here and in lib/who-asked.ts, and a text ten times as long is
 *  read in ten times the time, not in a thousand times. */
export const upTo = (t: string, at: number) => t.slice(Math.max(0, at - 60), at);
// "$5/sf", "5 USD/sf", "cost per sf", "$12 a sf", "3-5 dollars sf", "precio por sf": a square foot, by the words before it.
const MONEY = '(?:\\$|usd|dollars?|bucks|cents?|dolares|pesos)';
const PER_FOOT = new RegExp(`(?:(?:^|[^a-zа-я])(?:per|cada|за)|(?:\\d|${MONEY}|price|cost|rate|precio|costo|цена)\\s*/|(?:\\$\\s*\\d[\\d.,]*|\\d\\s*${MONEY})\\s*(?:a|an|each|the|el)|\\$\\s*\\d|(?:^|\\D)\\d\\d?\\s*${MONEY}|(?:preci|cost|cuest|cobr|\\$\\s*\\d|\\d\\s*${MONEY})[^,.;]*[^a-z]por)\\s*$`);
// "How much a sf for flooring", "cost for 1 sf", "drywall by the sf": a square foot too, unless a word of a job, a person or a
// building follows ("how much is a SF plumber", "cost to replace 2 SF toilets", "by the SF zoo" are the city).
const A_FOOT = /(?:(?:how much(?: (?:is|for))?|price|cost|rate|\d)\s+(?:a|an|each|the|el)|(?:how much|pric|cost|charg|rate|quote)[^,.;]*[^a-z0-9]\d|(?:^|[^a-z])by the)\s*$/;
const NO_NOUN = /^\s*(?:$|[^\sa-zа-я]|(?:for|to|in|of|on|or|and|at|with|is|if|para|de|en)(?![a-z])|floor|tile|paint)/;
// Numbers before "SF" that are no size of anything: a flat ("apt 12 SF"), an hour ("tomorrow at 10 SF", but "10 by 12 sf"), a phone
// number ("415 555 1234 SF"), a price at most ("under 50 dollars SF").
const NO_SIZE = /(?:^|[^a-z])(?:apt|apartment|unit|suite|ste|no|number)[^a-z0-9]*\d[\d.,]*[\s+-]*$|(?:^|[^\d\s]\s+)(?:at|after|by|before|las|в|после|до|к)\s+(?:\d|1[0-2])(?::\d\d)?[\s-]*$|\d{3}[^a-z\d]{1,3}\d{3}[^a-z\d]{1,3}\d{4}[\s-]*$|\d{8}\s*$|(?:^|[^a-z])(?:under|below|up to|less than|hasta|menos de)\s+\d[\d.,]*\s*(?:usd|dollars?|bucks|dolares|pesos)\s*$/;
/** "Paint 800 sf", "1/2 sf", "$5 per sf" are a size and "24/7 SF" the city: the sizes become spaces, every other letter stays in its place. */
export const noSizes = (t: string) => t.replace(/(^|[^\d.,/#])(?!9\d{4}\b)((?:\d(?:[\d.,]*\d|[\d.,]*\s?k)|[13]\/[248])\s*(?:[+-]\s*)?)(s\.?\s?f)\b/g, (m, a: string, n: string, sf: string, at: number, all: string) => (NO_SIZE.test(upTo(all, at + a.length + n.length)) ? m : a + ' '.repeat(n.length + sf.length)))
  .replace(/s\.?\s?f(?![a-zа-я0-9])/g, (m, at: number, all: string) => { const w = upTo(all, at), end = at + m.length; return !NO_SIZE.test(w) && (PER_FOOT.test(w) || (A_FOOT.test(w) && NO_NOUN.test(all.slice(end, end + 60)))) ? ' '.repeat(m.length) : m; });
// The cities and their other spellings, the longer first.
const WRITTEN: [string, string][] = [...CITIES.map((c): [string, string] => [c.name.toLowerCase(), c.name]), ...ALSO.filter(([w, name]) => w !== 's f' && CITIES.some((c) => c.name === name))].sort((a, b) => b[0].length - a[0].length);
/** The Bay Area city named in free text, and the words that name it ("в Сан-Матео" → San Mateo, "сан матео"). */
export function cityIn(text: string | null | undefined): { name: string; words: string } | null {
  const t = fold(text ?? '').replace(/[-‐-―]/g, ' ').replace(/\s+/g, ' '); if (!t.trim()) return null;
  const plain = ` ${t.replace(/[^a-z0-9]+/g, ' ').trim()} `, hit = WRITTEN.find(([w]) => plain.includes(` ${w} `)); if (hit) return { name: hit[1], words: hit[0] };
  const short = noSizes(t).match(/(?:^|[^a-zа-я0-9])(sf|ssf|sj|rwc|hmb|сф)(?![a-zа-я0-9])/)?.[1]; if (short) return { name: SHORT[short], words: short };
  const ru = /[а-я]/.test(t) ? RU.find(([w]) => ` ${t}`.includes(` ${fold(w)}`)) : null; if (ru) return { name: ru[1], words: fold(ru[0]) };
  const one = t.replace(/[^a-zа-я]/g, ''), joined = [...WRITTEN, ...RU, ...Object.entries(SHORT)].find(([w]) => fold(w).replace(/ /g, '') === one); return joined ? { name: joined[1], words: t.trim() } : null; // "sanmateo", "S.F."
}
/** Finds the city named in free text like "Redwood City", "near San Mateo" or "Сан-Хосе". */
export const cityOf = (text: string | null | undefined): string | null => cityIn(text)?.name ?? null;

// Common Bay Area ZIP codes → the nearest city above (ranges are inclusive).
const ZIPS: [number, number, string][] = [
  [94002, 94002, 'Belmont'], [94010, 94011, 'Burlingame'], [94014, 94017, 'Daly City'], [94019, 94019, 'Half Moon Bay'],
  [94022, 94024, 'Los Altos'], [94025, 94026, 'Menlo Park'], [94027, 94028, 'Menlo Park'], [94030, 94030, 'Millbrae'], [94035, 94043, 'Mountain View'],
  [94061, 94065, 'Redwood City'], [94066, 94067, 'San Bruno'], [94070, 94071, 'San Carlos'], [94080, 94083, 'South San Francisco'],
  [94085, 94090, 'Sunnyvale'], [94102, 94188, 'San Francisco'], [94301, 94310, 'Palo Alto'], [94401, 94403, 'San Mateo'],
  [94404, 94404, 'Foster City'], [94536, 94539, 'Fremont'], [94555, 94555, 'Fremont'], [94540, 94546, 'Hayward'], [94601, 94621, 'Oakland'],
  [95014, 95015, 'Cupertino'], [95035, 95036, 'Milpitas'], [95050, 95056, 'Santa Clara'], [95101, 95199, 'San Jose'],
];
/** City for a typed city name or a 5-digit Bay Area ZIP. */
export function locCity(loc: string | null | undefined): string | null {
  const t = (loc ?? '').trim();
  const zip = t.match(/\b(9[45]\d{3})\b/);
  if (zip) { const z = Number(zip[1]); const hit = ZIPS.find(([a, b]) => z >= a && z <= b); if (hit) return hit[2]; }
  return cityOf(t);
}
/** Straight-line distance in miles between two listed cities (null if one is unknown). */
export function milesBetween(a: string | null, b: string | null): number | null {
  const A = CITIES.find((c) => c.name === a); const B = CITIES.find((c) => c.name === b);
  if (!A || !B) return null;
  const dy = (A.lat - B.lat) * 69; const dx = (A.lon - B.lon) * 69 * Math.cos((A.lat * Math.PI) / 180);
  return Math.round(Math.hypot(dx, dy));
}
