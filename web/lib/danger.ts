// An active gas leak is an emergency, not a job to price: words for it in English, Spanish and Russian.
// Planned gas work ("gas line for a stove", "seismic gas valve") is not matched and opens the normal search.
const norm = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
const GAS = [
  // English
  /\bsmell(s|ed|ing)?( of| like)? (natural gas|gas|propane|methane)\b/, /\b(gas|propane) (smell|odou?r|leak(?!ing water)|is leaking(?! water)|leaking(?! water)|hiss)/,
  /\b(?:gas|propane) (?:line|pipe|valve|meter|stove|range|oven|furnace|heater|dryer|hose|tank|fitting)s? (?:is |are |has a |has )?(?:leak(?!ing water)|leaking(?! water)|hissing|hiss)/,
  /\bleak (?:in|from|at|on) (?:the |my |our |a )?gas (?:line|pipe|valve|meter|stove|range|oven|hose|fitting)/, /\bodou?r of (?:natural )?gas\b/,
  /\bleak(ing|s)? gas\b(?! water heater)/, /\bhiss(ing)? (sound )?(from|of|near)? ?(the )?gas\b/, /\brotten eggs?\b/, /\b(sulfur|sulphur) (smell|odou?r)\b/, /\bsmell(s|ed|ing)?( of| like)? (sulfur|sulphur)\b/,
  // Spanish (accents are removed first)
  /\bhuele (mucho |muy fuerte |fuerte )?a gas\b/, /\bhuelo (a )?gas\b/, /\bolor (fuerte |intenso )?a gas\b/, /\bse (me |nos |le )?estan? (escapando|saliendo|fugando) (el )?gas\b/,
  /\bfuga de gas\b/, /\bescape de gas\b/, /\bse (me |nos |le |te )?(sale|escapa|fuga) (el )?gas\b/, /\b(?:sale|salia|esta saliendo) gas\b/, /\bhuevos? podridos?\b/,
  // Russian (ё is read as е; "не пахнет газом", "не идёт газ" are joined into one word first and do not match)
  /(?:^|[^а-я])пахнет (?:природным )?газом/, /(?:^|[^а-я])пахнет газ/, /запах (?:природного )?газа/, /запах газ/, /утечк[аиуе] (?:природного )?газа/,
  /(?:^|[^а-я])газ (шипит|пахнет|утекает|травит|идет)/, /(?:^|[^а-я])(?:утекает|идет) газ(?![а-я])/, /(?:^|[^а-я])(?:травит|шипит|пропуска\S*) газ(?:ов[а-я]*)?(?![а-я])/,
  /(?:^|[^а-я])газов\S* (?:кран|труб\S*|счетчик\S*|баллон\S*|шланг\S*|вентил\S*|плит\S*|колонк\S*) (?:травит|пропуска(?:ет|ют|л|ла|ло|ли)?(?![а-я])(?! (?:вод|воздух)))/, /(?:^|[^а-я])газом (?:пахнет|воняет|несет)/,
  /(?:^|[^а-я])(?:воняет|несет) газом/, /тухл\S* яиц/,
];
const GAS_NOT_RU = /(^|[^а-я])не (?=(?:пахнет|воняет|несет|идет|утекает|пропуска|травит|шипит))/g; // "не пахнет газом" is joined: no leak
// A gas or carbon-monoxide alarm going off is an emergency too ("CO alarm going off", "suena el detector de gas",
// "датчик газа постоянно пищит"); one that is not going off ("not going off", "no suena", "не сработал") is not.
const GAS_DEVICE_EN = '(?:natural gas|gas|methane|propane|co|carbon monoxide)(?: line| pipe)?(?: leak)? (?:detector|sensor|alarm|monitor|detection system)s?';
const ON_EN = '(?:(?:found|finds|detected|is showing|showing|shows|showed) an? (?:gas )?leak|won\'?t stop(?! chirp)|will not stop(?! chirp)|doesn\'?t stop(?! chirp)|does not stop(?! chirp)|keeps going off|going off|goes off|went off|gone off|beep(?:s|ing|ed)?|buzz(?:es|ing|ed)?|sounding|sounded|alarming|triggered|activated|ringing|blaring|screaming|detected|is detecting|detecting)';
const GAS_DEVICE_ES = '(?:detector|alarma|sensor)(?:es|s)? de (?:fugas? de )?(?:gas|monoxido)';
const ON_ES = '(?:suena|suenan|sonar|sono|sonaron|sonando|pita|pitan|pitar|pito|pitando|se activo|se activaron|se disparo|se dispararon|se ha activado|se han activado|se ha disparado|se han disparado|se prendio|se encendio|activad[oa]s?|detecto)';
const GAS_DEVICE_RU = '(?:газов\\S* (?:датчик|сигнализац|сигнализатор)\\S*|(?:датчик|сигнализац|сигнализатор|газоанализатор)\\S*(?: утечки)?(?: угарного| природного)? газа|(?:датчик|сигнализац|сигнализатор)\\S* (?:со|co)(?![а-яa-z])|газоанализатор\\S*)';
const ON_RU = '(?:сработал\\S*|срабатывает(?![а-я])|пищит(?![а-я])|пищат(?![а-я])|запищал\\S*|звенит(?![а-я])|зазвенел\\S*|орет(?![а-я])|воет(?![а-я])|завыл\\S*|гудит(?![а-я])|загудел\\S*|сигналит(?![а-я])|сигналят(?![а-я])|подает (?:звуковои )?сигнал\\S*|подают (?:звуковои )?сигнал\\S*|(?:начал|стал)\\S* (?:пищать|звенеть|сигналить|выть|гудеть)|не (?:перестает|прекращает) (?:пищать|звенеть|сигналить|выть|гудеть))';
const GAS_NOT = [
  new RegExp(`\\b(?:not|never|isn'?t|wasn'?t|didn'?t|doesn'?t|won'?t|don'?t|hasn'?t|haven'?t|hadn'?t|stopped|quit)(?: (?!stop)[a-z]+)? ${ON_EN}`, 'g'), // "won't stop beeping" is still beeping
  /\bno (?:natural gas|gas|co|carbon monoxide|methane|propane)(?: leak)? (?:was |is |has been )?detected\b/g,
  new RegExp(`\\bno (?:esta |estan |ha |han )?${ON_ES}|\\b(?:dejo|dejaron|paro|pararon|ha dejado|han dejado) de (?:sonar|pitar)\\b`, 'g'),
  new RegExp(`((?:^|[^а-я]))не (?=${ON_RU})`, 'g'), // joined into one word: "несработал" is no alarm
  // no leak found, no gas smell ("the test found no leaks", "didn't find a leak", "no gas smell", "no huele a gas", "утечка не обнаружена")
  /\bno (?:gas |propane )?leaks? (?:was |were )?(?:found|detected)\b|\b(?:found|finds|showed|shows|showing|detected) no (?:gas )?leaks?\b|\b(?:didn'?t|did not|doesn'?t|does not|hasn'?t|has not) (?:find|show|detect)(?: an?| any)?(?: gas)?(?: leaks?)?\b|\bno (?:gas|propane) (?:smell|odou?r)\b|\bno (?:smell|odou?r) of (?:natural )?(?:gas|propane)\b|\b(?:don'?t|do not|doesn'?t|does not|can'?t|cannot|didn'?t|did not) smell(?: like| of)? (?:any )?(?:natural )?(?:gas|propane)\b|\bno huele a gas\b|\bsin (?:olor a gas|fugas?)\b|\bno (?:se )?(?:encontr|detect)\w* (?:ninguna )?fugas?\b|(?:^|[^а-я])(?:утечк\S* (?:газа )?не (?:обнаружен|выявлен|найден)\S*|не (?:нашл|нашел|обнаружил|выявил)\S*(?: утечк\S*)?(?: газа)?|без утечк\S*)/g,
];
const GAS_ALARM_ON = [
  new RegExp(`\\b${GAS_DEVICE_EN}(?:'s)?(?:,? [a-z']+){0,4},? ${ON_EN}\\b`), /\b(?:natural gas|gas|co|carbon monoxide|methane|propane) (?:leak )?(?:was |is |has been )?detected\b/,
  new RegExp(`\\b(?:beeping|sounding|blaring|ringing|buzzing) (?:[a-z]+ ){0,2}${GAS_DEVICE_EN}\\b`),
  new RegExp(`\\b${GAS_DEVICE_ES}\\b.{0,25}\\b${ON_ES}\\b`), new RegExp(`\\b${ON_ES} (?:el |la |los |las |mi |mis )?${GAS_DEVICE_ES}\\b`),
  new RegExp(`(?:^|[^а-я])${GAS_DEVICE_RU}(?:,? [а-я]+){0,3},? ${ON_RU}`), new RegExp(`(?:^|[^а-я])${ON_RU}(?: [а-я]+){0,2} ${GAS_DEVICE_RU}`),
];
// Installing, replacing or buying a gas sensor is planned work ("install a gas leak sensor"): with such a word the sensor's name
// is taken out before the leak words are read. Without one ("gas leak detector found a leak") the leak words still count.
const GAS_SENSOR = /\b(natural gas|gas|propane|methane)( line| pipe)?( leak)? (detector|sensor|alarm|monitor)s?\b|\b(gas|propane)( leak)? detection systems?\b|систем\S* (?:контроля|обнаружения|защиты от) утечк\S* газа|\b(detector|alarma|sensor)(es|s)? de (fugas? de )?gas\b|(газов\S* )?(датчик|сигнализатор|сигнализац|газоанализатор)\S*( утечки)?( газа)?/g;
const GAS_PLANNED = /\b(install\w*|replac\w*|mount\w*|set up|setup|buy\w*|new|add|adding|recommend\w*|price|cost|quote|upgrade\w*|hardwir\w*|hard-wir\w*|put in|swap\w*)\b|\bhow much\b|\b(?:need|needs|needed|want|wants|looking for)(?: to (?:install|replace|buy|get|add|put in))? (?:a |an |new |another |some )*(?=(?:natural gas|gas|propane|methane|co|carbon monoxide)(?: line| pipe)?(?: leak)? (?:detector|sensor|alarm|monitor|detection system))|\b(?:necesito|necesita|necesitamos|busco|buscamos|quiero)(?: (?:un|una|unos|unas|nuevo|nueva))* (?=(?:detector|alarma|sensor)(?:es|s)? de)|\b(instalar|instalacion|cambiar|cambio|reemplaz\w*|poner|colocar|comprar|nuev[oa]s?|montar|presupuesto|precio|cuanto (cuesta|vale|cobran))\b|(?:^|[^а-я])(?:установ|постав|замен|поменя|монтаж|подключ|купить|покупк|нужен|нужна|нужны|новы|нова|подобрать|цена|стоимост|сколько стоит)/;
// A leak test of a new gas line is planned work too.
const GAS_TEST = /\b(?:gas|propane) (?:line |pipe |tank )?(?:leak|pressure) (?:test|testing|check|inspection)s?\b|\b(?:prueba|inspeccion) de (?:fugas? de )?gas\b|опрессовк\S*( газ\S*)?|проверк\S* (?:герметичност\S*|на утечк\S*)( газ\S*)?/g;
// A sensor that is broken, checked or out of battery is a job too ("gas leak sensor is broken", "проверить датчик утечки газа").
const GAS_SENSOR_JOB = /\b(broken|broke|not working|isn'?t working|doesn'?t work|does not work|stopped working|won'?t turn on|dead|batter(y|ies)|chirp\w*|check\w*|test\w*|inspect\w*|repair\w*|fix\w*|servic\w*|calibrat\w*|expired)\b|\b(no funciona|descompuest[oa]s?|rot[oa]s?|revisar|revision|probar|prueba|reparar|arreglar|bateria|pilas?)\b|(?:^|[^а-я])(?:не работа|сломал|сломан|провер|ремонт|почин|батаре|калибр)/;
// ...but a test or a check that found a leak is a leak ("the gas leak check found a leak", "failed the pressure test").
const GAS_FOUND = /\b(found|finds|showed|shows|showing|detected|failed|fails)\b|\b(encontr\w*|detecto|detectaron|fallo)\b|(?:^|[^а-я])(?:нашл|нашел|обнаружил|выявил|показал|не прошл)/;
// Water that smells of rotten eggs or sulfur is the water, not a gas leak ("hot water smells like rotten eggs"); a water heater
// that smells of it may be a gas leak and still warns.
const GAS_WATER_SMELL = new RegExp([
  "\\b(?:hot |cold |tap |well |drinking |shower |faucet |sink |city )?water\\b(?! heater| tank| softener)",
  "(?: (?:from|in|out of|at|coming out of|coming from) (?:the |my |our |a )?(?:tap|taps|faucet|faucets|shower|showers|sink|sinks|kitchen sink|bathroom sink|well|house|home|apartment|condo|kitchen|bathroom|pipes|tub|bathtub|filter|softener))?",
  "(?: (?:is|looks|tastes|seems|turned|became|comes out) [a-z]+(?:,? and|,)?)?(?: (?:now|still|also|really|suddenly|always|sometimes|definitely|kind of|sort of|(?:is |has )?(?:started|starts|starting|began|begins|beginning)(?: to)?))*",
  " (?:(?:smells?|smelling|smelled|stinks?|has an? (?:smell|odou?r))(?: like| of)? (?:sulfur|sulphur|rotten eggs?)\\b|has an? (?:sulfur|sulphur|rotten eggs?) (?:smell|odou?r)\\b)",
  "|\\b(?:sulfur|sulphur|rotten eggs?)(?: smell| odou?r)? (?:in|from) (?:the |my |our )?(?:hot |cold |tap |well |drinking )?water\\b(?! heater| tank)",
  "|\\bagua\\b(?: caliente| fria| potable| del pozo| de la llave| del grifo)?(?: (?:de|en|del|de la|de mi|en mi|en la|en el) (?:mi |la |el |nuestra |nuestro )?(?:casa|departamento|apartamento|llave|grifo|regadera|ducha|pozo|cocina|bano|tuberia|tina|fregadero|lavabo|lavamanos|filtro))?",
  "(?: (?:esta|sale|se ve) [a-z]+(?:,? y|,)?)?(?: (?:ahora|todavia|tambien|siempre|a veces|ya))* (?:huele|apesta|tiene olor) a (?:huevos? podridos?|azufre)\\b",
  "|(?:^|[^а-я])(?:горяч\\S* |холодн\\S* |питьев\\S* )?вод(?:а|ы|у|е|ои)(?![а-я])(?: (?:в|из|из-под|на|после) (?:нашеи |нашем |моеи |моем )?(?:квартир|дом|кран|душ|скважин|колод|кухн|ванн|труб|бане|систем|фильтр|смесител|раковин)[а-я]*)?",
  "(?: (?:мутн|желт|ржав|коричнев|бел|странн|плох|грязн)[а-я]*(?:,? и|,)?)?(?: (?:теперь|сильно|очень|иногда|всегда|снова|опять|стала|начала|тоже|еще|уже))* (?:пахнет|воняет|отдает|запахла|завоняла|пахла|воняла|пахнуть|вонять) (?:тухл\\S* яиц\\S*|сероводород\\S*)",
  "|(?:тухл\\S* яиц\\S*|сероводород\\S*)(?: [а-я]+)? (?:от|из|в) (?:горяче\\S* |холодно\\S* |питьево\\S* )?вод(?:ы|е|ои)(?![а-я])",
].join(''), 'g');
/** True when the words describe a gas leak happening now. */
export const gasDanger = (text: string | null | undefined) => {
  const t = norm(text ?? ''); if (t.length <= 2) return false;
  const said = GAS_NOT.reduce((x, r, i) => x.replace(r, i === 3 ? '$1не' : ' '), t).replace(/ {2,}/g, ' ');
  if (GAS_ALARM_ON.some((r) => r.test(said))) return true;
  // "calentador de agua" is a water heater: its smell is not the water's
  let calm = said.replace(GAS_NOT_RU, '$1не').replace(/\b(calentador|tanque|termotanque|boiler)( de)? agua\b/g, '$1').replace(GAS_WATER_SMELL, ' ');
  if (!GAS_FOUND.test(calm)) calm = calm.replace(GAS_TEST, ' ');
  // the sensor is planned work, a repair, or said not to go off ("not going off", "не сработал"): its name is taken out first
  if (said !== t || GAS_PLANNED.test(calm) || GAS_SENSOR_JOB.test(calm)) calm = calm.replace(GAS_SENSOR, ' ');
  return GAS.some((r) => r.test(calm));
};
/** The gas-leak service itself: its page and its search results always show the warning first. */
export const GAS_SERVICES = new Set(['gas-leak-detection-and-repair']);

// Sparks, smoke, a burning smell or water at outlets and wires: a fire or shock risk. Planned work ("smoke detector",
// "spark plug", "arc-fault breaker", "chimney") and a burnt-out bulb ("foco quemado", "el foco se quemó") are taken out first.
const ELEC_SKIP = /\b(smoke|fire|co|carbon monoxide)((?: ?\/ ?| ?& ?| and | or |-)(smoke|co|carbon monoxide))? (detector|alarm|sensor)s?\b|\bfire[- ](rated|resistant|pit|place|extinguisher|sprinkler|stop|block|wall)s?\b|\b(detector|alarma|sensor)(es|s)? (de|contra) (humo|incendios?|fuego|monoxido)\b|(датчик|извещател)\S* (дым|пожар)\S*|(дымов|пожарн)\S* (датчик|извещател|сигнализац)\S*|дымоход\S*|\b(focos?|bombill[oa]s?|lamparas?|bulbos?)( (de|del|de la|de mi) [a-z]+)? (que )?(ya )?(se (me |le |nos |te )?|esta |estan |quedo |quedaron )?(quemad[oa]s?|fundid[oa]s?|quemo|quemaron|fundio|fundieron)\b|\bse (me |le |nos |te )?(quemo|fundio) (el |la |los |las |un |una |mi |mis )?(focos?|bombill[oa]s?|lamparas?|bulbos?)\b|\bse (me |le |nos |te )?(quemaron|fundieron) (el |la |los |las |un |una |mi |mis )?(focos?|bombill[oa]s?|lamparas?|bulbos?)\b(?! (y|e) (el |la |los |las |un |una |unos |unas |mi |mis |su |sus )?(enchufe|contacto|tomacorriente|cable|tablero|interruptor|apagador)(s|es)?\b(?! (funciona|funcionan|sirve|sirven|anda|andan|esta|estan|no|sigue|siguen|queda|quedo|todavia|aun|bien|si)\b))|\bspark ?plugs?\b|\bsparkl\w*|\barc[- ]?fault\b|\bafci\b|искренн\S*/g;
// Appliances and parts named after water are planned work, not water at the wiring ("water heater and outlet"), and so are a
// leak sensor, a wet bar (a home bar with a sink) and the plug of a drain or a tub.
const WATER_SKIP = /\b(water )?leak (detector|sensor|alarm|monitor)s?\b|\bwet (areas?|locations?|rated|listed)\b|\bweather[- ]?proof\b|(?:защит\S*|защищ\S*) от (?:воды|влаги|брызг)|влагозащищ\S*|водонепроницаем\S*|влагостойк\S*|\b(sensor|detector|alarma)(es|s)? de fugas?( de agua)?\b|\bwet[- ]?bars?\b|\bwet[-/ ]?(dry[- ])?(shop[- ]?)?vac(uum)?s?\b|\b(drain|sink|tub|bathtub|bath|basin|pool|spa|freeze|test|cleanout|radiator|oil) plugs?\b|\bwater (heater|softener|filter|sensor|alarm|detector|meter|pump|line|dispenser|fountain|purifier|tank)s?\b|\b(calentador|bomba|filtro|sensor|detector|medidor|suavizador|purificador|tanque)(es)? de agua\b|водонагреват\S*|водопровод\S*|водосток\S*|водоотвод\S*|водоснабж\S*|(?:фильтр|насос|датчик)\S* (?:для )?(?:(?:протечк|затоплени)\S*(?: воды)?|воды)/g;
const WIRE = '(outlets?|sockets?|plugs?|panels?|breakers?|switch(es)?|wires?|wiring|cords?|light fixtures?|ceiling lights?|fixtures?|power strips?|surge protectors?|recessed lights?|can lights?|ceiling fans?|junction box(es)?)';
const MOD = '(?:(?:electrical|electric|wall|power|light|kitchen|bathroom|bath|garage|outdoor|outside|exterior|basement|gfci|gfi|usb|extension|main|circuit|breaker|fuse|ceiling|patio|pool) ){0,2}';
const WIRE_ES = '(enchufes?|contactos?|tomacorrientes?|cables?|cableado|tableros?|interruptor(es)?|apagador(es)?|lamparas?|focos?|bombill[oa]s?)';
const WIRE_ES_HARD = '(enchufes?|contactos?|tomacorrientes?|cables?|cableado|tableros?|interruptor(es)?|apagador(es)?)'; // no bulbs: "se quemó el foco" is a burnt-out bulb
// JavaScript's \b does not see Cyrillic letters: a Russian word starts after the line start or a non-letter.
const RU = '(?:^|[^а-я])';
const WIRE_RU = `${RU}(?:розетк|провод|электропровод|(?:электро)?щит|выключател|автомат|вилк|люстр|светильник|удлинител)`;
const WATER_RU = `${RU}вод(?:а|ои|у|ы|е)(?![а-я])`; // вода, водой (й is read as и), воду, воды, воде; not водонагреватель
// "розетка горит" is a fire; a lamp that "горит" is only on ("не горит люстра" is a common repair), so lights are not in it
const FIRE_RU = `${RU}(?:розетк|провод|электропровод|(?:электро)?щит|выключател|переключател|автомат|вилк|удлинител)`; // not in WIRE_RU: a shower diverter is a "переключатель" too
const PREP_RU = '(?:в|во|на|из|с|со|у|около|возле|за|под|над|для|при|от|к|ко|по|без)';
// leaking, as verbs: "течёт", "капает", "протекает" (not "в течение дня")
const LEAK_RU = '(?:капа|капле|течет|текут|тек(?:ла|ло|ли)?(?![а-я])|течь(?![а-я])|протека|протек|подтека|подтек|льет|льется|льют|сочит)';
// up to N words in the same part of the sentence ("и", "а", "но" start a new part)
const WORDS_RU = (n: number) => `(?: (?!(?:и|а|но)(?![а-я]))[а-я]+){0,${n}}`;
// the same, without a preposition: "пламя идёт прямо из розетки", but not "огонь на плите возле розетки" (the fire is on the stove)
const WORDS_NP_RU = (n: number) => `(?: (?!(?:и|а|но|в|во|на|у|за|под|над|около|возле|при|с|со|из|от|к|по)(?![а-я]))[а-я]+){0,${n}}`;
const FLAME_WIRE_RU = `${RU}(?:розетк|провод|электропровод|(?:электро)?щит|выключател|переключател|автомат|вилк|люстр|светильник|удлинител)`;
const FLAME_PREP_RU = '(?:из|из-под|из-за|в|во|от|на|у|за|под|над|по|возле|около|рядом с)';
// No look-behind in these patterns: iPhones before iOS 16.4 cannot read it, and the search box would stop working there.
// Wet or damp said of the wiring ("розетка влажная", "сырая розетка"), not of a room after a preposition ("в сырой комнате"):
// such a word gets a mark that no rule reads ("в ъсырой"). "Влажность" (humidity, "датчик влажности") is not wet wiring either.
const DAMP_PLACE_RU = '(?:комнат|помещени|ванн|санузл|санузел|душев|туалет|подвал|погреб|гараж|кухн|бан[еиюя]|саун|прачечн|кладов|теплиц|климат|зон|мест|услови|сред|воздух|погод|дом(?:а|е|у|ом|ах|ик[а-я]*)?(?![а-я])|коридор|сара|балкон|лоджи|квартир|здани|подъезд|чердак|веранд|террас|двор|склад|мастерск)';
const ADJ_RU = '(?:[а-я]+(?:ои|ыи|ии|еи|ом|ых|ая|ое|ые|ую|ым|ыми|ем|их|им|ими|яя|ее|юю|ого|его|ому|ему) )?'; // "кухонной" (й is read as и)
const AFTER_PREP_RU = new RegExp(`(${RU}${PREP_RU} (?:очень |слишком |постоянно |всегда |немного |сильно |довольно )?)(?=(?:мокр|влажн|сыр)[а-я]* ${ADJ_RU}${DAMP_PLACE_RU})`, 'g');
const WET_RU = `${RU}(?:мокр|влажн(?!ост)|сыр(?:ая|ои|ые|ое|ую|ых|ом|ым|ого|ому|ыми|ыи)(?![а-я]))`;
// "не горит" is joined into one word ("негорит"), so it is no fire; "на кухне горит" keeps its two words.
const NOT_RU = new RegExp(`(${RU})не (?=горит|горят|горел|загор|пылает|пылают|в огне)`, 'g');
const BURNS_RU = '(?:горит|горят|горел[аои]?(?![а-я])|загорел\\S*|загора\\S*|пылает|пылают|в огне)';
const FIRE_RU_RULE = new RegExp(`${FIRE_RU}\\S*(?: [а-я]+){0,2} ${BURNS_RU}|${RU}${BURNS_RU}(?: [а-я]+){0,2}${FIRE_RU}`);
// A light, a lamp or an indicator that "горит" is only on: "горит индикатор на щитке", "после замены выключателя горит свет".
const LIGHT_RU = new RegExp(`${RU}(?:индикатор|подсветк|светодиод|лампочк|ламп|огонек|огоньк|свет|люстр|бра(?![а-я])|экран|дисплеи|фонар|гирлянд|прожектор|ночник|кнопк)`);
/** "розетка горит", "горят провода": each part of the sentence on its own, and a part that names a light is left out. */
const fireRu = (t: string) => t.replace(NOT_RU, '$1не').replace(/(выключател\S*|переключател\S*)(?: для)? света(?![а-я])/g, '$1') // a light switch is wiring
  .split(/[,.;:!?()]| и | а | но /).some((part) => !LIGHT_RU.test(part) && FIRE_RU_RULE.test(part));
const ELEC = [
  // English
  /\bspark(s|ing|ed|y)?\b/, new RegExp(`\\barc(s|ing|ed)?\\b.*\\b${WIRE}\\b`), new RegExp(`\\b${WIRE}\\b.*\\barc(s|ing|ed)\\b`),
  new RegExp(`\\b(burning|burnt|burned|melting|melted|scorched|charred) ${MOD}(smell|odou?r|plastic|${WIRE})\\b`),
  /\b(outlets?|sockets?|plugs?|switch(es)?|panels?|breakers?|cords?|power strips?|surge protectors?)( [a-z]+){0,2}(?:,? (?:but|and|though))?(?: it| they)?(?: is|'s| are|'re| feels| feel| gets| get| is getting| getting| got| keeps getting| became| becomes| runs| running)(?: very| really| too| so| super| extremely| kind of| a bit| a little)? (hot|warm)\b/, /\bsmell(s|ing|ed)? (of |like )?(something |something's |some |plastic |electrical )?(is )?(burning|smoke|burnt|melting)\b/,
  new RegExp(`\\bsmok(e|ing|ey)\\b.*\\b${WIRE}\\b`), new RegExp(`\\b${WIRE}\\b.*\\bsmok(e|ing)\\b`), new RegExp(`\\b${WIRE}\\b.*\\b(hot|warm) to (the )?touch\\b`), new RegExp(`\\b${WIRE}\\b.{0,20}\\b(melt(ed|ing|s)?|scorched|charred)\\b`),
  new RegExp(`\\bwater\\b.{0,30}\\b(in|into|onto|on|near|from|behind|out of|around|inside|under|over|through)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  new RegExp(`\\b(leak(s|ing|ed)?|drip(s|ping|ped)?|pour(s|ing|ed)?|spray(s|ing|ed)?)\\b.{0,15}\\b(in|into|onto|on|over|behind|inside|through|near|from|out of|around)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  new RegExp(`\\b${WIRE}\\b.{0,30}\\b(wet|damp|soaked|soaking|waterlogged|submerged|under water|dripping|drips|leaking|full of water|got water|has water)\\b`), new RegExp(`\\b(wet|damp|soaked|flooded) ${MOD}${WIRE}\\b`),
  new RegExp(`\\b${WIRE}\\b.{0,20}\\b(on fire|caught fire|catch(es|ing)? fire|in flames|flames?|burning(?! (out|through)))\\b`), new RegExp(`\\b(fire|flames?)\\b.{0,15}\\b(in|from|at|behind|inside|out of)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  /\belectric(al)? (shock|fire)\b/, /\b(got|get|getting) shocked\b/, /\bshock(s|ed)? me\b/,
  // Spanish (accents are removed first)
  /\bchispa(s|zo|zos)?\b/, /\bchispea(n|ndo)?\b/, /\b(huele|olor) a (plastico |cable |goma |hule )?quemado\b/, new RegExp(`\\bhumo\\b.*\\b${WIRE_ES}\\b`),
  // after the outlet word, in the same part of the sentence ("el enchufe funciona pero el foco se fundió" is a bulb)
  new RegExp(`\\b${WIRE_ES_HARD}\\b.*\\b(humo|se (me |le |nos |te )?derriti|derriti|en llamas|fuego|incendi)`),
  new RegExp(`\\b${WIRE_ES_HARD}\\b(?:(?!,? pero | aunque | mientras |[.;]).)*\\b(quemad|quemando|se (me |le |nos |te )?(quem|fundi)|fundid)`),
  // a hot outlet, said of the outlet ("el enchufe está muy caliente", "el enchufe se calienta"; not "enchufe para el agua caliente")
  new RegExp(`\\b${WIRE_ES_HARD}\\b(?: (?!agua\\b)[a-z]+){0,4} (?:esta |estan |se pone |se ponen |se siente |se puso |se (?:me |le |nos )?)?(?:muy |bien |demasiado |super |cada vez mas |mas |algo |un poco )?(?:calient(?:e|es|a|an|isimo)|calentando)\\b`),
  /\b(lamparas?|focos?|bombill[oa]s?)\b(?:(?!,? pero | aunque | mientras |[.;]).)*\b(humo|derriti|en llamas|fuego|incendi)/, new RegExp(`\\b(fuego|llamas|incendio)\\b.{0,15}\\b(en|del|de la|desde|detras de|dentro de)\\b (el |la |los |las |un |una |mi |mis )?${WIRE_ES}\\b`),
  new RegExp(`\\bse (me |le |nos |te )?(quemo|quemaron|esta quemando|estan quemando|esta derritiendo|estan derritiendo|derritio|derritieron|fundio|fundieron|incendio|prendio)\\b.{0,15}\\b(el |la |los |las |un |una |mi |mis )?${WIRE_ES_HARD}\\b`),
  // a bulb or a lamp that melts or catches fire is a fire too ("se está derritiendo el foco", "se incendió la lámpara")
  new RegExp(`\\bse (me |le |nos |te )?(esta derritiendo|estan derritiendo|derritio|derritieron|incendio|incendiaron|esta incendiando)\\b.{0,15}\\b(el |la |los |las |un |una |mi |mis )?${WIRE_ES}\\b`),
  // a list of bulbs and an outlet that burned together: "se fundieron las bombillas y el enchufe"
  new RegExp(`\\bse (me |le |nos |te )?(quemaron|fundieron|derritieron) (el |la |los |las |un |una |mi |mis )?(focos?|bombill[oa]s?|lamparas?|bulbos?) (y|e) (el |la |los |las |un |una |unos |unas |mi |mis |su |sus )?${WIRE_ES_HARD}\\b(?! (funciona|funcionan|sirve|sirven|anda|andan|esta|estan|no|sigue|siguen|queda|quedo|todavia|aun|bien|si)\\b)`),
  new RegExp(`\\bagua\\b.{0,30}\\b(en|dentro de|sobre|cerca de|del|de la|al|a la|por|detras de|junto a)\\b (el |la |los |las |un |una |mi |mis )?${WIRE_ES}\\b`),
  new RegExp(`\\b${WIRE_ES}\\b.{0,20}\\b(mojad[oa]s?|con agua|gotea\\w*|se moj(o|aron|a|an))\\b`), new RegExp(`\\b(mojad[oa]s?|se moj(o|aron))\\b.{0,20}\\b${WIRE_ES}\\b`),
  /\b(descarga|toque) electric/, /\bme (dio|da) (toques?|corriente|una descarga)\b/,
  // Russian (ё is read as е, й as и)
  /(?:^|[^а-я])искр/, /гарью/, /запах гари/, /пахнет горел/, /запах горел/, /оплав/, new RegExp(`${RU}дым.*${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*.*${RU}дым`),
  new RegExp(`${WIRE_RU}\\S* (?:очень |сильно |слишком |постоянно |быстро |тоже )?(горяч|греется|грееться|нагрева|нагрел|раскал|плавится)`),
  new RegExp(`${RU}(?:греется|нагревается|нагрел\\S*|раскал\\S*)${WORDS_RU(1)}${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*${WORDS_RU(1)} (?:расплав|плавит)`),
  new RegExp(`${RU}(?:плавит|расплав)\\S*${WORDS_RU(1)}${WIRE_RU}`), new RegExp(`${RU}горяч\\S*${RU}(?:розетк|вилк|удлинител|выключател|(?:электро)?щит|автомат)`),
  // water at the wiring: "вода в розетке", "вода попала на проводку", "розетка мокрая", "мокрая розетка", "залило щиток"
  new RegExp(`${WATER_RU}.{0,30}${RU}(?:в|во|на|из|по|с|со|под|у|около|возле|за|через|внутрь|сквозь)(?: [а-я]+)?${WIRE_RU}`),
  new RegExp(`${WIRE_RU}\\S*.{0,30}(?:${WATER_RU}|${RU}намок|${RU}капа|${WET_RU})`),
  new RegExp(`${RU}${LEAK_RU}\\S*.{0,20}${RU}(?:в|во|на|по|под|над|у|около|возле|за|из|с|со|через|внутрь|сквозь)(?: [а-я]+)?${WIRE_RU}`),
  new RegExp(`${RU}(?:из|с|со|по|на|в|во|под|над|за|у|около|возле)(?: [а-я]+)?${WIRE_RU}[а-я]*${WORDS_RU(2)} ${LEAK_RU}`),
  // fire or flames at the wiring, in one part of the sentence: "огонь из розетки", "из розетки идёт пламя" (not "огонь в камине, розетка сломана")
  new RegExp(`${RU}(?:огонь|огня|огнем|пламя|пламени)(?![а-я])${WORDS_NP_RU(2)}${RU}${FLAME_PREP_RU}(?: [а-я]+)?${FLAME_WIRE_RU}`),
  new RegExp(`${FLAME_WIRE_RU}\\S*${WORDS_RU(2)} (?:охвачен|объят)\\S* (?:огнем|пламенем)`), new RegExp(`${RU}(?:огонь|пламя) охватил\\S*${WORDS_RU(1)}${FLAME_WIRE_RU}`),
  new RegExp(`${FLAME_WIRE_RU}\\S*${WORDS_RU(1)} охватил\\S* (?:огонь|пламя)`),
  new RegExp(`${RU}${FLAME_PREP_RU}(?: [а-я]+)?${FLAME_WIRE_RU}[а-я]*${WORDS_RU(3)} (?:огонь|огня|пламя|пламени)(?![а-я])`),
  new RegExp(`(?:${RU}намок|${WET_RU})\\S*.{0,15}${WIRE_RU}`),
  new RegExp(`${RU}зали(?:л|ва|т)\\S*.{0,20}${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*.{0,20}${RU}зали(?:л|ва|т)`), /(бьет|ударил\S*|бьется) током/,
];
// Water spreading fast: a burst pipe or a flood. "Flood light", a flood sensor and leak protection are planned jobs.
const FLOOD_SKIP = /\bflood[- ]?(lights?|lamps?|sensors?|alarms?|detectors?|zones?|insurance|vents?|barriers?|gates?|protection|prevention|control)\b|\b(sensor|detector|alarma)(es|s)? de (inundacion|agua|fugas?)\b|(?:датчик|сигнализатор)\S* (протечк\S*|затоплени\S*|потоп\S*|воды)|от (протечек|затоплени\S*|потоп\S*)/g;
const FLOOD = [
  /\bflood(ed|ing|s)?\b/, /\bburst(ing)? (water )?(pipes?|water lines?|supply lines?|hoses?)\b/, /\b(?:(?:water|supply) lines?|pipes?) (?:has |have |just |had )?(?:burst|broke|exploded|split)\b/,
  /\bwater (is )?(everywhere|pouring|gushing|spraying|spreading)\b/, /\bwater (is )?(pouring|gushing|coming) (through|from|out of) (the |my |our )?ceiling\b/,
  /\bwater (is )?all over (the |my |our )?(floors?|place|house|home|kitchen|bathroom|basement|garage|room|laundry|hallway|carpet)\b/,
  /\b(basement|room|kitchen|garage|house|floor|bathroom|laundry|crawl ?space) (is )?(filling|filled) (up )?with water\b/,
  /\binunda(cion|do|da|ndo)\b/, /\bse (esta )?inund/, /\b(tubo|tuberia|cano|caneria) (roto|rota|revento|reventad[oa])\b/, /\bse (me |nos |le |te )?revento\b/,
  /\bse (me |nos |le |te )?(revento|rompio) (una |la |el |un )?(tuberia|tubo|cano|caneria)\b/, /\brevento (la |una |el |un )?(tuberia|tubo|cano|caneria)\b/, /\bagua por (todos lados|todas partes|todo el (piso|suelo))\b/,
  /потоп/, /затоп/, /затаплива/, /прорвал/, /лопнул\S*.*труб/, /труб\S*.*лопнул/, /хлещет/, /заливает/, /залило/, /(?:нас|меня|квартиру|потолок) залива|залива\S* (?:нас|меня|соседи|сверху)|соседи (?:сверху )?залива/,
  // the neighbours flood us ("нас топят соседи"); a bare "у нас топят" is about the heating, so the neighbours must be named
  /соседи (?:сверху )?(?:опять |снова )?(?:нас |меня )?(?:топят|затапливают|затопили|залили)|(?:топят|затапливают) (?:нас |меня )?соседи/,
  /(льется|льет)(?: вода)? с потолка|с потолка (?:вода )?(?:льется|льет)/,
];
/** True when the words describe sparks, smoke, a burning smell or water at wiring: fire or shock risk. */
// "el enchufe de la lámpara" is the plug: it stays the plug when the bulb words are taken out
const ES_PLUG_OF = new RegExp(`\\b${WIRE_ES_HARD} (de la|del|de) (lamparas?|focos?|bombill[oa]s?)\\b`, 'g');
// smoke, sparks or a burning smell said not to be there ("no sale humo", "no sparks or smoke", "не искрит", "дыма нет")
const ELEC_NOT = new RegExp(`(?:\\bno (?:sparks?|smoke|burning smell|burn marks?)(?:,? (?:or|nor|no) (?:sparks?|smoke|burning smell|burn marks?))*\\b|\\b(?:didn'?t|did not|doesn'?t|does not|don'?t|do not|never|isn'?t|is not|wasn'?t|was not|aren'?t|are not) (?:spark|smok)\\w*\\b|\\bno (?:sale|salio|hay|hubo|echa|echo|tiene|vi|veo|huele a) (?:humo|chispas?|fuego|quemado)\\b|(?:^|[^а-я])(?:не (?:искрит|искрила|искрило|искрят|искрили|дымит|дымится|дымила|пахнет гарью)|нет (?:искр|дыма|запаха гари)|(?:искр|дыма)(?: тоже)? нет)(?![а-я]))(?:,? (?:but|and|though|yet|pero|sino|y|но|а|зато|однако)(?![a-zа-я]))?`, 'g');
export const elecDanger = (text: string | null | undefined) => { const t = norm(text ?? '').replace(ES_PLUG_OF, '$1').replace(ELEC_SKIP, ' ').replace(ELEC_NOT, ' ').replace(/ {2,}/g, ' ').replace(WATER_SKIP, ' ').replace(AFTER_PREP_RU, '$1ъ'); return t.length > 2 && (ELEC.some((r) => r.test(t)) || fireRu(t)); };
/** True when the words describe a burst pipe or water spreading fast. */
export const floodDanger = (text: string | null | undefined) => { const t = norm(text ?? '').replace(FLOOD_SKIP, ' '); return t.length > 2 && FLOOD.some((r) => r.test(t)); };
/** Which first-minutes warning the words need: gas first, then fire or shock, then water. */
export const dangerOf = (text: string | null | undefined): 'gas' | 'elec' | 'flood' | null => (gasDanger(text) ? 'gas' : elecDanger(text) ? 'elec' : floodDanger(text) ? 'flood' : null);
/** The most serious danger in any of the texts: the words as typed and as read with a typo fixed ("gas leek" is a gas leak). */
export const worstDanger = (...texts: (string | null | undefined)[]): 'gas' | 'elec' | 'flood' | null => {
  const found = texts.map((t) => dangerOf(t));
  return found.includes('gas') ? 'gas' : found.includes('elec') ? 'elec' : found.includes('flood') ? 'flood' : null;
};
