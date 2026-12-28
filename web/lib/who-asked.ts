// What the words in the search ask for when they name no job: a person ("electrician", "лучший сантехник рядом", "plomero
// barato en San Mateo", "cleaning company"), or work that nobody on the site does ("fridge not cooling", "ремонт кондиционера").
// Works in the browser and on the server, no network. The jobs themselves are found by lib/search.ts.
import { CITY_WORDS, fold, noSizes, upTo } from './areas';
import type { Trade } from './catalog';
import { typoFix } from './find-jobs';
import { dist, knows, norm } from './search';

/** A list of pros asked for in words: the trade (null: any), and the choices those words make in the list. */
export type Asked = { trade: Trade | null; f: string[]; sort: 'near' | 'soon' | 'price' | null; lang: string | null; loc: string | null };

// Towns beside the cities of lib/areas.ts, written as the results page looks them up, with their Russian names after "=": the
// rest of the Bay Area and the towns next to it, then places where nobody works yet (the page says so). "*": the name is also a
// word or a name of people ("Mountain House wiring", "arreglar la Honda"), so a town only after "in" or with its state; "~": also
// at the very end after words of a job or a trade ("plumber Campbell", but not "Tom Campbell").
const TOWNS = `East Palo Alto=ист пало альто|Los Altos Hills=лос альтос хиллс|Berkeley=беркли|Alameda=аламида,аламеда|San Leandro=сан леандро|San Lorenzo=сан лоренцо|San Pablo=сан пабло|San Ramon=сан рамон|San Rafael=сан рафаэл|San Anselmo|Union City=юнион сити|Newark=ньюарк|Castro Valley=кастро вэлли,кастро валли|Pleasanton=плезантон|Livermore=ливермор|Dublin=дублин|Danville=данвил|Walnut Creek=уолнат крик,волнат крик|Pleasant Hill=плезант хилл|Concord=конкорд|Richmond=ричмонд|El Cerrito=эль серрито|El Sobrante|Emeryville=эмеривил|Piedmont=пьемонт|Orinda=оринда|Moraga=морага|Lafayette=лафайет|Pittsburg|Antioch=антиок|Oakley|Brentwood=брентвуд|Martinez*~=мартинес,мартинез|Albany*~=олбани|Pinole=пинол|Hercules*=геркулес|Stanford*~=стэнфорд|Alamo*=аламо|Benicia*~|Vallejo*~=вальехо|Napa=напа|American Canyon|Calistoga|Yountville|St Helena|Saint Helena|Sonoma=сонома|Petaluma=петалума|Cotati|Rohnert Park|Sebastopol|Healdsburg|Windsor*|Cloverdale*|Guerneville|Forestville|Occidental*|Penngrove|Glen Ellen*|Kenwood*|Bodega Bay|Santa Rosa=санта роза|Novato=новато|Mill Valley=милл вэлли|Sausalito=сосалито|Tiburon=тибурон|Larkspur|Corte Madera*|Greenbrae|Kentfield|Point Reyes Station|Inverness*|Fairfield|Vacaville|Dixon*|Rio Vista*|Suisun City|Los Gatos*~=лос гатос|Campbell*~=кэмпбелл,кемпбелл|Saratoga=саратога|Morgan Hill=морган хилл|Gilroy=гилрой|Atherton=атертон|Hillsborough=хилсборо|Woodside=вудсайд|Portola Valley|Pacifica=пасифика|Brisbane|Colma=колма|El Granada|Belvedere*|Kensington*|Broadmoor*|Emerald Hills|Monte Sereno|Blackhawk*|Diablo*|Ashland*|Fairview*|North Fair Oaks|Cherryland|Bay Point|Marin City|Mountain House*|Fairfax*|Ross*|Stinson Beach|Bolinas|Montara|Moss Beach|La Honda*|Pescadero*|Rodeo*|Crockett*|Discovery Bay|Bethel Island|Byron*|Clayton*|Sunol|San Martin*|Santa Cruz=санта круз|Capitola|Scotts Valley|Soquel|Aptos|Watsonville|Felton*|Boulder Creek|Ben Lomond|Monterey|Salinas|Hollister*|Tracy*=трейси|Manteca*|Lathrop|Ripon|Lodi*|Turlock|Merced*|Davis*|Woodland*|Elk Grove|Roseville|Folsom|Sacramento=сакраменто|Stockton=стоктон|Modesto*|Fresno*=фресно|Los Angeles=лос анджелес|San Diego=сан диего|Las Vegas, NV=лас вегас|New York, NY=нью йорк|Chicago, IL=чикаго|Miami, FL=майами|Seattle, WA=сиэтл|Houston, TX=хьюстон|Phoenix, AZ`
  .split('|').flatMap((x) => { const [n, ru] = x.split('='), name = n.replace(/[*~]/g, ''); return [name.split(',')[0], ...(ru ? ru.split(',') : [])].map((w) => ({ name, words: norm(w), only: n.includes('*'), last: n.endsWith('~'), short: false })); });
