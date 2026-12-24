// What the words in the search ask for when they name no job: a person ("electrician", "лучший сантехник рядом", "plomero
// barato en San Mateo", "cleaning company"), or work that nobody on the site does ("fridge not cooling", "ремонт кондиционера").
// Works in the browser and on the server, no network. The jobs themselves are found by lib/search.ts.
import { cityIn } from './areas';
import { typoFix, type Trade } from './catalog';
import { norm } from './search';

/** A list of pros asked for in words: the trade (null: any), and the choices those words make in the list. */
export type Asked = { trade: Trade | null; f: string[]; sort: 'near' | 'soon' | 'price' | null; lang: string | null; loc: string | null };

// Sayings of several words that mean one of the words below.
const SAYINGS: [RegExp, string][] = [
  [/handy (man|men|person)|jack of all trades|мастер(а|ов)? (на все руки|на час|по дому)|муж(а|ья)? на час|mil usos/g, 'handyman'], [/near me|close to me|в моем раионе|cerca de mi|mas cercan\w*/g, 'nearest'],
  [/as soon as possible|right (now|away)|24 7|24 hours?|круглосуточно|прямо сеичас|lo antes posible|ahora mismo|de emergencia/g, 'asap'], [/low(est)? (cost|price)s?|не ?дорог[а-я]*|bajo costo|bajo precio/g, 'cheap'],
  [/how much|сколько стоит|cuanto (cuesta|cobra)n?/g, 'cheap'], [/this weekend|на выходн[а-я]*|в выходн[а-я]*|este fin de semana|fin de semana/g, 'weekend'], [/self employed|por su cuenta/g, 'independent'], [/bay area|бэи эриа|беи эриа/g, ' '],
];
const TRADE: [Trade, RegExp][] = [
  ['plumbing', /^(plumber|plumbing|plomer|fontaner|сантехни|пламб|плам[мб]ер)/], ['electrical', /^(electrician|electri[ts]ian|electrican|electrecian|eletric|electrical$|electricist|electric(o|a|os|as)?$|electricidad$|electricity$|электрик|електрик|электромонт|электричеств)/],
  ['handyman', /^(handym[ae]n|handyperson|х[еэа]ндимен|manitas$|milusos$|todologo|разнорабоч|ремонтник)/],
  // "Plumbing contractor" is a plumber: these words count only with no other trade beside them.
  ['construction', /^(contractor|builder|construction$|remodeler|contratista|constructor|albanil|строит|контрактор|(ген)?подрядчик)/],
];
const LANGS: [string, RegExp][] = [['Russian', /^(russian|русск|rus[oa]s?$)/], ['Spanish', /^(spanish|hispan|espanol|испан)/], ['Ukrainian', /^(ukrainian|украин|ucranian)/], ['English', /^(english|англииск|англоязыч|ingles$)/], ['Chinese', /^(chinese|mandarin|cantonese|китаиск|chino$)/]];
/** Any pro, whatever the trade. */
const ANYONE = /^(pros?|professionals?|technicians?|мастер(а|ов|у|ом|ам|ами)?|специалист[а-я]*|профессионал[а-я]*|техник(а|и|ов)?|profesional(es)?|tecnicos?|maestros?|expertos?|experts?)$/;
const COMPANY = /^(compan(y|ies)|firms?|business(es)?|компани[а-я]*|фирм[а-я]*|контор[а-я]*|empresas?|companias?)$/;
const ALONE = /^(independent|private|solo|частн[а-я]*|independientes?|particular(es)?|autonomos?)$/;
// Words that change nothing: every list opens with the best, and the nearest of them.
const PLAIN = new RegExp(`^(${[
  'a|an|the|i|im|we|me|my|our|us|you|your|some|somebody|someone|any|anyone|who|whom|which|is|are|there|here|to|for|in|at|on|of|by|with|and|or|from|can|could|do|does|please|help|hi|hello|need|needs|needed|want|wanted|look|looking|find|finding|search|get|hire|hiring|call|recommend|recommended|recommendations?|suggest|best|top|good|great|nice|honest|reliable|trusted|trustworthy|experienced|qualified|certified|rated|reviews?|local|nearby|near|close|around|area|city|town|home|house|houses|residential|general|services?|works?|jobs?|repairs?|problems?|issues?|speaking|speaks?|list|all|every',
  'мне|я|мы|нам|нас|у|к|ко|в|во|на|с|со|и|или|от|до|для|по|из|за|это|есть|кто|кого|где|какои|какие|как|нужен|нужна|нужно|нужны|надо|ищу|ищем|наити|наидите|наиду|хочу|вызвать|вызов|позвать|позвонить|посоветуите|подскажите|порекомендуите|посоветуи|подскажи|пожалуиста|помогите|помощь|лучш[а-я]*|хорош[а-я]*|надежн[а-я]*|проверенн[а-я]*|опытн[а-я]*|честн[а-я]*|толков[а-я]*|рядом|поблизости|близко|недалеко|возле|около|местн[а-я]*|раион[а-я]*|город[а-я]*|дом|дома|дому|квартир[а-я]*|услуг[а-я]*|работ[а-я]*|ремонт[а-я]*|проблем[а-я]*|отзыв[а-я]*|рекомендаци[а-я]*|говорящ[а-я]*|говорит|язычн[а-я]*|язык[а-я]*|список|все|всех',
  'el|la|los|las|un|una|unos|unas|de|del|en|para|por|a|al|y|o|que|con|mi|mis|yo|necesito|necesitamos|busco|buscamos|buscar|quiero|encontrar|contratar|llamar|alguien|algun|alguna|quien|donde|hay|favor|ayuda|recomiendan?|recomendad[oa]s?|mejor|mejores|buen|buena|buenos|buenas|bueno|confiables?|honest[oa]s?|cerca|cercan[oa]s?|local|locales|zona|ciudad|casa|casas|domicilio|servicios?|trabajos?|reparacion|reparaciones|problemas?|resenas?|hablan?|hable|hablen|habla|lista|todos|todas',
].join('|')})$`);

