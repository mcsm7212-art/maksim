// An active gas leak is an emergency, not a job to price: words for it in English, Spanish and Russian.
// Planned gas work ("gas line for a stove", "seismic gas valve") is not matched and opens the normal search.
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
const GAS = [
  // English
  /\bsmell(s|ed|ing)?( of| like)? (natural )?gas\b/, /\bgas (smell|odou?r|leak|is leaking|leaking|hiss)/, /\bleak(ing|s)? gas\b/, /\bhiss(ing)? (sound )?(from|of|near)? ?(the )?gas\b/,
  /\brotten eggs?\b/, /\bsulfur smell\b/,
  // Spanish (accents are removed first)
  /\bhuele a gas\b/, /\bolor a gas\b/, /\bfuga de gas\b/, /\bescape de gas\b/, /\bse (sale|escapa) (el )?gas\b/, /\bhuevo podrido\b/,
  // Russian (ё is read as е)
  /пахнет газом/, /пахнет газ/, /запах газа/, /запах газ/, /утечк[аиуе] газа/, /газ (шипит|пахнет|утекает|травит|идет)/, /травит газ/, /шипит газ/, /тухлых яиц/,
];
/** True when the words describe a gas leak happening now. */
export const gasDanger = (text: string | null | undefined) => { const t = norm(text ?? ''); return t.length > 2 && GAS.some((r) => r.test(t)); };
/** The gas-leak service itself: its page and its search results always show the warning first. */
export const GAS_SERVICES = new Set(['gas-leak-detection-and-repair']);