// With the cities themselves; the longer names first ("South San Francisco" is not San Francisco).
const PLACES = [...TOWNS, ...CITY_WORDS.map((c) => ({ ...c, words: norm(c.words), only: false, last: false }))].sort((a, b) => b.words.length - a.words.length);
// The words that say a place, and those that only go with one.
const SAYS_PLACE = 'in|near|around|at|en|cerca de|в|во|около|возле|город|городе|zip|zip code|zipcode|индекс|codigo postal';
const TO_PLACE = `(?:(?:${SAYS_PLACE}|from|of|to|for|de|por|из|г)[^a-zа-я0-9]+){0,4}`, AFTER_IN = new RegExp(`(?:^|[^a-zа-я0-9])(?:${SAYS_PLACE}|из)[^a-zа-я0-9]+$`);
// "2300 Sacramento St", "Alameda de las Pulgas", "calle Fremont": a street that has the name of a town says nothing about the
// place. Some of its words only do after a house number or "on" ("12 Sonoma Place", "on San Jose Way", and "at my San Mateo
// place"), and so does a street whose name goes on after the town's ("4000 San Pablo Dam Rd"; "at 5 San Mateo Elm Street" is an
// hour) or stands after "the" ("1000 The Alameda").
const STREET = /^\s+(?:(?:st|street|ave?|avenue|blvd|boulevard|rd|road|dr|drive(?![^a-z]*way)|ct|court|ln|lane|cir|circle|pl|ter|pkwy|parkway|expy|expressway|стрит|авеню|бульвар|роуд|драив)(?![a-zа-я])|de[^a-z]+las[^a-z]+pulgas)/;
const STREET2 = /^\s+(?:place|terrace|square|sq|plaza|loop|row|way|wy|hwy|highway|trail|trl|alley|aly)(?![a-z])/, STREET3 = /^\s+[a-z]+\s+(?:st|street|ave?|avenue|blvd|boulevard|rd|road|dr|drive|ct|court|ln|lane|pkwy|parkway)(?![a-z])/;
const HOUSE = /(?:^|[^a-zа-я0-9])(?:on\s|\d{1,5}[a-z]?[^a-z0-9])[^a-z0-9]*(?:(?:[nsew]|north|south|east|west|old|new)[^a-z0-9]+)?$/, HOUR = /(?:^|[^a-zа-я0-9])\d\d?[^a-z0-9]+$/;
const ON_STREET = /(?:^|[^a-zа-я0-9])(?:calle|avenida|avda|улиц[а-я]*|ул|авеню|проспект[а-я]*|\d{2,5}[^a-zа-я0-9]+the)[^a-zа-я0-9]+$/;
// "San Mateo County", "San Francisco Bay Area": all the towns around, a place only when no town is named.
const REGION = '[^a-zа-я0-9]+(?:bay[^a-z0-9]+area|county)(?![a-z])';
// The name of a town that is a make or a thing here: "Chicago faucet", "Berkeley pump", "Kohler Santa Rosa toilet", "SJ cord",
// "SF-200 alarm", "a deck with a mountain view" ("for a Mountain View condo", "a great Mountain View plumber" are the town: a
// view has no noun after it). `after`, `before`: the words around it; where both stand, both must fit.
const MAKE: Record<string, { after?: RegExp; before?: RegExp }> = { 'chicago': { after: /^[^a-z0-9]+faucet/ }, 'phoenix': { after: /^[^a-z0-9]+faucet/ }, 'berkeley': { after: /^[^a-z0-9]+(?:jet[^a-z]+)?pump/ }, 'hayward': { after: /^[^a-z0-9]+(?:super[^a-z]+)?(?:pool|pump|filter)/ }, 'pittsburgh': { after: /^[^a-z0-9]+paints?(?![a-z])/ },
  'pacifica': { before: /chrysler[^a-z0-9]+$/ }, 'santa rosa': { before: /kohler[^a-z0-9]+$/ }, 'san raphael': { before: /kohler[^a-z0-9]+$/ },
  'mountain view': { before: /(?:^|[^a-z])(?:with|facing|overlooking|enjoy(?:ing)?|nice|great|beautiful|amazing|gorgeous|stunning)[^a-z0-9]+(?:(?:an?|the|our|my)[^a-z0-9]+)?$/, after: /^\s*(?:$|[^\sa-z]|(?:from|of|for|and|or|on|in|at|to|with|windows?)(?![a-z]))/ },
  'sj': { after: /^[^a-z0-9]+(?:[a-z0-9]+[^a-z0-9]+)?(?:cord|cable)/ }, 'sf': { after: /^-\d/ }, 's f': { after: /^-\d/ } };
// "San Mateo, not San Francisco", "except for Fremont": a town the words leave out, and with it the next ones of its list ("not in
// Oakland or Fremont"; "not Oakland, in San Mateo" goes on with another place). "Hot water does not. San Mateo", "a permit or not",
// "más o menos en San Mateo" leave nothing out, and a "no" does it only before "en" or after a comma ("en Oakland, no San José"):
// "there are no San Mateo plumbers today" is a plumber in San Mateo.
const NOT = new RegExp(`(?:^|[^a-zа-я0-9])(?:(mas o|al|lo|or|o|или)\\s+|(?:but|pero|а|но)\\s+)?(?:not|no(?=\\s+(?:en|in)\\s)|nor|ni|не|ни|except(?: for)?|instead of|rather than|anywhere but|кроме|вместо|excepto|menos|en vez de)\\s+${TO_PLACE}$|(?:[,(]|pero\\s)\\s*no\\s+${TO_PLACE}$`);
const LIST = new RegExp(`^\\s*(?:,?\\s*(?:or|and|o|y|или|и)\\s+|[,&/]\\s*(?!(?:${SAYS_PLACE})\\s))`);
// "Clayton Valley", "Rodeo Beach": another place than the town with that name.
const LONGER = /^[^a-z0-9]+(?:valley|heights|park|beach|hills?|view|springs?|island|creek|lake|gardens?|village)(?![a-z])/;
// A number that is a ZIP: not a price, a power, a size or a house number.
const ZIP = new RegExp(`(^|[^a-zа-я0-9$#№-])(${TO_PLACE}(?:ca[^a-zа-я0-9]*)?)(\\d{3}(?!00)\\d\\d)(?:-\\d{4})?(?![\\d-]|[^a-zа-я0-9]*(?:btu|бту|watt|ватт|sq|кв|gal|галлон|dollar|доллар|usd|\\$)|(?:[^a-z0-9]+[a-z]+){1,3}[^a-z0-9]+(?:st|street|ave|avenue|blvd|boulevard|rd|road)(?![a-z]))`);
// A number is a place when it is a ZIP of California, or when the words say it is one ("near 10001"): "Moen 87233 faucet" is a
// faucet, and so are "model 94401" and "cartridge for 87233".
const NO_ZIP = /(?:^|[^a-zа-я0-9])(?:model|part|item|sku|serial|order|no|number|модел[а-я]*|артикул|номер|заказ|modelo|pieza|pedido|numero|moen|delta|kohler|toto|grohe|hansgrohe|pfister|danze|symmons|leviton|lutron|siemens|eaton|rheem|bradford|navien|rinnai|insinkerator|milwaukee|dewalt)[^a-zа-я0-9]*$/;
// Parts of San Francisco that people name as a place. One of them is called like the town across the bay: "Richmond District".
const SF_PART = new RegExp(`(^|[^a-zа-я0-9])(${TO_PLACE}(?:(?:the|el|la)[^a-z]+)?(?:(?:inner|outer|central)[^a-z]+(?:richmond|sunset)(?:[^a-z]+district)?|(?:richmond|sunset|mission|marina|castro|excelsior)[^a-z]+district|richmond(?=[^a-z]+(?:in[^a-z]+)?(?:san[^a-z]+francisco|sf)(?![a-z]|[^a-z]+bay))|noe[^a-z]+valley|(?:pacific|bernal)[^a-z]+heights|(?:potrero|nob|russian)[^a-z]+hill|haight[^a-z]+ashbury|dogpatch|visitacion[^a-z]+valley|glen[^a-z]+park|twin[^a-z]+peaks|(?:hayes|cole)[^a-z]+valley|cow[^a-z]+hollow|outer[^a-z]+mission|mission[^a-z]+(?:bay|terrace)|north[^a-z]+beach|west[^a-z]+portal|diamond[^a-z]+heights|hunters[^a-z]+point|soma|(?:mission|castro|sunset|richmond|excelsior|haight)[^a-z]+neighborhood|distrito[^a-z]+(?:de[^a-z]+)?(?:la[^a-z]+)?(?:richmond|sunset|mission|mision|marina|castro)|ричмонд[^а-я]+дистрикт|ричмонд(?=[^а-я]+сан[^а-я]+франциско)))(?![a-zа-я0-9])(?:[^a-zа-я0-9]+(?:ca|calif|california)(?![a-z]))?`);
/** `name`: '' for a part of San Francisco. `last`: read as a place only because it stands last, after a job or a trade: it may be
 *  a surname just as well ("plumber Martinez"). `not`: a place the words leave out; `comma`: only because it follows one after a comma. */