/**
 * The list the words ask for, or null when any of them says more than who: then they name a job ("electrician outlet"),
 * a person ("plumber Max") or something the search does not know, and nothing is guessed here.
 */
export function whoAsked(query: string | null | undefined): Asked | null {
  const read = (text: string): Asked | null => {
    let q = ` ${norm(text)} `; const out: Asked = { trade: null, f: [], sort: null, lang: null, loc: null }; let who = false;
    const city = cityIn(text), zip = q.match(/ (9[45]\d{3}) /)?.[1];
    if (zip) { out.loc = zip; q = q.replace(zip, ' '); }
    if (city) { out.loc ??= city.name; q = q.replace(new RegExp(` ${norm(city.words)}[а-я]*(?= )`), ' '); }
    for (const [re, w] of SAYINGS) q = q.replace(re, ` ${w} `);
    const f = (k: string) => { if (!out.f.includes(k)) out.f.push(k); }; let builder = false;
    for (const w of q.split(' ').filter(Boolean)) {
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
      else if (!PLAIN.test(w)) return null;
    }
    if (builder) out.trade ??= 'construction';
    return who ? out : null;
  };
  const q = query?.trim(); if (!q || q.length > 80) return null;
  const typed = read(q); if (typed) return typed;
  // "Electritian": only when the words as typed say nothing, so a real word is never bent into a trade.
  const fixed = typoFix(q); return fixed ? read(fixed) : null;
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
// air, garage doors, cleaning, pests, gardens, moving. `t`: the words, `with`: one of these beside them, `not`: a job after all.
const NOBODY: { t: RegExp; with?: RegExp; not?: RegExp }[] = [
  { t: /\b(fridge|refrigerator|freezer|washer|washing machine|dryer|dishwasher|oven|stove|cooktop|microwave)|холодильник|морозил|стирал|сушилк|сушильн|посудомо|дишво?ш|духовк|плит[аыу] |микроволнов|\b(refrigerador|refri|nevera|heladera|congelador|lavadora|secadora|lavavajilla|lavaplatos|lavatrastos|estufa|horno|microonda)/,
    with: /\b(broke|not |doesn t|don t|won t|wont |stopped|error|repair|fix|nois|loud|shak|smok|dead)|слома|не (работает|мороз|холод|охлажд|гре|крут|отжим|суш|включ|запуска|моет|стира)|перестал|шумит|гремит|стучит|прыга|ошибк|почин|ремонт|чинит|\b(rot[oa]s? |descompuest|averiad|no (funciona|enfria|congela|calienta|centrifuga|gira|seca|prende|lava|enciende)|ruido|repara|arregl)/,
    not: /leak|drip|hook|connect|install|replac|clog|drain|circuit|outlet|breaker|hose|water line|supply|tak(e|ing) (a |forever)|теч|капа|подте|подключ|постав|устан|замен|слив|засор|розетк|шланг|автомат|\bfuga|gote|conect|instal|cambi|desag|tapad|enchuf|manguera/ },
  // a part of such a machine: its door, handle, seal, belt
  { t: /\b(fridge|refrigerator|freezer|washer|washing machine|dryer|dishwasher|oven|stove|cooktop|microwave)|холодильник|морозил|стирал|сушилк|посудомо|духовк|микроволнов|\b(refrigerador|refri|nevera|congelador|lavadora|secadora|lavavajilla|lavaplatos|horno|microonda)/,
    with: /\b(door|handle|hinge|seal|gasket|knob|rack|belt|motor|heating element|control board)|дверц|дверк|дверь|ручк|петл|петел|уплотнител|резинк|ремень|ремня|мотор|\b(puerta|manija|bisagra|empaque|perilla|banda|motor)/,
    not: /next to|near|behind|beside|рядом|возле|около|junto|cerca|detras|connect|hook|install|drain|leak|water line|hose|vent|cabinet|outlet|circuit|garage|подключ|устан|слив|теч|шланг|розетк|шкаф|conect|instal|desag|fuga|manguera|enchuf|gabinete/ },
  { t: /\b(a c|ac|aircon|air condition\w*|hvac|furnace|heat pump|mini ?split|central (heat|air)\w*|heating system)\b|кондиц|конд[еи]и |печк|отоплени|\b(aire acondicionado|calefac\w*|calefon de aire|clima artificial)/, not: /thermostat|термостат|termostato|filter|фильтр|filtro|circuit|breaker|outlet|wire|drain|розетк|circuito/ },
  // air ducts, the vent of a dryer (their filter is a job: hvac-filter-replacement)
  { t: /\bdryer (vent|duct)|\b(vent|duct|ductwork)s? clean|\bclean\w* (out )?((my|the|a|our|air|hvac|dryer|bathroom|kitchen) )*(vent|duct)|\bair ducts?\b|(чист|очист)\S* (\S+ )?(вентиляц|воздуховод|вытяж)|(вентиляц|воздуховод|вытяж)\S* (\S+ )?(\S*чист)|воздуховод|\blimpi(ar|eza) (de |del |la |el |los |las |mi )*(ducto|conducto|ventilacion|extractor)|\bductos? de (la |mi )?secadora/, not: /filter|фильтр|filtro|drain|sewer|слив|канализ|desag|drenaj/ },
  { t: /garage (door|opener)|гараж\S* (ворот|двер|дор)|ворот\S* (в |для |от )?гараж|(puerta|porton)\S* (de |del |de la |para )*(garaje|garage|cochera)|porton electrico/ },
  { t: /(house|home|deep|office|apartment|carpet|window|move out) clean|clean(ing)? (service|lady|my|the) ?(house|home|apartment)?|\b(maid|housekeep|cleaning lady)|клининг|убор(к|щ)|убрать(ся)? (в )?(дом|кварт)|мойк\S* окон|мыть окн|помыть окн|limpi(ar|eza) (de |del |la |el |mi |para )*(casa|hogar|oficina|departamento|apartamento|alfombra|ventana)|empleada domestica/, not: /drain|gutter|sewer|pipe|pressure|желоб|водосток|слив|труб|канализ|давлени|canal|desag|drenaj|tuberi/ },
  { t: /\b(pest|rats?|mice|mouse|(cock)?roach\w*|ants|termite\w*|bed ?bugs?|exterminat\w*)\b|крыс|мыш(и|ь|еи)|таракан|мурав|термит|клоп|дезинсек|\b(plagas?|cucaracha|raton|ratas?|termita|hormiga|chinche|fumiga)/ },
  { t: /\b(lawn|garden(er|ing)?|landscap\w*|tree (removal|trimming|service|cutting)|(cut|trim|remove) (a |the |my )?trees?)\b|газон|садовник|озеленен|(спил|обрез|подрез)\S* дерев|\b(jardiner|cesped|podar?|poda de)/, not: /light|lamp|hose|faucet|spigot|outlet|свет|фонар|кран|шланг|розетк|luz|luces|llave|grifo|manguera|enchuf/ },
  { t: /\b(movers|moving (company|help|service)|help (me )?mov(e|ing))\b|переезд|грузчик|\bmudanza/ },
  { t: /\b(solar panel\w*|locked out|security cameras?|surveillance|alarm system|(swimming )?pool (clean|repair|service|pump)\w*)\b|солнечн|захлопну|видеонаблюд|камер\S* наблюд|\b(paneles solares|camaras de seguridad|limpieza de (alberca|piscina))/ },
];
/** True for work that has no pros on the site yet: the page says so and does not offer a wrong job for it. */
export function nobodyFor(query: string | null | undefined): boolean {
  const q = ` ${norm(query ?? '')} `; return NOBODY.some((n) => n.t.test(q) && (!n.with || n.with.test(q)) && !n.not?.test(q));
}