// Sparks, smoke, a burning smell or water at outlets and wires: a fire or shock risk. Planned work ("smoke detector",
// "spark plug", "arc-fault breaker", "chimney") and a burnt-out bulb ("foco quemado", "el foco se quemó") are taken out first.
const ELEC_SKIP = /\b(smoke|fire|co|carbon monoxide) (detector|alarm|sensor)s?\b|\bfire[- ](rated|resistant|pit|place|extinguisher|sprinkler|stop|block|wall)s?\b|\b(detector|alarma|sensor)(es|s)? (de|contra) (humo|incendios?|fuego|monoxido)\b|(датчик|извещател)\S* (дым|пожар)\S*|(дымов|пожарн)\S* (датчик|извещател|сигнализац)\S*|дымоход\S*|\b(focos?|bombill[oa]s?|lamparas?|bulbos?) (que )?(se (me |le |nos |te )?)?(quemad[oa]s?|fundid[oa]s?|quemo|quemaron|fundio|fundieron)\b|\bse (me |le |nos |te )?(quemo|quemaron|fundio|fundieron) (el |la |los |las |un |una |mi |mis )?(focos?|bombill[oa]s?|lamparas?|bulbos?)\b|\bspark ?plugs?\b|\bsparkl\w*|\barc[- ]?fault\b|\bafci\b|искренн\S*/g;
// Appliances and parts named after water are planned work, not water at the wiring ("water heater and outlet"), and so are a
// leak sensor, a wet bar (a home bar with a sink) and the plug of a drain or a tub.
const WATER_SKIP = /\b(water )?leak (detector|sensor|alarm|monitor)s?\b|\bwet[- ]?bars?\b|\bwet[-/ ]?(dry[- ])?vac(uum)?s?\b|\b(drain|sink|tub|bathtub|bath|basin|pool|spa|freeze|test|cleanout|radiator|oil) plugs?\b|\bwater (heater|softener|filter|sensor|alarm|detector|meter|pump|line|dispenser|fountain|purifier|tank)s?\b|\b(calentador|bomba|filtro|sensor|detector|medidor|suavizador|purificador|tanque)(es)? de agua\b|водонагреват\S*|водопровод\S*|водосток\S*|водоотвод\S*|водоснабж\S*|(?:фильтр|насос|датчик)\S* (?:для )?(?:(?:протечк|затоплени)\S*(?: воды)?|воды)/g;
const WIRE = '(outlets?|sockets?|plugs?|panels?|breakers?|switch(es)?|wires?|wiring|cords?|light fixtures?|ceiling lights?|fixtures?)';
const MOD = '(?:(?:electrical|electric|wall|power|light|kitchen|bathroom|bath|garage|outdoor|outside|exterior|basement|gfci|gfi|usb|extension|main|circuit|breaker|fuse|ceiling|patio|pool) ){0,2}';
const WIRE_ES = '(enchufes?|contactos?|tomacorrientes?|cables?|cableado|tableros?|interruptor(es)?|apagador(es)?|lamparas?|focos?)';
const WIRE_ES_HARD = '(enchufes?|contactos?|tomacorrientes?|cables?|cableado|tableros?|interruptor(es)?|apagador(es)?)'; // no bulbs: "se quemó el foco" is a burnt-out bulb
// JavaScript's \b does not see Cyrillic letters: a Russian word starts after the line start or a non-letter.
const RU = '(?:^|[^а-я])';
const WIRE_RU = `${RU}(?:розетк|провод|электропровод|щит|выключател|автомат|вилк|люстр|светильник|удлинител)`;
const WATER_RU = `${RU}вод(?:а|ои|у|ы|е)(?![а-я])`; // вода, водой (й is read as и), воду, воды, воде; not водонагреватель
// "розетка горит" is a fire; a lamp that "горит" is only on ("не горит люстра" is a common repair), so lights are not in it
const FIRE_RU = `${RU}(?:розетк|провод|электропровод|щит|выключател|автомат|вилк|удлинител)`;
const PREP_RU = '(?:в|во|на|из|с|со|у|около|возле|за|под|над|для|при|от|к|ко|по|без)';
// No look-behind in these patterns: iPhones before iOS 16.4 cannot read it, and the search box would stop working there.
// Wet or damp said of the wiring ("розетка влажная", "сырая розетка"), not of a room after a preposition ("в сырой комнате"):
// such a word gets a mark that no rule reads ("в ъсырой"). "Влажность" (humidity, "датчик влажности") is not wet wiring either.
const AFTER_PREP_RU = new RegExp(`(${RU}${PREP_RU} )(?=мокр|влажн|сыр)`, 'g');
const WET_RU = `${RU}(?:мокр|влажн(?!ост)|сыр(?:ая|ои|ые|ое|ую|ых)(?![а-я]))`;
// "не горит" is joined into one word ("негорит"), so it is no fire; "на кухне горит" keeps its two words.
const NOT_RU = new RegExp(`(${RU})не (?=горит|горят|горел|загор|пылает|пылают|в огне)`, 'g');
const BURNS_RU = '(?:горит|горят|горел[аои]?(?![а-я])|загорел\\S*|загора\\S*|пылает|пылают|в огне)';
const FIRE_RU_RULE = new RegExp(`${FIRE_RU}\\S*(?: [а-я]+){0,2} ${BURNS_RU}|${RU}${BURNS_RU}(?: [а-я]+){0,2}${FIRE_RU}`);
// A light, a lamp or an indicator that "горит" is only on: "горит индикатор на щитке", "после замены выключателя горит свет".
const LIGHT_RU = new RegExp(`${RU}(?:индикатор|подсветк|светодиод|лампочк|ламп|огонек|огоньк|свет|люстр|бра(?![а-я])|экран|дисплеи|фонар|гирлянд|прожектор|ночник|кнопк)`);
/** "розетка горит", "горят провода": each part of the sentence on its own, and a part that names a light is left out. */
const fireRu = (t: string) => t.replace(NOT_RU, '$1не').split(/[,.;:!?()]| и | а | но /).some((part) => !LIGHT_RU.test(part) && FIRE_RU_RULE.test(part));
const ELEC = [
  // English
  /\bspark(s|ing|ed|y)?\b/, new RegExp(`\\barc(s|ing|ed)?\\b.*\\b${WIRE}\\b`), new RegExp(`\\b${WIRE}\\b.*\\barc(s|ing|ed)\\b`),
  new RegExp(`\\b(burning|burnt|burned|melting|melted|scorched|charred) ${MOD}(smell|odou?r|plastic|wires?|outlets?|sockets?|plugs?|cords?|switch(es)?|panels?)\\b`), /\bsmell(s|ing)? (of |like )?(burning|smoke|burnt|melting)\b/,
  new RegExp(`\\bsmok(e|ing|ey)\\b.*\\b${WIRE}\\b`), new RegExp(`\\b${WIRE}\\b.*\\bsmok(e|ing)\\b`), new RegExp(`\\b${WIRE}\\b.*\\b(hot|warm) to (the )?touch\\b`), new RegExp(`\\b${WIRE}\\b.{0,20}\\b(melt(ed|ing|s)?|scorched|charred)\\b`),
  new RegExp(`\\bwater\\b.{0,30}\\b(in|into|onto|on|near|from|behind|out of|around|inside|under|over|through)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  new RegExp(`\\b(leak(s|ing|ed)?|drip(s|ping|ped)?|pour(s|ing|ed)?|spray(s|ing|ed)?)\\b.{0,15}\\b(in|into|onto|on|over|behind|inside|through|near|from|out of|around)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  new RegExp(`\\b${WIRE}\\b.{0,30}\\b(wet|damp|soaked|soaking|waterlogged|submerged|under water|dripping|drips|leaking|full of water|got water|has water)\\b`), new RegExp(`\\b(wet|damp|soaked|flooded) ${MOD}${WIRE}\\b`),
  new RegExp(`\\b${WIRE}\\b.{0,20}\\b(on fire|caught fire|catch(es|ing)? fire|in flames|flames?|burning(?! (out|through)))\\b`), new RegExp(`\\b(fire|flames?)\\b.{0,15}\\b(in|from|at|behind|inside|out of)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  /\belectric(al)? (shock|fire)\b/, /\b(got|get|getting) shocked\b/, /\bshock(s|ed)? me\b/,
  // Spanish (accents are removed first)
  /\bchispa(s|zo|zos)?\b/, /\bchispea(n|ndo)?\b/, /\b(huele|olor) a quemado\b/, new RegExp(`\\bhumo\\b.*\\b${WIRE_ES}\\b`), new RegExp(`\\b${WIRE_ES}\\b.*\\b(humo|quemad|se quem|derriti|caliente|en llamas|fuego|incendi)`), new RegExp(`\\b(fuego|llamas|incendio)\\b.{0,15}\\b(en|del|de la|desde|detras de|dentro de)\\b (el |la |los |las |un |una |mi |mis )?${WIRE_ES}\\b`),
  new RegExp(`\\bse (me |le |nos |te )?(quemo|quemaron|esta quemando|estan quemando|derritio|derritieron|incendio|prendio)\\b.{0,15}\\b(el |la |los |las |un |una |mi |mis )?${WIRE_ES_HARD}\\b`),
  new RegExp(`\\bagua\\b.{0,30}\\b(en|dentro de|sobre|cerca de|del|de la|al|a la|por|detras de|junto a)\\b (el |la |los |las |un |una |mi |mis )?${WIRE_ES}\\b`),
  new RegExp(`\\b${WIRE_ES}\\b.{0,20}\\b(mojad[oa]s?|con agua|gotea\\w*|se moj(o|aron|a|an))\\b`), new RegExp(`\\b(mojad[oa]s?|se moj(o|aron))\\b.{0,20}\\b${WIRE_ES}\\b`),
  /\b(descarga|toque) electric/, /\bme (dio|da) (toques?|corriente|una descarga)\b/,
  // Russian (ё is read as е, й as и)
  /(?:^|[^а-я])искр/, /гарью/, /запах гари/, /пахнет горел/, /запах горел/, /оплав/, new RegExp(`${RU}дым.*${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*.*${RU}дым`),
  new RegExp(`${WIRE_RU}\\S* (горяч|греется|нагрева|плавится)`),
  // water at the wiring: "вода в розетке", "вода попала на проводку", "розетка мокрая", "мокрая розетка", "залило щиток"
  new RegExp(`${WATER_RU}.{0,30}${RU}(?:в|во|на|из|по|с|со|под|у|около|возле|за)(?: [а-я]+)?${WIRE_RU}`),
  new RegExp(`${WIRE_RU}\\S*.{0,30}(?:${WATER_RU}|${RU}намок|${RU}капа|${WET_RU})`),
  new RegExp(`${RU}(?:капа|капле|теч|протека|протек|льет|льется|сочит)\\S*.{0,20}${RU}(?:в|во|на|по|под|над|у|около|возле|за|из|с|со)(?: [а-я]+)?${WIRE_RU}`),
  // fire or flames at the wiring: "огонь из розетки", "из розетки пламя"
  new RegExp(`${RU}(?:огонь|огня|огнем|пламя|пламени)(?![а-я]).{0,20}${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*.{0,20}${RU}(?:огонь|огня|огнем|пламя|пламени)(?![а-я])`),
  new RegExp(`(?:${RU}намок|${WET_RU})\\S*.{0,15}${WIRE_RU}`),
  new RegExp(`${RU}зали(?:л|ва|т)\\S*.{0,20}${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*.{0,20}${RU}зали(?:л|ва|т)`), /(бьет|ударил\S*|бьется) током/,
];
// Water spreading fast: a burst pipe or a flood. "Flood light", a flood sensor and leak protection are planned jobs.
const FLOOD_SKIP = /\bflood[- ]?(lights?|lamps?|sensors?|alarms?|detectors?|zones?|insurance|vents?|barriers?|gates?)\b|\b(sensor|detector|alarma)(es)? de (inundacion|agua|fugas?)\b|датчик\S* (протечк\S*|затоплени\S*|воды)|от (протечек|затоплени\S*|потоп\S*)/g;
const FLOOD = [
  /\bflood(ed|ing|s)?\b/, /\bburst(ing)? (pipe|water line|supply line|hose)\b/, /\bpipe (has )?(burst|broke|exploded|split)\b/,
  /\bwater (is )?(everywhere|pouring|gushing|spraying|spreading)\b/, /\bwater (pouring|gushing|coming) (through|from) (the )?ceiling\b/,
  /\binunda(cion|do|da|ndo)\b/, /\bse (esta )?inund/, /\b(tubo|tuberia|cano|caneria) (roto|rota|revento|reventad[oa])\b/, /\bse revento\b/, /\bagua por todos lados\b/,
  /потоп/, /затоп/, /прорвал/, /лопнул\S*.*труб/, /труб\S*.*лопнул/, /хлещет/, /заливает/, /залило/, /(льется|льет) с потолка/,
];
/** True when the words describe sparks, smoke, a burning smell or water at wiring: fire or shock risk. */
export const elecDanger = (text: string | null | undefined) => { const t = norm(text ?? '').replace(ELEC_SKIP, ' ').replace(WATER_SKIP, ' ').replace(AFTER_PREP_RU, '$1ъ'); return t.length > 2 && (ELEC.some((r) => r.test(t)) || fireRu(t)); };
/** True when the words describe a burst pipe or water spreading fast. */
export const floodDanger = (text: string | null | undefined) => { const t = norm(text ?? '').replace(FLOOD_SKIP, ' '); return t.length > 2 && FLOOD.some((r) => r.test(t)); };
/** Which first-minutes warning the words need: gas first, then fire or shock, then water. */
export const dangerOf = (text: string | null | undefined): 'gas' | 'elec' | 'flood' | null => (gasDanger(text) ? 'gas' : elecDanger(text) ? 'elec' : floodDanger(text) ? 'flood' : null);