type Spot = { name: string; at: number; end: number; region: boolean; last?: string; not?: boolean; comma?: boolean };
/** Every town named in the words, by its place in them. */
function townsIn(low: string): Spot[] {
  const seen = noSizes(low), plain = norm(seen).replace(/ /g, ''), out: Spot[] = [], part = seen.match(SF_PART);
  const taken = new Uint8Array(seen.length), free = (at: number, end: number) => !taken.subarray(at, end).includes(1), put = (s: Spot) => { taken.fill(1, s.at, s.end); out.push(s); };
  const street = (at: number, end: number) => { const a = seen.slice(end, end + 60), b = upTo(seen, at); return STREET.test(a) || ON_STREET.test(b) || (HOUSE.test(b) && (STREET2.test(a) || (STREET3.test(a) && !HOUR.test(b)))); };
  if (part) { const at = part.index! + part[1].length, end = part.index! + part[0].length; if (!street(at, end)) put({ name: '', at, end, region: false }); }
  for (const t of PLACES) {
    if (!plain.includes(t.words.replace(/ /g, ''))) continue;
    const re = new RegExp(`(^|[^a-zа-я0-9])(${TO_PLACE})(${t.words.split(' ').join('[^a-zа-я0-9]*')}${t.short ? '' : '[а-я]{0,3}'})(?![a-zа-я0-9])((?:${REGION}|[^a-zа-я0-9]+(?:ca|calif|california|калифорни[а-я]+|ny|nv|il|fl|wa|tx|az)(?![a-zа-я0-9]))?)`, 'g');
    for (const m of seen.matchAll(re)) {
      const at = m.index + m[1].length, name = at + m[2].length, end = name + m[3].length + m[4].length, before = upTo(seen, name), after = seen.slice(end, end + 60), make = MAKE[t.words];
      if (street(name, end) || /['’]$/.test(before) || (make && make.after?.test(after) !== false && make.before?.test(before) !== false) || (t.short && /[&+/]/.test(m[3]))) continue;
      // "My sink is clogged so SF plumber please": "so" is South, unless a trade stands after it ("So. SF", "plumber in so sf", "toilet so sf today")
      if (/^so[^a-z.]/.test(m[3]) && /[a-z0-9]/.test(before) && !AFTER_IN.test(before) && TRADE.some(([, r]) => r.test(norm(after).split(' ')[0]))) continue;
      const job = t.last && !/[a-zа-я0-9]/.test(seen.slice(end)) && !/(?:^|[^a-z])(?:para|con|de|a|for|to|my)[^a-z]+$/.test(before) && norm(seen.slice(0, name)).split(' ').every((w) => w && (knows(w) || TRADE.some(([, r]) => r.test(w))));
      if (t.only && !/ca|кал/.test(m[4]) && (LONGER.test(after) || !(AFTER_IN.test(before) || job))) continue;
      if (!free(name, end)) continue;
      const no = before.match(NOT); if (no && !no[1]) { put({ name: t.name, at: name - no[0].length + (/^[^a-zа-я0-9]/.test(no[0]) ? 1 : 0), end, region: false, not: true }); continue; }
      put({ name: t.name, at, end, region: /bay|county/.test(m[4]), ...(t.only && job && !AFTER_IN.test(before) && !/ca|кал/.test(m[4]) ? { last: t.words } : {}) });
    }
  }
  out.sort((a, b) => a.at - b.at);
  for (const [i, s] of out.entries()) { const no = out[i - 1], on = no?.not && seen.slice(no.end, no.end + 60).match(LIST); if (on && no.end + on[0].length === s.at) Object.assign(s, { at: no.end, region: false, not: true, comma: on[0].trim() === ',' }); }
  // "Plumber not in Oakland, San Mateo": when no town is left, the last one after a comma is the one that is wanted.
  const last = out[out.length - 1]; if (last?.comma && out.every((s) => s.not)) last.not = false;
  return out;
}
/** The place named among the words (a city, a town, a ZIP) and the words without it: "toilet san mateo" is a toilet, in San Mateo.
 *  `maybe`: the word for the town when it may be somebody's surname just as well ("plumber Martinez"): a person found by it wins. */
export function placeIn(text: string | null | undefined): { loc: string; rest: string; maybe?: string } | null {
  let rest = (text ?? '').normalize('NFC').replace(/([a-zа-я]{4}|zip)(9[0-6]\d{3})(?![\d-])/gi, '$1 $2'), low = fold(rest), loc: string | null = null; if (low.length !== rest.length) rest = low;
  const cut = (t: string, gone: { at: number; end: number }[]) => { let from = 0; return gone.map((s) => { const x = t.slice(from, s.at); from = s.end; return `${x} `; }).join('') + t.slice(from); };
  const zip = low.match(ZIP), at = zip ? zip.index! + zip[1].length : 0, from = zip ? at + zip[2].length : 0;
  if (zip && (AFTER_IN.test(low.slice(0, from)) || (+zip[3] > 90000 && +zip[3] < 96163 && !NO_ZIP.test(low.slice(0, from))))) { loc = zip[3]; const z = [{ at, end: zip.index! + zip[0].length }]; rest = cut(rest, z); low = cut(low, z); }
  // The last town named is the place ("near Fremont High School, Sunnyvale"); a part of San Francisco is one when no town is named.
  const all = townsIn(low), spots = all.filter((s) => !s.not), towns = spots.filter((s) => s.name), local = towns.filter((s) => !s.region);
  const town = local[local.length - 1] ?? spots.find((s) => !s.name) ?? towns[towns.length - 1];
  if (town) {
    const name = town.name || 'San Francisco'; loc ??= name;
    rest = cut(rest, all.filter((s) => s === town || s.region || s.not || (s.name || 'San Francisco') === name));
  }
  return loc ? { loc, ...(town?.last && loc === town.name ? { maybe: town.last } : {}), rest: rest.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/(?:^| )[.!]+$/, '').replace(/(?: (?:or|and|but|или|и|а|но|o|y|pero|sino)){1,3}[\s,.]*$/i, '').replace(/ (?=[,.;:!?])/g, '').replace(/^[\s,.;:!–—-]+|[\s,;:–—-]{1,40}$/g, '') } : null;
}

// Sayings of several words that mean one of the words below.
const SAYINGS: [RegExp, string][] = [
  [/handy (man|men|person)|jack of all trades|мастер(а|ов)? (на все руки|на час|по дому)|муж(а|ья)? на час|mil usos/g, 'handyman'], [/near me|near ?by|close (to me|by)|в моем раионе|рядом( со мнои| с домом)?|поблизости|недалеко|неподалеку|cerca(n[oa]s?)? de (mi casa|mi|aqui)|mas cercan\w*|cercan[oa]s?/g, 'nearest'],
  [/as soon as possible|right (now|away)|24 7|24 hours?|круглосуточно|прямо сеичас|lo antes posible|ahora mismo|de emergencia/g, 'asap'], [/low(est)? (cost|price)s?|не ?дорог[а-я]*|bajo costo|bajo precio/g, 'cheap'],
  [/how much|сколько стоит|cuanto (cuesta|cobra)n?/g, 'cheap'], [/this weekend|на выходн[а-я]*|в выходн[а-я]*|este fin de semana|fin de semana/g, 'weekend'], [/self employed|por su cuenta/g, 'independent'], [/(east |south |north )?bay area|(east|south|north) bay|silicon valley|бэи эриа|беи эриа|кремниев\S* долин\S*/g, ' '],
];
const TRADE: [Trade, RegExp][] = [
  ['plumbing', /^(plumber|plumbing|plomer|fontaner|сантехни|слесар|пламб|плам[мб]ер)/], ['electrical', /^(electrician|electri[ts]ian|electrican|electrecian|eletric|electrical$|electricist|electric(o|a|os|as)?$|electricidad$|electricity$|электрик|електрик|электромонт|электричеств)/],
  ['handyman', /^(handym[ae]n|handyperson|х[еэа]ндимен|manitas$|milusos$|todologo|разнорабоч|ремонтник)/],
  // "Plumbing contractor" is a plumber: these words count only with no other trade beside them.
  ['construction', /^(contractor|builder|construction$|remodeler|contratista|constructor|albanil|строит|контрактор|(ген)?подрядчик)/],
];
const LANGS: [string, RegExp][] = [['Russian', /^(russian|русск|rus[oa]s?$)/], ['Spanish', /^(spanish|hispan|espanol|испан)/], ['Ukrainian', /^(ukrainian|украин|ucranian)/], ['English', /^(english|англииск|англоязыч|ingles$)/], ['Chinese', /^(chinese|mandarin|cantonese|китаиск|chino$)/]];
// A slip in them: "electrcian", "contracter", "plomaro". Only for words the search does not know.
const SPELL = 'plumber electrician handyman contractor builder plomero fontanero electricista contratista constructor сантехник электрик строитель подрядчик контрактор'.split(' ');
const meant = (w: string) => { const n = w.length > 9 ? 2 : 1; return w.length < 6 || knows(w) ? w : SPELL.find((x) => dist(w, x, n) <= n) ?? w; };
/** Any pro, whatever the trade. */
const ANYONE = /^(pros?|professionals?|technicians?|мастер(а|ов|у|ом|ам|ами)?|специалист[а-я]*|профессионал[а-я]*|техник(а|и|ов)?|profesional(es)?|tecnicos?|maestros?|expertos?|experts?)$/;
const COMPANY = /^(compan(y|ies)|firms?|business(es)?|компани[а-я]*|фирм[а-я]*|контор[а-я]*|empresas?|companias?)$/;
const ALONE = /^(independent|private|solo|частн[а-я]*|independientes?|particular(es)?|autonomos?)$/;
// Words that change nothing: every list opens with the best, and the nearest of them.
const PLAIN = new RegExp(`^(${[
  'a|an|the|i|im|we|me|my|our|us|you|your|some|somebody|someone|any|anyone|who|whom|which|is|are|there|here|to|for|in|at|on|of|by|with|and|or|from|can|could|do|does|please|help|hi|hello|need|needs|needed|want|wanted|look|looking|find|finding|search|get|hire|hiring|call|recommend|recommended|recommendations?|suggest|best|top|good|great|nice|honest|reliable|trusted|trustworthy|experienced|qualified|certified|rated|reviews?|local|nearby|near|close|around|area|city|town|home|house|houses|residential|general|services?|works?|jobs?|repairs?|problems?|issues?|speaking|speaks?|list|all|every',
  'мне|я|мы|нам|нас|у|к|ко|в|во|на|с|со|и|или|от|до|для|по|из|за|это|есть|кто|кого|где|какои|какие|как|нужен|нужна|нужно|нужны|надо|ищу|ищем|наити|наидите|наиду|хочу|поиск[а-я]*|вызвать|вызов|позвать|позвонить|посоветуите|подскажите|порекомендуите|посоветуи|подскажи|пожалуиста|помогите|помощь|лучш[а-я]*|хорош[а-я]*|надежн[а-я]*|проверенн[а-я]*|опытн[а-я]*|честн[а-я]*|толков[а-я]*|рядом|поблизости|близко|недалеко|возле|около|местн[а-я]*|раион[а-я]*|город[а-я]*|дом|дома|дому|квартир[а-я]*|услуг[а-я]*|работ[а-я]*|ремонт[а-я]*|проблем[а-я]*|отзыв[а-я]*|рекомендаци[а-я]*|говорящ[а-я]*|говорит|язычн[а-я]*|язык[а-я]*|список|все|всех',
  'el|la|los|las|un|una|unos|unas|de|del|en|para|por|a|al|y|o|que|con|mi|mis|yo|necesito|necesitamos|busco|buscamos|buscar|quiero|encontrar|contratar|llamar|alguien|algun|alguna|quien|donde|hay|favor|ayuda|recomiendan?|recomendad[oa]s?|mejor|mejores|buen|buena|buenos|buenas|bueno|confiables?|honest[oa]s?|cerca|cercan[oa]s?|local|locales|zona|ciudad|casa|casas|domicilio|servicios?|trabajos?|reparacion|reparaciones|problemas?|resenas?|hablan?|hable|hablen|habla|lista|todos|todas',
].join('|')})$`);

/**
 * The list the words ask for, or null when any of them says more than who: then they name a job ("electrician outlet"),
 * a person ("plumber Max") or something the search does not know, and nothing is guessed here.
 */
export function whoAsked(query: string | null | undefined): Asked | null {
  const at = placeIn(query);
  const read = (text: string): Asked | null => {
    let q = ` ${norm(text)} `; const out: Asked = { trade: null, f: [], sort: null, lang: null, loc: at?.loc ?? null }; let who = false;
    for (const [re, w] of SAYINGS) q = q.replace(re, ` ${w} `);
    const f = (k: string) => { if (!out.f.includes(k)) out.f.push(k); }; let builder = false;
    const words = q.split(' ').filter(Boolean);
    for (const [i, w] of words.entries()) {
      const t = TRADE.find(([, re]) => re.test(w))?.[0], l = LANGS.find(([, re]) => re.test(w))?.[0];
      if (t === 'construction') builder = who = true;
      else if (t) { if (out.trade && out.trade !== t) return null; out.trade = t; who = true; }
      else if (COMPANY.test(w)) { f('co'); who = true; } else if (ALONE.test(w)) { f('solo'); who = who || w.startsWith('частник'); } else if (ANYONE.test(w)) who = true;
      else if (l) out.lang = l;
      else if (/^(licensed|licen[cs]iad[oa]s?|licen[cs]es?|licencias?|лицензи[а-я]*|bonded)$/.test(w)) f('lic'); else if (/^(insured|insurance|застрахован[а-я]*|страховк[а-я]*|asegurad[oa]s?|seguro)$/.test(w)) f('ins');
      else if (/^(urgent|urgently|emergency|asap|now|срочн[а-я]*|экстренн[а-я]*|авариин[а-я]*|сеичас|быстро|urgentes?|urgencias?|emergencias?|ahora|ya)$/.test(w)) out.sort = 'soon';
      else if (/^(today|сегодня|hoy)$/.test(w)) f('today'); else if (/^(tomorrow|завтра|manana)$/.test(w)) f('tomorrow'); else if (w === 'weekend') f('weekend');
      else if (/^(cheap|cheaper|cheapest|affordable|inexpensive|budget|costs?|prices?|rates?|дешев[а-я]*|недорог[а-я]*|бюджетн[а-я]*|цен[а-я]?|barat[oa]s?|economic[oa]s?|precios?|costos?)$/.test(w)) out.sort ??= 'price';
      else if (/^(nearest|closest|ближаиш[а-я]*|proxim[oa]s?)$/.test(w)) out.sort ??= 'near';
      else if (!PLAIN.test(w)) {
        // "Plumber in Walnut Grove": the page looks the town up, or says that it found no such place.
        const town = words.slice(i); if (!who || out.loc || !/^(in|near|en)$/.test(words[i - 1]) || town.length > 3 || town.every(knows) || !town.every((x) => /^[a-z]+$/.test(x))) return null;
        out.loc = town.map((x) => x[0].toUpperCase() + x.slice(1)).join(' '); break;
      }
    }
    if (builder) out.trade ??= 'construction';
    return who || out.loc ? out : null; // "San Mateo", "94010": everybody there
  };
  const q = (at?.rest ?? query)?.trim() ?? ''; if ((!q && !at) || q.length > 80) return null;
  const typed = read(q); if (typed) return typed;
  // "Electritian": only when the words as typed say nothing, so a real word is never bent into a trade.
  const w = norm(q), near = w.split(' ').map(meant).join(' '), fixed = near === w ? typoFix(q) : near; return fixed ? read(fixed) : null;
}

/** The address of that list. `new=1`: it opens clean, with nothing brought back from the last visit. */
export function askedHref(a: Asked, keep: { loc?: string | null; today?: string; online?: string } = {}): string {
  const p = new URLSearchParams({ trade: a.trade ?? 'all', new: '1' });
  const f = [...a.f]; if (keep.today && !f.some((x) => x === 'tomorrow' || x === 'weekend')) p.set('today', '1');
  if (f.length) p.set('f', f.join(',')); if (a.sort) p.set('sort', a.sort); if (a.lang) p.set('lang', a.lang);
  const loc = a.loc ?? keep.loc; if (loc) p.set('loc', loc); if (keep.online) p.set('online', '1');
  return `/search?${p}`;
}

// Work with no pro on the site: machines themselves (only their water, power and gas lines are done here), heating and
// air, garage doors, cleaning, pests, gardens, moving, mold, cars, telephones, and all that is no work on a house.
// `t`: the words, `with`: one of these beside them, `not`: a job after all.
const NOBODY: { t: RegExp; with?: RegExp; not?: RegExp }[] = [
  { t: /\b(fridge|refrigerator|freezer|washer|washing machine|dryer|dishwasher|oven|stove|cooktop|microwave)|холодильник|морозил|стирал|сушилк|сушильн|посудомо|дишво?ш|духовк|плит[аыу] |микроволнов|\b(refrigerador|refri|nevera|heladera|congelador|lavadora|secadora|lavavajilla|lavaplatos|lavatrastos|estufa|horno|microonda)/,
    with: /\b(broke|not |doesn t|don t|won t|wont |stopped|error|repair|fix|nois|loud|shak|smok|dead|(on |caught |catch\w* |a |the |^)fire|fire in|flames?\b|burning)|слома|не (работает|мороз|холод|охлажд|гре|крут|отжим|суш|включ|запуска|моет|стира)|перестал|шумит|гремит|стучит|прыга|ошибк|почин|ремонт|чинит|дым(ит|ят|ил)|дым из|(идет|валит|пошел) дым|(^| )(за)?гор(ит|ят|ел)|пыла[ею]т|огон|огн[яе]( |$)|\b(rot[oa]s? |descompuest|averiad|no (funciona|enfria|congela|calienta|centrifuga|gira|seca|prende|lava|enciende)|ruido|humea|(echa|echando|saca|tira|sale|con) (mucho )?humo|quemando|incendi|fuego|llamas|ardiendo|repara|arregl)/,
    not: /(smoke|carbon monoxide|co|gas) (and co )?(detector|alarm|sensor)|(detector|alarma|sensor)\w* de (humo|gas|monoxido)|(датчик|извещател|сигнализ)\S* (дым|газ)|пожарн\S* (датчик|извещател|сигнализ)|leak|drip|hook|connect|install|replac|clog|drain|circuit|outlet|breaker|hose|water line|supply|tak(e|ing) (a |forever)|теч|капа|подте|подключ|постав|устан|замен|слив|засор|розетк|шланг|автомат|\bfuga|gote|conect|instal|cambi|desag|tapad|enchuf|manguera|conexion/ },
  // a part of such a machine: its door, handle, seal, belt
  { t: /\b(fridge|refrigerator|freezer|washer|washing machine|dryer|dishwasher|oven|stove|cooktop|microwave)|холодильник|морозил|стирал|сушилк|посудомо|духовк|микроволнов|\b(refrigerador|refri|nevera|congelador|lavadora|secadora|lavavajilla|lavaplatos|horno|microonda)/,
    with: /\b(door|handle|hinge|seal|gasket|knob|rack|belt|motor|heating element|control board)|дверц|дверк|дверь|ручк|петл|петел|уплотнител|резинк|ремень|ремня|мотор|\b(puerta|manija|bisagra|empaque|perilla|banda|motor)/,
    not: /next to|near|behind|beside|рядом|возле|около|junto|cerca|detras|connect|hook|drain|leak|water line|hose|vent|cabinet|outlet|circuit|garage|подключ|слив|теч|шланг|розетк|шкаф|conect|desag|fuga|manguera|enchuf|gabinete/ },
  // the machines by one word
  { t: /\bappliances?\b|бытов\S* (техник|прибор)|\b(electrodomestico|linea blanca)/, with: /repair|fix|broke|service|technician|ремонт|почин|чинит|слома|мастер|\b(repara|arregl|tecnico|servicio)/, not: /hook|connect|install|line for|circuit|outlet|breaker|\bgas\b|подключ|установ|розетк|линия|\bгаз|conect|instal|circuito|enchuf/ },
  { t: /\b(a c|ac|aircon|air condition\w*|hvac|furnace|heat pump|mini ?split|central (heat|air)\w*|heating system)\b|кондиц|конд[еи]и |печк|отоплени|\b(aire acondicionado|calefac\w*|calefon de aire|clima artificial)/, not: /thermostat|термостат|termostato|filter|фильтр|filtro|circuit|breaker|outlet|wire|drain|\bline\b|lights?\b|розетк|автомат|линия|линию|провод|кабел|circuito|linea electrica|cable/ },
  // «батарея холодная», "radiator not heating": the heating of the house; a leak of it is still a leak
  { t: /радиатор|\b(radiators?|radiador(es)?)\b/, not: /теч|текут|капа|протек|подтек|leak|drip|fuga|gote|cover|paint|экран|короб|покрас|крас(ить|ка)|cubierta|pint/ },
  { t: /батаре/, with: /холодн|не (гре|нагрев|тепл)|(еле|чуть|едва) (тепл|гре)| теплые |отоплен|воздух|чугун|прокач|стояк|шум|стуч|гуд[ия]|бульк|журч|вентил|кран/, not: /теч|текут|капа|протек|подтек|датчик|дым|пищ|пульт|замок|замк|звонок|резерв|солнеч|тесла|tesla|powerwall|домашн|накопит|машин/ },
  // air ducts, the vent of a dryer (their filter is a job: hvac-filter-replacement)
  { t: /\bdryer (vent|duct)|\b(vent|duct|ductwork)s? clean|\bclean\w* (out )?((my|the|a|our|air|hvac|dryer|bathroom|kitchen) )*(vent|duct)|\bair ducts?\b|(чист|очист)\S* (\S+ )?(вентиляц|воздуховод|вытяж)|(вентиляц|воздуховод|вытяж)\S* (\S+ )?(\S*чист)|воздуховод|\blimpi(ar|eza) (de |del |la |el |los |las |mi )*(ducto|conducto|ventilacion|extractor)|\bductos? de (la |mi )?secadora/, not: /filter|фильтр|filtro|drain|sewer|слив|канализ|desag|drenaj/ },
  { t: /garage (door|opener)|гараж\S* (ворот|двер|дор)|ворот\S* (в |для |от )?гараж|(puerta|porton)\S* (de |del |de la |para )*(garaje|garage|cochera)|porton electrico/, not: /outlet|wire|wiring|circuit|weather|seal|paint|розетк|провод|уплотн|покрас|enchuf|contacto|burlete|pint/ },
  { t: /(house|home|deep|office|apartment|carpet|rug|window|move out) (clean|wash)|clean(ing)? (service|lady|my|the) ?(house|home|apartment)?|(wash|clean)\w* (my |the |our )*(windows|carpets?|rugs?)|\b(maid|housekeep|cleaning lady|upholstery|dry clean)|клининг|убор(к|щ)|убрать(ся)? (в )?(дом|кварт)|мо[ий]к\S* (окон|окна|стекол)|мыть[ея]? окон|мыть окн|помыть окн|(чист|стир)\S* (ковр|ковер|диван|мебел)|химчистк|limpi(ar|eza) (de |del |la |el |mi |para )*(casa|hogar|oficina|departamento|apartamento|alfombra|ventana|vidrio)|lava(r|do) (de )?(la |las |los |mis )?(ventana|vidrio|alfombra)|empleada domestica/, not: /drain|gutter|sewer|pipe|pressure|желоб|водосток|слив|труб|канализ|давлени|canal|desag|drenaj|tuberi/ },
  { t: /\b(pest|rats?|mice|mouse|(cock)?roach\w*|ants|termite\w*|bed ?bugs?|exterminat\w*|wasps?|hornets?|bees|raccoons?|squirrels?|skunks?|fleas|gophers?)\b| крыс| мыш(и|ь|еи|ами)|таракан| мурав|термит| клоп|дезинсек| осы | осин| пчел| блох| енот|\b(plagas?|cucaracha|raton|ratas?|termita|hormiga|chinche|fumiga|avispa|abeja|mapache|pulgas)/, not: /damag|eaten|\bate\b|chew|gnaw|\bholes?\b|beam|wir(e|ing)|screen|балк|съел|перегрыз|погрыз|дыр|провод|сетк|\b(comi|madera|viga|cable|hoyo|agujero|malla)/ },
  { t: /\b(lawn|garden(er|ing)?|landscap\w*|tree (removal|trimming|service|cutting)|(cut|trim|remov\w*|prun\w*)( down)? (a |the |my |some |old )*(trees?|hedges?|bush(es)?|branch(es)?|stump)|stump (grind|remov)\w*|mow(ing)?|sprinklers?|irrigation)\b|газон|садовник|озеленен|(спил|обрез|подрез|подстри|корчев)\S* (\S+ )?(дерев|куст|ветк|пень|пня|траву)|(кос|стри)\S* травы|косить траву|полив|спринклер|\b(jardiner|cesped|podar?|poda de|zacate|pasto\b|(cortar|tumbar|quitar) (el |un |mi )?arbol|aspersor|riego)/, not: /light|lamp|hose|faucet|spigot|outlet|leak|pipe|sewer|sewage|soggy|puddle|backflow|artificial|свет|фонар|кран|шланг|розетк|канализ|труб|теч|луж|искусствен|luz|luces|llave|grifo|manguera|enchuf|fuga|tuberia|alcantar|charco|sintetic/ },
  { t: /\b(movers|moving (company|help|service)|help (me )?mov(e|ing)|mov(e|ing) (a |my |the |some )*(couch|sofa|piano|furniture|boxes))\b|переезд|грузчик|грузоперевоз|пере(воз|вез|нес|нос)\S* (\S+ )?(мебел|вещ|диван|пианино)|\b(mudanza|flete|(mover|cargar) (los |mis |unos )?(muebles|cajas))/ },
  { t: /\b(junk|trash|debris|rubbish|garbage) (remov|haul|pick ?up)|\bhaul(ing)? (away )?(my |the |some |old )*(junk|trash|debris|furniture)|\bdumpster|(вывоз|вывез|выброс)\S* (\S+ )?(мусор|хлам|мебел|вещ|диван)|\b(tirar|recoger|sacar|retirar|botar|llevarse) (la |el |los |las |mi )*(basura|escombro|cascajo|muebles viejos)|^ escombros? $/, not: /disposal|wall|deck|cabinet|стен|pared/ },
  { t: /\bchimney|\bfireplace\b.*\b(clean|sweep|repair|fix)|\b(clean|sweep|repair|fix)\w* (my |the |a |our )*fireplace|дымоход|трубочист|(чист|ремонт)\S* (\S+ )?камин|\b(chimenea|deshollin)/, not: /leak|flash|mantel|tile|stone|\btv\b|roof|\bgas\b|теч|протек|крыш|полк|плитк|телевиз|\bгаз|gote|techo|repisa|azulejo|\btele|\bmont/ },
  { t: /\b(mold|mould|moldy|mouldy|mildew|asbestos|radon|lead (paint|test\w*)|moho|hongos?|asbesto)\b|плесен|грибок|грибк|асбест/, not: /caulk|grout|seal|silicon|shower|\btub\b|crown|trim|strip|frame|baseboard|fan\b|герметик|затирк|силикон| ванн[аыеу] | душ| шв[аоы]|вытяж|вентилятор|lechada|sella|silicon|ducha|tina |banera|regadera|extractor/ },
  { t: /\binsulat|утепл\S* (\S+ )?(чердак|стен|пол |пола|крыш|дом|гараж|мансард|подвал)|теплоизол|\b(aislamiento|aislar)/, not: /door|window|pipe|weather|heater|двер|окн|окон|труб|puerta|ventana|\btub[oe]/ },
  { t: /\b(solar panels?|locked out|security cameras?|surveillance|alarm system|septic|well (pump|water|drilling)|swimming pool|pool (clean|repair|service|pump|heater|leak|filter|install|build|construct)\w*|(clean|repair|fix|fill|build|install) (a |my |the |our )?pool)\b|солнечн\S* (панел|батаре|станц)|захлопну|видеонаблюд|камер\S* наблюд|бассеин|септик|выгребн|скважин|\b(paneles solares|camaras de (seguridad|vigilancia)|(alberca|piscina)s?\b|fosa septica|bomba de pozo|pozo de agua)/, not: /fence|gate|light|outlet|circuit|wir(e|ing)|breaker|new lock|(change|replac|install|rekey)\w* (the |my |a )?(door )?locks?|забор|ограда|свет|розетк|провод|автомат|помен|замен|cerca|luz|luces|enchuf|electric|drain|smell|запах|воня|olor|huele/ },
  // cars, bikes; not a charger, a garage or a driveway for them
  { t: /\b(oil change|flat tire|tire (repair|change|shop)|tow truck|towing|car ?wash|windshield|mechanic|smog check|auto (repair|body|shop|glass)|rent a (car|truck)|truck rental)\b|\b(car|truck)\b.*\b(repair|fix|wash|detail\w*|keys?|locksmith|locked|unlock|battery|brakes?|engine|won t start|wont start|starter)\b|\b(keys?|locksmith|repair|fix|wash|unlock) (for )?(a |my |the )*(car|truck)\b|шиномонтаж|эвакуатор|автосервис|автомеханик|автомо[ий]к|автомобил|автоэлектрик|замена масла|мо[ий]к\S* машин|(помыть|починить|вскрыть|открыть|завести) (\S+ )?(машину|авто) |\b(llantas?|grua|mecanico|cambio de aceite|autolavado)\b|\b(lavar|lavado|arreglar|reparar|pintar|abrir|llaves?|cerrajero)( \w+){0,3} (carro|coche|auto|camioneta)\b/,
    not: /charg|\bev\b|tesla|garage|driveway|carport|\bport\b|gate|fence|wall|\bhit\b|зарядк|гараж|ворот|забор|парковк|cargador|garaje|cochera|porton|cerca|pared|choco|entrada|presion/ },
  { t: /\b(e ?bike|bike|bicycle)s?\b|велосипед|\b(bicicleta|bici)\b/, with: /repair|fix|flat|tune|brake|broke|ремонт|почин|слома|\b(repara|arregl|ponch)/, not: /exercise|stationary|peloton|rack|hook|hang|shelf|тренаж|крепл|повес|крюк|estatica|ejercicio|colgar|gancho/ },
  // what stands on a table: telephones, computers, a television (hanging it is a job)
  { t: /\b(phones?|iphone|ipad|cellphone|smartphone|laptop|macbook|computer|printer|playstation|xbox|tv|television|piano|sewing machine|watch)\b|телефон|аифон|ноутбук|компьютер|планшет|принтер|телевизор|пианино|швеин\S* машин|\b(celular|telefono|computadora|laptop|impresora|televisor|television|maquina de coser)/,
    with: /\b(repair|fix\w*|broken?|crack\w*|virus|tun(e|ing)|won ?t (turn on|start|charge)|not working|no picture)\b|ремонт|почин|чинит|слома|разбил|настро|не (включ|работа|показыв)|\b(repara|arregl|afina|rot[oa]\b|no (prende|enciende|funciona))/,
    not: /mount|wall|hang|hung|outlet|jack|cable|cord|wir(e|ing)|bracket|hole|charger|drywall|doorbell|desk|stand|light|стен|повес|кронштеин|розетк|провод|кабел|крепл|домофон|стол|тумб|дыр|свет|pared|mont|colg|enchuf|contacto|soporte|mesa|escritorio|hoyo|luz/ },
  // no work on a house at all
  { t: /\b(babysit\w*|nann(y|ies)|daycare|child care|caregiver|senior care|dog (walk|groom|train|sit)\w*|pet sit\w*|veterinarian|vet|photographers?|photography|photo ?shoot|videograph\w*|cater(ing|er)|(wedding|birthday|party) (planner|cake|dj|photo\w*|rental|music)|dj|mariachi|massage|haircut|hair ?dresser|barber|manicure|nail salon|makeup artist|tattoo|tutor(ing)?|(piano|guitar|english|spanish|swimming|driving|music|math) (lessons?|teacher|classes)|taxi|uber|airport ride|account(ant|ing)|bookkeep\w*|tax (return|prep\w*|help)|lawyer|attorney|notary|immigration|realtor|real estate|mortgage|translator|dentist|nurse|personal (trainer|chef)|tailor|seamstress|sew(ing)? my|shoe repair|jewelry|web ?(site|design)\w*|architect|interior design\w*|welder|welding)\b/, not: /railing|gate|fence|pipe|kitchen|bath|remodel|nurs(e|ing) (room|call)|paint|wall|lights?\b|outlet|door|sink|floor|install/ },
  { t: / нян[яюие] |бебиситтер|сиделк|выгул|груминг|кинолог|ветеринар| фотограф(а|у|ы|ом)? |видеограф|диджеи|свадьб| торт |массаж|парикмахер|постричь|стрижка (?!газон|трав)|маникюр|педикюр|татуировк|репетитор|уроки |преподавател|учител|такси|бухгалтер| налог|юрист|адвокат|нотариус|риелтор|риэлтор|ипотек|переводчик|стоматолог|зубн\S* врач|медсестр|тренер|шве[ия] |ателье|портно|ремонт (обуви|одежды)|(создать|сделать) саит|программист|архитектор|дизаинер|сварщик|сварочн/, not: /перил|ворот|калитк|забор|труб|кухн|ванн/ },
  { t: /\b(ninera|guarderia|cuidador(a|es)?|cuidar (a )?(mi |un |una )?(mama|papa|abuel\w*|nin\w*|persona\w*)|pase(ar|ador)\w* (de )?(mi |a mi )?perros?|veterinari\w*|fotograf[oa]s?|fotografia (de|para)|banquete\w*|comida para (la )?(fiesta|boda|evento)\w*|pastel (de|para)|mariachi|dj para|masaj\w*|corte de (pelo|cabello)|peluquer\w*|barber\w*|manicur\w*|unas acrilicas|tatuaj\w*|clases de|tutor(a|es)?|profesor(a|es)?|taxi|contador (para|de) impuestos|contador publico|declaracion de impuestos|impuestos|abogad\w*|notari\w*|traductor\w*|dentista|enfermer\w*|entrenador\w*|costurera|sastre|modista|arquitecto|disenador\w*|soldador|soldadura|pagina web)\b/, not: /reja|porton|cerca|baranda|barandal|tuberi|cocina|bano/ },
];
/** True for work that has no pros on the site yet: the page says so and does not offer a wrong job for it. */
export function nobodyFor(query: string | null | undefined): boolean {
  const q = ` ${norm(query ?? '')} `; return NOBODY.some((n) => n.t.test(q) && (!n.with || n.with.test(q)) && !n.not?.test(q));
}
