// An active gas leak is an emergency, not a job to price: words for it in English, Spanish and Russian.
// Planned gas work ("gas line for a stove", "seismic gas valve") is not matched and opens the normal search.
import { burning, calm } from './burning';

const norm = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
// People type it in a hurry: "пахнит газам", "i smel gaz", "gas leek", "guele a gas". The usual mistakes are put right before
// anything else is read, so "не пахнит газом" and "cant smel gas" are no alarm either. A mistake that is a word of its own stays
// what it is: "small gas grill", "sell a gas stove", "order a gas range", "manguera de hule para gas".
const GAS_SPELL: [RegExp, string][] = [
  [/\bagas\b/g, 'a gas'], [/\bdegas\b/g, 'de gas'], [/\b(smell|leak|fuga|olor)-(?=gas)/g, '$1 '],
  [/\bga+[sz]+-?(?=(?:lines?|pipes?|le+c?k|lea+k|sme+l|odou?r|oder|stove|range|valve|meter|hose)[a-z]{0,3}\b)/g, 'gas '], [/\bga+z+\b|\bga+s{2,}\b|\bgaas\b/g, 'gas'],
  [/\bs(?:me+l+e?|e+ml+e?|mle+l*)(?:s|ed|t|ing?)?\b/g, 'smell'], [/\b(?:le+c?k+|leac+k+|laek|liek)(?=(?:s|ed|ing?|y|age)?\b)|\blik(?=s?\b)/g, 'leak'],
  [/\b(?:od+[aeo]u?r|odr|ordor)(?=s?\b)/g, 'odor'], [/\brot+(?:[eio]ng?|ed) eg+s?\b/g, 'rotten eggs'], [/\bpropan[eo]?\b|\bpropain\b/g, 'propane'],
  [/\b(?:[gj]?h?uel+[ea]n?|wel+e|hule(?= a (?:gas|propane)))\b/g, 'huele'], [/\bh?ol+o?r+(?:es|cito)?\b/g, 'olor'], [/\bfuja(?=s?\b)/g, 'fuga'], [/\bexcape(?=s?\b)/g, 'escape'],
  [/(^|[^а-я])(?:п[ао]хн(?:[еияю][тд]ь?|ут|т|е)|пахен?т)(?![а-я])/g, '$1пахнет'], [/(^|[^а-я])похло(?![а-я])/g, '$1пахло'], [/(^|[^а-я])в[ао]н[яие][еиюя]?[тд]ь?(?![а-я])/g, '$1воняет'], [/(^|[^а-я])з[ао]п[ао]?х(?=(?:а|у|е|и|ов|ом|л[аои])?(?![а-я]))/g, '$1запах'],
  [/(^|[^а-я])ут(?:[еия]ч+ь?к|ек)(?=(?:а|и|у|е|ои|ою)(?![а-я]))/g, '$1утечк'], [/(^|[^а-я])утик(?=а[а-я]+)/g, '$1утек'], [/(^|[^а-я])т[еи]ч[ео]т(?![а-я])/g, '$1течет'], [/(^|[^а-я])ш[ыие]п[еи]т(?![а-я])/g, '$1шипит'], [/(^|[^а-я])травет(?![а-я])/g, '$1травит'], [/чу[фв]?ств/g, 'чувств'], [/(газ|gas)!+/g, '$1'],
];
const spelled = (t: string) => GAS_SPELL.reduce((x, [r, to]) => x.replace(r, to), t);
// The same for fire, shock and water: "outlet is sparkin", "basement is floding", "busted pipe", "разетка искрит", "se rebentó el tubo".
const RISK_SPELL: [RegExp, string][] = [
  [/\b(spark|smok|burn|overflow|flood)in\b/g, '$1ing'], [/\bflod(?=(?:ed|ing|s)?\b)/g, 'flood'], [/\bover flow(?=(?:s|ed|ing)?\b)/g, 'overflow'], [/\bcomming\b/g, 'coming'], [/\bthru\b/g, 'through'], [/\b[ei]l[ei]ctr[aeiou]cut/g, 'electrocut'], [/\bpip\b/g, 'pipe'],
  [/\b(?:bursted|brust(?:ed)?|bursts)\b/g, 'burst'], [/\bbusted(?= (?:[a-z]+ ){0,2}(?:pipe|line|hose)s?\b)/g, 'burst'], [/\b((?:pipe|line|hose)s? (?:has |have |just |had |is |got )?)busted\b/g, '$1burst'],
  [/\brebent/g, 'revent'], [/\binundasion\b/g, 'inundacion'], [/\bchizpa/g, 'chispa'], [/р[оа]з[еи]т(?=(?:к|ок))/g, 'розет'], [/пр[оа]в[оа]д(?=к)/g, 'провод'], [/исктр|искар(?=и)/g, 'искр'],
  [/газопровод[а-я]*/g, 'газовая труба'],
  // A gas pipe by its longer names: "gas supply line", "main gas line", "gas flex hose", "supply line for gas", "cañería de gas", "línea de suministro de gas", «газовая подводка». They said nothing
  // at all, or the water rules read them ("supply line", "cañería") and told people to close the water.
  [/\b(gas|propane)(?: (?:supply|service|feed|feeder|fuel|inlet|intake|main|flex|flexible|street|city|underground|buried|outdoor|outside|appliance|shut ?-?off|cut ?-?off|yellow|black|iron|copper|steel|metal|rubber|old))+ (?=(?:line|pipe|piping|hose|main|valve|tubing|tube|connector|fitting|riser)s?\b)/g, '$1 '],
  [/\b(gas|propane) mains?\b/g, '$1 line'], [/\b(gas|propane) (?:tubing|tubes?|piping|risers?)\b/g, '$1 pipe'], [/\b(gas|propane) connectors?\b/g, '$1 hose'], [/\b(?:main|old|underground|buried|street|city|yellow|black|flexible|flex|rubber|copper|steel|metal|outside|outdoor) (?=(?:natural )?(?:gas|propane) (?:line|pipe|hose|main|valve)s?\b)/g, ''],
  [/\b(?:supply |service |main )?(line|pipe|hose)(s?) (?:for|of|with|carrying) (?:the |natural )?(gas|propane)\b(?! (?:tankless |hot |water |heater|stove|cooktop|dryer|range|oven|grill|furnace|fireplace|appliance))/g, '$3 $1$2'],
  [/\b(?:caneria|acometida)(s?)(?= (?:(?:principal|viej[ao]|nuev[ao]|flexible|subterranea|exterior)(?:es|s)? )?(?:de|del|para|con) (?:el )?(?:gas|propane)\b)/g, 'tuberia$1'],
  [/\b(tuberia|tubo|cano|linea|manguera|conexion|valvula|llave|toma)(es|s)? (?:(?:principal|viej[ao]|nuev[ao]|flexible|subterranea|exterior|central|general)(?:es|s)? |de (?:suministro|alimentacion|servicio|entrada|abastecimiento) )+(?=(?:de|del) (?:gas|propane)\b)/g, '$1$2 '],
  [/\b(llave|valvula)(s)? de (?:paso|corte|cierre)(?: (?:principal|general))?(?= (?:de|del|para) (?:el )?(?:gas|propane)\b)/g, '$1$2'], [/\blineas? de (?:suministro|alimentacion|abastecimiento)(?: de(?:l)? agua)?\b(?! (?:de|del) (?!agua|inodoro|lavabo|fregadero|lavaplatos|bano|calentador|refri)| electric)/g, 'tuberia'],
  [/(газов[а-я]*) (?:(?:гибк|сильфонн|стар|нов|медн|резинов)[а-я]* )?подводк[а-я]*/g, '$1 шланг'], [/подводк[а-я]* (?:(?:для|от|с|под) )?газ(?:а|у|ом)?(?![а-я])/g, 'газовый шланг'],
];
const risky = (t: string) => RISK_SPELL.reduce((x, [r, to]) => x.replace(r, to), spelled(t));
// A few words may stand between the smell and the gas ("smells really bad like gas", "пахнет на кухне газом"), but none that
// says what else it is ("smells like burnt food near the gas stove", "пахнет не газом").
const NOT_GAS_EN = "(?!(?:not|no|isn't|doesn't|burn\\w*|smok\\w+|plastic|rubber|food|paint|sewer|sewage|septic|drain|dog|cat|mold)\\b)";
const GAS_PART_EN = '(?:line|pipe|valve|meter|stove|cooktop|range|oven|furnace|heater|water heater|dryer|grill|fireplace|hose|tank|fitting|burner)s?';
/** A gas appliance or a tank that burst: gas first, also when water runs out of it. Not the glass of its door, a knob, or a pipe beside it
 *  (GAS_ASIDE is taken out first). */
const GAS_THING_EN = '(?:(?:hot |tankless |wall |floor |pool |space |central )*(?:water )?(?:heater|boiler|furnace)|stove|cooktop|range|oven|fireplace|dryer|grill|burner|tank|cylinder|bottle|canister|appliance|meter|regulator)s?', BLOWN_EN = '(?:burst|ruptured|explod(?:ed|es|ing)|blew (?:up|apart)|blow(?:n|ing) (?:up|apart)|popped(?! (?:off|out|open|up)\\b))';
const GAS_THING_ES = '(?:calentador|boiler|termo|estufa|horno|cocina|cocineta|secadora|chimenea|asador|parrilla|quemador|caldera|calefactor|tanque|cilindro|garrafa|bombona|balon|medidor|regulador)(?:e?s)?', BLOWN_ES = '(?:revent(?:o|aron|ad[oa]s?|ando)|explot(?:o|aron|ado|ando)|estall(?:o|aron|ado|ando))';
const GAS_THING_RU = '(?:газов[а-я]* (?:кот[её]?л|колонк|баллон|плит|духовк|печ|водонагревател|обогревател|камин|горелк|боилер)[а-я]*|баллон[а-я]* (?:с |от )?(?:газ|пропан)(?:ом|а)(?![а-я]))', BLOWN_RU = '(?:взорва|рвану|лопну|разорва|бахну|бабахну|разнес)[а-я]*', PART_RU = '(?!(?:(?:стекл|двер|ручк|кнопк|резинк)[а-я]*|и|а|но|не)(?![а-я]))';
const GAS_BROKE_EN = '(?:burst|broke|broken|ruptured|cracked|punctured|damaged|severed)', GAS_LINE_EN = '(?:natural |lp )?(?:gas|propane) (?:line|pipe|main|hose)s?';
// "gas valve on the stove leaks when open": the words between name no other thing that leaks, and the last one is no "near", "the"
const TO_LEAK_EN = "(?: (?:water heater|(?!(?:water|and|but|or|no|not|sink|faucet|toilet|roof|shower|washer|sewer|drain|waste)\\b)[a-z']+)){0,4} (?!(?:near|by|at|the|a|an|to|under|behind|over|above|with|from|of|water)\\b)[a-z']+ leak(?:s|ing|ed)?\\b(?! water)";
const NOT_GAS_ES = '(?!(?:no|sin|humo|plastico|drenaje|cano|caneria|comida|pintura)\\b)';
const GAS_PIPE_ES = '(?:tubo|tuberia|cano|linea|manguera|tanque|cilindro|garrafa|bombona|balon)(?:e?s)?', GAS_BROKE_ES = '(?:rot[oa]s?|rompi(?:o|eron|do)|revent[a-z]+|perforad[oa]s?|explot(?:o|aron|ado|ando)|estall(?:o|aron|ado|ando)|agujerad[oa]s?|rajad[oa]s?|pinchad[oa]s?|dobl(?:o|ad[oa])s?)', GAS_PART_ES = '(?:tubo|tuberia|cano|linea|manguera|valvula|llave|medidor|tanque|cilindro|estufa|horno|conexion|regulador|toma)s?';
const SMELLS_RU = '(?:пахнет|пахло|пахнуть|запахло|воняет|воняло|завоняло|попахива[а-я]+|припахива[а-я]+|подванива[а-я]+|пованива[а-я]+|смердит)';
const REEKS_RU = '(?:несет|несло|прет|перло|тянет|тянуло|потянуло|разит|отдает)'; // they carry and pull things too: only with "газом"
const NOT_GAS_RU = '(?!(?:не|ни|и|а|но|(?:выхлоп|канализ|гар|горел|жарен|краск|еды)[а-я]*)(?![а-я]))';
const BY_GAS_RU = 'га[зс](?:[оа]м|ами)(?![а-я])', GAS_PIPE_RU = '(?:труб|шланг|кран|вентил|баллон|счетчик|редуктор|магистрал)[а-я]*', GAS_MACHINE_RU = '(?:плит|духовк|колонк|кот[её]?л|печ)[а-я]*';
/** The break of a gas pipe said as a noun: "gas line rupture", "ruptura de la tubería de gas", «прорыв газовой трубы». */
const HOLE_EN = '(?:rupture|break|breakage|burst|explosion|hole|crack|puncture|gash|split)s?', HOLE_ES = '(?:ruptura|rotura|reventon|rompimiento|estallido|explosion|perforacion|quiebre|agujero|hoyo|grieta|fisura|rajadura|pinchadura|pinchazo)(?:e?s)?', HOLE_RU = '(?:прорыв|порыв|разрыв|взрыв|пробоин|дыр|трещин|поврежден|свищ|прокол)[а-я]*';
const GAS_BROKE_RU = '(?:прорва|порва|сорва|взорва|рвану|лопну|пробил|пробит|перебил|перебит|поврежд|повреди|треснул)[а-я]*';
// Somebody cut, hit or pierced a pipe: "I cut the gas line with a shovel", "my contractor cut the gas line", "corté la tubería de gas con la pala", «попал сверлом в газовую трубу». The rules knew only
// pipes that burst by themselves, or were cut "by accident". Work that is only asked for or planned says so ("need someone to cut the gas line and cap it", "can I cut …", "necesito que corte …") and is
// taken out first (CUT_PLAN).
const WHO_EN = '(?:i|we|he|she|they|someone|somebody|(?:contractor|plumber|worker|electrician|landscaper|gardener|neighbou?r|roofer|installer|builder|painter|guy|kid|tenant)s?|crew|husband|wife|son|dad|father|brother|handyman|company|excavator|backhoe|digger)';
const DIGGER_EN = '(?:shovel|spade|excavator|backhoe|digger|(?:lawn ?)?mower|axe?|pick(?:axe)?|auger|trencher|(?:roto)?tiller|jack ?hammer|bobcat|chain ?saw|edger)', THE_EN = '(?:the |a |an |my |our |their |this |one )?', OFF_EN = '(?:came|come|popped|blew|fell|ripped|tore|slipped) off\\b';
const cutEn = (pipe: string) => [
  new RegExp(`\\b${WHO_EN} (?:(?:just|accidentally|mistakenly|also|even|have|has|may|might|must|probably|somehow|actually|already) )*(?:cut|broke|ripped|tore|snapped) ${THE_EN}${pipe}\\b(?! (?:off|and (?:cap|plug)|to (?:size|length|fit)))`),
  new RegExp(`\\bcut ${THE_EN}${pipe}\\b(?: [a-z']+){0,4} with (?:a |an |the |my |his |our )?(?:[a-z]+ )?${DIGGER_EN}\\b`),
  new RegExp(`\\b(?:(?:drilled|nailed|screwed|saw(?:ed|n)|bored|dug|chopped|hacked|sliced|went|cut) (?:right |straight |a hole )?(?:into|through)|pierced|punctured|nicked|hit|struck|chewed(?: through| on| up)?|gnawed(?: through| on)?) ${THE_EN}${pipe}\\b`),
];
const BREAK_ES = '(?:romp(?:i|imos|io|ieron)|quebr(?:e|o|amos|aron)|dan(?:e|o|amos|aron)|cort(?:e|o|amos|aron)|perfor(?:e|o|amos|aron)|taladr(?:e|o|amos|aron)|pinch(?:e|o|amos|aron)|golpe(?:e|o|amos|aron)|(?:pegue|peg(?:o|amos|aron)|di|dio|dimos|dieron|choque|choc(?:o|amos|aron)) (?:a|con|contra|en))';
const breakEs = (pipe: string) => new RegExp(`\\b${BREAK_ES}(?: (?:accidentalmente|sin querer|por (?:accidente|error)|ayer|hoy|anoche))*(?:l| el| la| los| las| un| una| mi| nuestr[oa])? ${pipe}\\b`);
const PIERCE_RU = '(?:просверл|проткн|прокол|проби|продыряв|перереза|разреза|пореза|надреза|прореза|среза|перепили|переби|повреди|заде|зацепи|слома|порва|погну|сне|сби|разби|своро[тч]и|протарани)(?:л[аи]?|у?л[аои]?|с|сл[аи])(?:сь|ся)?';
const HIT_RU = '(?:попал[аи]?|врезал(?:ся|ась|ись)|въехал[аи]?|наехал[аи]?|врубил(?:ся|ась|ись)|угодил[аи]?|упал[аои]?|рухнул[аои]?)', TOOL_RU = '(?:сверл|гвозд|шуруп|саморез|дрел|перфоратор|лопат|ломом|кирк|болгарк)[а-я]*';
const CUT_PLAN = [
  /\b(?:can|could|should|shall|may|must|do|does|if|before|how|where|let|lets|want|wants|need|needs|get|getting|make|ask|asked|asking|will|would|please|did|didn'?t|not|never|don'?t)(?: (?:to|the|a|an|my|our|your|his|some|i|we|he|she|they|you|someone|somebody|anyone|contractor|plumber|guy|electrician|worker|handyman|pro|me|us))* cut\b/g,
  /\b(?:someone|somebody|anyone|who(?: can)?|plumber|pro|guy) to cut\b|\b(?:had|have|having|has) (?:the |a |an |my |our |some |him |her |them )(?:[a-z]+ ){0,2}cut\b/g,
  /\b(?:necesit[a-z]+|quier[a-z]+|queremos|favor(?: de)?|para|puede[ns]?|podria[ns]?|hay|tiene[ns]?|busc[a-z]+|deb[a-z]+|si|antes de|como|no)(?: (?:que|a|alguien|quien|me|le|les|nos|se|yo|el|un|una|usted|ustedes|plomero|tecnico|persona|de))* (?:cort|romp|quebr|taladr|perfor|dan)[a-z]+/g,
];
const NOT_PIERCED_RU = new RegExp(`(^|[^а-я])не (?=${PIERCE_RU}|${HIT_RU})`, 'g');
/** Planned cutting taken out, "не задел" joined into one word. */
const unplanned = (t: string) => CUT_PLAN.reduce((x, r) => x.replace(r, ' '), t).replace(NOT_PIERCED_RU, '$1не');
const GAS_METER_ES = '(?:(?:choc|golpe|tumb|derrib|atropell|arroll|estrell)(?:e|o|aron|amos|ado|ando)|pegue|peg(?:o|aron)|romp(?:i|io|ieron)|dan(?:e|o|aron)|quebr(?:e|o|aron)|cay(?:o|eron))';
const GAS_HURT = [
  ...cutEn(GAS_LINE_EN), new RegExp(`\\b${GAS_LINE_EN} (?:just |has |have |had )*${OFF_EN}`), /\bfell (?:down )?(?:on|onto|over|against|into) (?:the |my |our |a )?(?:natural )?(?:gas|propane) (?:meter|line|pipe|tank)s?\b/,
  breakEs(`${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane)`), new RegExp(`\\b${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane) (?:[a-z]+ ){0,2}(?:quebr|dan)ad[oa]s?\\b`), new RegExp(`\\b${GAS_METER_ES} (?:(?:un|una|el|la|arbol|rama|carro|coche|camion|poste|a|al|con|contra|en|sobre|encima|de|del|sin|querer) )*medidor (?:de|del) gas\\b`),
  new RegExp(`(?:^|[^а-я])${PIERCE_RU} (?:[а-я]+ ){0,2}газов[а-я]* (?:труб|шланг|магистрал|счетчик|кран|вентил|баллон)`), new RegExp(`(?:^|[^а-я])${HIT_RU} (?:[а-я]+ ){0,3}(?:в|по|на|о|об|за) (?:[а-я]+ )?газов[а-я]* (?:труб|шланг|магистрал|счетчик|баллон)`),
];
const GAS = [
  ...GAS_HURT,
  // English
  new RegExp(`\\b(?:smell|smelly|stinks?|stinking|stank|reeks?|reeking|whiff|scent|odor)(?: ${NOT_GAS_EN}(?!gas\\b)[a-z']+){0,4} (?:natural |propane |lp |raw )?(?:gas|propane|methane)\\b`),
  /\b(gas|propane) (?:like |type )?(smell|odor|fumes|leak(?!ing water|s water(?! heater| tank))|is leaking(?! water)|leaking(?! water)|hiss)/, new RegExp(`\\bgas ${GAS_PART_EN} (?:${NOT_GAS_EN}[a-z']+ ){0,2}(?:smell|stinks?)\\b(?! (?:(?:a|bit|little|so|very|really|kind|sort|of) )*(?:like|of|must|mold|mildew|dust|burn|smok|damp|stale|old|new|fish|metal|hot|paint|food))`),
  /\b(?:gas|propane) (?:line|pipe|valve|meter|stove|range|oven|furnace|heater|dryer|hose|tank|fitting)s? (?:is |are |has a |has )?(?:leak(?!ing water|s water(?! heater| tank))|leaking(?! water)|hissing|hiss)/,
  /\bleak (?:in|from|at|on) (?:the |my |our |a )?gas (?:line|pipe|valve|meter|stove|range|oven|hose|fitting)/, /\bleak(ing|s|y|age)? (?:of )?(?:natural |propane )?gas\b(?! (?:tankless |hot )?water heater)/, /\bhiss(ing)? (sound )?(from|of|near)? ?(the )?gas\b/,
  /\brotten eggs?\b|\bsmell (?:like |of )eggs?\b/, /\bsmell (?:[a-z']+ ){0,2}gassy\b|\bgassy (?:smell|odor)\b/, /\b(sulfur|sulphur) (smell|odor)\b/, /\bsmell( of| like)? (sulfur|sulphur)\b/, /\bgas (?:is |was |keeps |has been |started )?(?:escap(?:es|ed|ing)|coming (?:out|from)|comes out|came out|seep(?:s|ing))\b|\bgas (?:just )?keeps (?:coming|flowing|running)\b|\bgas (?:won'?t|will not|doesn'?t|does not|can'?t) (?:(?:shut|turn) off|stop)\b|\bgas everywhere\b|\b(?:lots? of|so much) gas in\b/,
  /\b(?:stove|cooktop|stovetop) (?:is |was |has a |keeps )?leak(?:s|ing|ed)?\b(?! (?:water|grease|oil))/, /\b(?:house|home|apartment|kitchen|room|garage|basement|closet|place|air) (?:is |was )?(?:full of|filled with|filling with) (?:natural )?gas\b/,
  // a gas pipe that broke: the water warning ("close the main water valve") would be the wrong one; also with its place in between ("the gas line behind my stove burst")
  new RegExp(`\\b${GAS_LINE_EN}(?: (?!(?:and|but|or|not|no|never|if|when|before|after|so|might|may|could|can|will|would|need[a-z]*|want[a-z]*|install[a-z]*|repair[a-z]*|replac[a-z]*|plumber|water(?! ?heater)|pipes?|lines?|hoses?|valves?|doesn'?t|didn'?t|isn'?t|hasn'?t|won'?t)\\b)[a-z']+){1,8} (?:burst|ruptured|exploded|blew (?:up|off|apart)|snapped|broke off|came off|split open)\\b`),
  new RegExp(`\\b(?:${GAS_BROKE_EN}|hit|struck|nicked|cut into|cut through|drilled into|drilled through|dug into|dug through|ran into|backed into) (?:the |a |my |our )?${GAS_LINE_EN}\\b`), new RegExp(`\\b${GAS_LINE_EN} (?:is |was |got |has |just )*(?:${GAS_BROKE_EN}|snapped|sheared off|split open)\\b`), /\b(?:gas|propane) (?:tank|cylinder|bottle)s? (?:is |was |has |just )*(?:burst|ruptured|exploded|punctured|cracked|blew up)\b|\b(?:burst|ruptured|exploded|punctured|cracked) (?:gas|propane) (?:tank|cylinder|bottle)s?\b/, /\bgas (?:explosion|blast)\b|\bexplosion(?! ?-?proof)(?: [a-z']+){0,4} (?:gas|propane)\b|\b(?:gas|propane) (?:exploded|blew up)\b/,
  new RegExp(`\\b${GAS_LINE_EN}(?: (?!(?:and|but|or|not|no|never|if|when|before|after|so)\\b)[a-z']+){0,6} (?:was|got|is|has been) (?:hit|struck|cut|nicked|punctured|damaged|broken|severed) by\\b`), new RegExp(`\\b${GAS_LINE_EN} (?:has|have|got|with) (?:a |an |some |small |tiny |little |big |large )*${HOLE_EN}\\b(?!-| ?away)`),
  /\b(?:gas|propane) (?:line|pipe|hose|valve|fitting)s? (?:(?:got|was|came|is|has|just|been|a|bit|pulled|knocked) )*(?:disconnected|loose|undone|detached|bent|kinked|moved|damaged|old|rusty|rusted|corroded),? (?:and|so) (?:now |it |it's |is |started |keeps |has been )*leak(?:s|ing)\b(?! water)/, /\b(?:hit|struck|backed into|ran into|crashed into|drove into|knocked (?:over|down|off)) (?:the |a |my |our )?(?:natural )?gas meter\b|\bgas meter (?:was |got |has been |is )+(?:hit|struck|knocked|damaged|broken)\b/,
  new RegExp(`\\b${GAS_LINE_EN} (?:rupture|break|breakage|burst|explosion)s?\\b(?! room)`), new RegExp(`\\b${HOLE_EN} (?:in|of|on|at|along) (?:the |a |my |our |this )?${GAS_LINE_EN}\\b`),
  // "the gas line under my kitchen sink is leaking": what stands after "under" is only its place
  new RegExp(`\\b(?:gas|propane) (?:line|pipe|valve|hose|fitting|connection|connector|regulator)s?(?: (?:that|which|is|are|goes|going|runs|running|leads|leading|comes|coming|connected|attached|hooked|up|right|just|out|feeding))*(?: (?:to|on|at|in|by|near|next|behind|under|below|above|over|from|for|of|into|beside|outside|inside|through|top))+(?: (?:the|my|our|a|an|this|that))?(?: (?!(?:and|but|or|not|no|the|my|our|a|an|is|are|water(?! ?heater)|so|because|also|then|while|when|if)\\b)[a-z']+){1,4} (?:is |are |was |has (?:a |been )?|keeps |started |began |just |now |still |slowly |badly )*(?:leak(?:s|ing|ed)?|hiss(?:es|ing)?)\\b(?! water)`),
  /\bleak(?:s|ing|y)? (?:of )?propane\b/, new RegExp(`\\b(?:gas|propane) (?:line|pipe|valve|meter|hose|tank|fitting|connection|connector|regulator)s?${TO_LEAK_EN}`),
  new RegExp(`\\b${GAS_LINE_EN} (?:was |got |is |has been |just )+(?:hit|cut|nicked|struck)\\b(?! (?:off|and cap))`), new RegExp(`\\b(?:nail|screw) (?:in|into|through|went into|went through|hit) (?:the |a |my |our )?${GAS_LINE_EN}\\b`),
  new RegExp(`\\b(?:accident|mistake|digging\\b).*\\bcut (?:into )?(?:the |a |my |our )?${GAS_LINE_EN}\\b|\\bcut (?:into )?(?:the |a |my |our )?${GAS_LINE_EN}\\b.*\\b(?:accident|mistake|digging\\b)`),
  // Spanish (accents are removed first)
  new RegExp(`\\bhuele(?: ${NOT_GAS_ES}[a-z]+){0,4} (?:h?a|al|como)(?: puro| mucho)? (?:gas|propane)\\b`), /\bhuel[eo] (?:h?a |mucho )?(?:gas|propane)\b/, /\b(?:oler|olia|olio|olemos|oliendo)(?: [a-z]+){0,2} (?:h?a )?(?:gas|propane)\b/,
  new RegExp(`\\b(?:olor|apest[a-z]+|hiede|peste|tufo)(?: ${NOT_GAS_ES}(?!quemad)[a-z]+){0,5} (?:gas|propane)\\b`), /\bse (me |nos |le )?estan? (escapando|saliendo|fugando|tirando) (el )?gas\b/, /\bfugas? (?:de |del |d )?(?:gas|propane)\b/, /\bescapes? (?:de |del |d )?gas\b/,
  /\bse (me |nos |le |te )?(sale|escapa|fuga|tira) (el )?gas\b/, /\b(?:sale|salia|saliendo|tira|tirando|pierde|bota|botando|soltando|gotea|goteando) (?:mucho )?gas\b/, /\bgas se (?:me |nos |le )?(?:esta )?(?:sale|saliendo|escapa|escapando|fuga|fugando|tira|tirando)\b/, /\b(?:se siente|siento|sentimos|percibo) (?:mucho |un poco de )?(?:el )?gas\b/, /\bgas fugas?\b/,
  /\b(?:estufa|cocineta) (?:tiene |tira |hay |con )?(?:una |un )?fugas?\b(?! de agua)|\bfugas? (?:en|de|por) (?:el |la |mi |una )?(?:estufa|cocineta)\b(?! electric)/, /\bhuevos? podridos?\b/, /\b(?:huele|olor|apesta) a (?:puro )?azufre\b/, /(?:^|[^o] |[^n]o )hay (?:mucho )?gas\b.{0,30}\bhuele/,
  new RegExp(`\\bfugas? (?:en|de|por) (?:el |la |mi |un |una )?${GAS_PART_ES} (?:de |del )?gas\\b`), new RegExp(`\\b${GAS_PART_ES} (?:de|del) gas (?:[a-z]+ ){0,3}(?:fugas?|fugando)\\b(?! de agua)`), new RegExp(`\\b${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane)(?: (?!(?:y|pero|o|no|sin|si|para|agua|tubos?|tuberias?|necesit[a-z]*|quier[a-z]*|instal[a-z]*|cambi[a-z]*|repar[a-z]*|busc[a-z]*)\\b)[a-z]+){1,8} (?:tiene (?:una |un )?(?:fugas?|escapes?)|con fugas?|(?:se )?(?:esta )?fuga(?:ndo)?|(?:esta )?(?:silbando|silba|goteando))\\b(?! de agua)`),
  new RegExp(`\\b(?:${GAS_PART_ES}|calentador|boiler|secadora|cocina) (?:de|a) gas (?:[a-z]+ ){0,2}huele(?! (?:a|como) )`), new RegExp(`\\bhuele (?:muy )?(?:mal|raro|feo|fuerte) (?:el |la |mi )?(?:${GAS_PART_ES}|calentador|boiler|secadora|cocina) (?:de|a) gas\\b`),
  new RegExp(`\\b${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane) (?:[a-z]+ ){0,2}${GAS_BROKE_ES}\\b`), new RegExp(`\\b${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane)(?: (?!(?:y|pero|o|no|nunca|si|para|agua|tubos?|tuberias?|mangueras?|necesit[a-z]*|quier[a-z]*|instal[a-z]*|cambi[a-z]*|repar[a-z]*)\\b)[a-z]+){3,8} (?:revent|explot|estall|rompi)[a-z]*\\b`), new RegExp(`\\b(?:${GAS_BROKE_ES}|perfor[a-z]+|pinch[a-z]+|golpe(?:e|o|amos|aron)) (?:el |la |los |las |un |una |mi )?${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane)\\b`),
  new RegExp(`\\b${HOLE_ES} (?:de|del|en) (?:el |la |las |los |una? |mi |nuestra )?${GAS_PIPE_ES} (?:de|del|con) (?:gas|propane)\\b`),
  // Russian (ё is read as е; "не пахнет газом", "не идёт газ" are joined into one word first and do not match)
  new RegExp(`(?:^|[^а-я])${SMELLS_RU}(?:,? ${NOT_GAS_RU}[а-я-]+){0,3},? (?:га[зс](?:[оа]м|ами|а|у)?|газовым|пропан[а-я]*|метан[а-я]*|бутан[а-я]*)(?![а-я])`), new RegExp(`(?:^|[^а-я])газовым(?: [а-я]+)? ${SMELLS_RU}(?![а-я])`), new RegExp(`(?:^|[^а-я])${REEKS_RU}(?: ${NOT_GAS_RU}[а-я]+){0,3} ${BY_GAS_RU}`), new RegExp(`(?:^|[^а-я])${BY_GAS_RU}(?:(?:,? ${NOT_GAS_RU}[а-я]+){0,3},? ${SMELLS_RU}|(?: [а-я]+)? ${REEKS_RU})(?![а-я])`),
  new RegExp(`(?:^|[^а-я])(?:${SMELLS_RU}|запах[а-я]*)(?: ${NOT_GAS_RU}[а-я]+){0,3} газов[а-я]* (?:${GAS_PIPE_RU}|${GAS_MACHINE_RU})`), new RegExp(`(?:^|[^а-я])газов[а-я]* (?:${GAS_PIPE_RU}|${GAS_MACHINE_RU})(?: ${NOT_GAS_RU}[а-я]+){0,2} ${SMELLS_RU}(?! (?!чем-то)(?:[а-я]+(?:ом|ем|ью|ами|ями|ои|еи)(?![а-я])|(?:под|при)?(?:горел|пален|жарен)))`),
  new RegExp(`(?:^|[^а-я])запах(?:а|у|ом|и)?(?: ${NOT_GAS_RU}[а-я]+){0,2} (?:газ(?:а|ом|у)?|пропан[а-я]*|метан[а-я]*|бутан[а-я]*|серы|сероводород[а-я]*)(?![а-я])`), new RegExp(`(?:^|[^а-я])(?:утечк|протечк)[а-я]*(?: (?!вод)[а-я]+){0,2} (?:газ(?:а|у|ом)?|пропана|метана)(?![а-я])`), new RegExp(`(?:^|[^а-я])${SMELLS_RU} (?:сильно |вроде |как будто |словно )?(?:серои|сероводородом)(?![а-я])|сернист[а-я]* запах`), new RegExp(`(?:^|[^а-я])утечк[а-я]*(?: (?!вод)[а-я]+)? газов[а-я]* (?:${GAS_PIPE_RU}|плит)`), /(?:^|[^а-я])газов[а-я]* утечк/,
  /чувств[а-я]+(?: [а-я]+)? газ(?![а-я])/, /(?:^|[^а-я])(?:чую|чуем|ощущаю|ощущаем)(?: [а-я]+)? газ(?![а-я])/, /(?:^|[^а-я])(?:надыша|отрави|отравл)[а-я]* (?:[а-я]+ )?газом/,
  /(?:^|[^а-я])(?:вонь|вони|вонища|духан|смрад)(?: [а-я]+)? газ(?:а|ом|у)?(?![а-я])|(?:^|[^а-я])газов[а-я]* (?:запах|вонь)|(?:^|[^а-я])газ,? (?:запах|утечк|протечк)[а-я]*(?![а-я])(?! (?:вод|труб|кран|канализ))|(?:^|[^а-я])(?:нюхаю|нюхаем|дышу|дышим) газ(?:ом)?(?![а-я])|(?:^|[^а-я])вит[іi]к(?: [а-я]+)? газ/,
  /(?:^|[^а-я])газ не (?:перекрыва|закрыва|выключа|отключа)|(?:^|[^а-я])газов[а-я]* (?:кран|вентил)[а-я]* не (?:до конца |полностью )?(?:перекрыва|закрыва)|(?:^|[^а-я])не (?:до конца |полностью )?(?:перекрыва|закрыва)[а-я]* (?:до конца |полностью )?(?:газ(?![а-я])|газов[а-я]* (?:кран|вентил))/, /(?:^|[^а-я])(?:плит|духовк|баллон|конфорк)[а-я]* (?:[а-я]+ )?травит(?![а-я])(?! вод)/,
  /(?:^|[^а-я])(?:просверлил|проткнул|проколол|задел|сломал|продырявил|перерезал|разрезал|перепилил|перебил)[аи]?(?:сь|ся)? (?:[а-я]+ )?(?:газов[а-я]* (?:труб|шланг)|(?:труб|шланг)[а-я]* (?:газов|с газом|газа(?![а-я])))/, new RegExp(`(?:^|[^а-я])(?:шипит|свистит|сифонит|травит|пропускает) (?:[а-я]+ )?${GAS_PIPE_RU} газов`),
  /(?:^|[^а-я])газ (?:сильно |немного |постоянно |где-то |отовсюду )?(прет|валит|шипит|свистит|сифонит|пахнет|утекает|подтекает|травит|идет|течет|вытекает|выходит(?! (?:дорог|дешев|на |в ))|просачивается|сочится)/, /(?:^|[^а-я])(?:утекает|подтекает|идет|течет|вытекает|выходит|просачивается|сочится) газ(?![а-я])(?! (?:колонк|котел|котл))/, /(?:^|[^а-я])(?:травит|шипит|свистит|сифонит|пропуска\S*) газ(?:ов[а-я]*)?(?![а-я])/,
  /(?:^|[^а-я])газов\S* (?:кран|труб\S*|счетчик\S*|баллон\S*|шланг\S*|вентил\S*|плит\S*|колонк\S*) (?:травит|пропуска(?:ет|ют|л|ла|ло|ли)?(?![а-я])(?! (?:вод|воздух)))/,
  new RegExp(`(?:^|[^а-я])газов[а-я]* (?:труб|шланг|кран|вентил)[а-я]*(?: (?!(?:и|а|но|не|если|чтобы|вод[а-я]*|труб[а-я]*|шланг[а-я]*|нужн[а-я]*|надо|прове[а-я]*|замен[а-я]*|поменя[а-я]*|установ[а-я]*|кран[а-я]*|смесител[а-я]*)(?![а-я]))[а-я]+){2,6} (?:течет|подтекает|протекает|шипит|свистит|сифонит|травит|пропускает)(?![а-я])(?! (?:вод|воздух))`),
  new RegExp(`(?:^|[^а-я])газов[а-я]* (?:труб|шланг)[а-я]*(?: (?!(?:и|а|но|не|если|чтобы|вод[а-я]*|труб[а-я]*|шланг[а-я]*|нужн[а-я]*|надо|прове[а-я]*|замен[а-я]*|поменя[а-я]*|установ[а-я]*)(?![а-я]))[а-я]+){2,6} (?:прорва|порва|сорва|взорва|лопну|треснул)[а-я]*`),
  new RegExp(`(?:^|[^а-я])(?:газов[а-я]* ${GAS_PIPE_RU}|${GAS_PIPE_RU} газов[а-я]*) (?:[а-я]+ )?(?:течет|подтекает|протекает|шипит|свистит|сифонит|травит|пропускает|${GAS_BROKE_RU})(?! (?:вод|воздух))`), new RegExp(`(?:^|[^а-я])(?:течет|${GAS_BROKE_RU}) (?:[а-я]+ )?газов[а-я]* ${GAS_PIPE_RU}`), new RegExp(`(?:^|[^а-я])${GAS_BROKE_RU} (?:[а-я]+ )?${GAS_PIPE_RU} (?:с |от )?(?:газ|пропан)(?:ом|а)(?![а-я])|(?:^|[^а-я])${GAS_PIPE_RU} (?:с |от )?(?:газ|пропан)(?:ом|а)(?: [а-я]+)? ${GAS_BROKE_RU}`), /(?:тухл|протух|гнил)\S* я[ие]?ц/,
  new RegExp(`(?:^|[^а-я])${HOLE_RU} (?:в |на |у )?(?:(?!(?:возле|около|рядом|вокруг|под|над|за|для|от|вместо|без)(?![а-я]))[а-я]+ )?(?:газов[а-я]* ${GAS_PIPE_RU}|(?:труб|шланг|магистрал|баллон)[а-я]* (?:с |от )?(?:газ(?:ом|а)|пропан(?:ом|а))(?![а-я]))`), new RegExp(`(?:^|[^а-я])взрыв[а-я]* (?:[а-я]+ )?газов[а-я]* ${GAS_MACHINE_RU}|(?:^|[^а-я])(?:прорыв|выброс)[а-я]* газа(?![а-я])`),
  /\b(?:pa(?:h|kh|x)n[ei]t|von[yi]?a[ye]*t) (?:[a-z]+ ){0,2}ga[sz](?:om|am)?\b|\bzapa(?:h|kh|x) ga[sz]a?\b|\but[ei]chk[aiu] ga[sz]a?\b/, // in Latin letters: "pahnet gazom"
];
const GAS_NOT_RU = /(^|[^а-я])не (?=(?:пахнет|пахло|пахнуть|запахло|воняет|воняло|несет|прет|тянет|идет|течет|выходит|утекает|пропуска|травит|шипит|чувств|чую|ощуща))/g; // "не пахнет газом" is joined: no leak
// A gas or carbon-monoxide alarm going off is an emergency too ("CO alarm going off", "suena el detector de gas",
// "датчик газа постоянно пищит"); one that is not going off ("not going off", "no suena", "не сработал") is not.
const GAS_DEVICE_EN = '(?:natural gas|gas|methane|propane|co2?|carbon (?:mon|di)oxide|monoxide)(?: line| pipe)?(?: leak)? (?:detector|sensor|alarm|monitor|detection system)s?';
const ON_EN = '(?:(?:found|finds|detected|is showing|showing|shows|showed) an? (?:gas )?leak|won\'?t stop(?! chirp)|will not stop(?! chirp)|doesn\'?t stop(?! chirp)|does not stop(?! chirp)|keeps going off|going off|goes off|went off|gone off|beep(?:s|ing|ed)?|buzz(?:es|ing|ed)?|sounding|sounded|alarming|triggered|activated|ringing|blaring|screaming|detected|is detecting|detecting)';
const GAS_DEVICE_ES = '(?:detector|alarma|sensor)(?:es|s)? de (?:fugas? de )?(?:gas|monoxido|co2?)';
const ON_ES = '(?:chilla|chillando|suena|suenan|sonar|sono|sonaron|sonando|pita|pitan|pitar|pito|pitando|se activo|se activaron|se disparo|se dispararon|se ha activado|se han activado|se ha disparado|se han disparado|se prendio|se encendio|activad[oa]s?|detecto)';
const GAS_DEVICE_RU = '(?:газов\\S* (?:датчик|сигнализац|сигнализатор)\\S*|(?:датчик|сигнализац|сигнализатор|газоанализатор)\\S*(?: утечки| протечки)?(?: угарного| природного)? газа|(?:датчик|сигнализац|сигнализатор)\\S* (?:со|co)(?![а-яa-z])|газоанализатор\\S*)';
const ON_RU = '(?:сработал\\S*|срабатыва(?:ет|ют|л[аио]?)(?![а-я])|пищит(?![а-я])|пищат(?![а-я])|запищал\\S*|звенит(?![а-я])|зазвенел\\S*|орет(?![а-я])|воет(?![а-я])|завыл\\S*|гудит(?![а-я])|загудел\\S*|сигналит(?![а-я])|сигналят(?![а-я])|подает (?:звуковои )?сигнал\\S*|подают (?:звуковои )?сигнал\\S*|(?:начал|стал)\\S* (?:пищать|звенеть|сигналить|выть|гудеть)|не (?:перестает|прекращает) (?:пищать|звенеть|сигналить|выть|гудеть))';
const GAS_NOT = [
  new RegExp(`\\b(?:not|never|isn'?t|wasn'?t|didn'?t|doesn'?t|won'?t|don'?t|hasn'?t|haven'?t|hadn'?t|stopped|quit)(?: (?!stop)[a-z]+)? ${ON_EN}`, 'g'), // "won't stop beeping" is still beeping
  /\bno (?:natural gas|gas|co|carbon monoxide|methane|propane)(?: leak)? (?:was |is |has been )?detected\b/g,
  new RegExp(`\\bno (?:esta |estan |ha |han )?${ON_ES}|\\b(?:dejo|dejaron|paro|pararon|ha dejado|han dejado) de (?:sonar|pitar)\\b`, 'g'),
  new RegExp(`((?:^|[^а-я]))не (?=${ON_RU})`, 'g'), // joined into one word: "несработал" is no alarm
  // no leak found, no gas smell ("the test found no leaks", "didn't find a leak", "no gas smell", "no huele a gas", "утечка не обнаружена")
  /\bno (?:gas |propane )?leaks? (?:was |were )?(?:found|detected)\b|\b(?:found|finds|showed|shows|showing|detected) no (?:gas )?leaks?\b|\b(?:didn'?t|did not|doesn'?t|does not|hasn'?t|has not) (?:find|show|detect)(?: an?| any)?(?: gas)?(?: leaks?)?\b|\bno (?:gas|propane) (?:smell|odou?r)\b|\bno (?:smell|odou?r) of (?:natural )?(?:gas|propane)\b|\b(?:don'?t|do not|doesn'?t|does not|can'?t|cannot|didn'?t|did not) smell(?: like| of)? (?:any )?(?:natural )?(?:gas|propane)\b|\bno huele a gas\b|\bsin (?:olor a gas|fugas?)\b|\bno (?:se )?(?:encontr|detect)\w* (?:ninguna )?fugas?\b|(?:^|[^а-я])(?:утечк\S* (?:газа )?не (?:обнаружен|выявлен|найден)\S*|не (?:нашл|нашел|обнаружил|выявил)\S*(?: утечк\S*)?(?: газа)?|без утечк\S*)/g,
  // the smell or the leak said not to be there in other words: "not a gas leak", "no hay olor a gas", "no sale gas", "запаха газа нет", "нет утечки"
  /\b(?:no|not|not a|isn'?t a|never|no longer) (?:natural )?(?:gas|propane) (?:leaks?|smell|odor)\b|\b(?:not|never|no longer|stopped) smell(?: like| of)? (?:any )?(?:natural )?(?:gas|propane)\b|\bno (?:hay|es|tiene|siento|se siente|percibo|detecto) (?:una? |ningun[ao]? |el |la )?(?:olor|fugas?|escapes?)(?: (?:a|de|del) (?:gas|propane))?\b|\bno (?:me |se |le )?(?:huele|huelo|sale|tira|pierde|escapa) (?:nada )?(?:a |el |de )?(?:gas|propane)\b/g,
  /(^|[^а-я])(?:(?:нет|нету|без|никакого|не было) (?:[а-я]+ )?(?:запаха|утечки|утечек)(?: газа)?|не (?:чувств|чу[юе]|ощуща|слыш)[а-я]* (?:[а-я]+ )?(?:запах[а-я]* )?(?:газ[ау]?|газом)|запах[а-я]*(?: газа)? (?:нет|нету|не (?:чувств|ощуща|слышн|было)[а-я]*)|утеч[а-я]*(?: газа)? (?:нет|нету|не было)|перестал[а-я]* (?:пахнуть|вонять)(?: газом)?)(?![а-я])/g,
  // "gas line is not leaking", "my stove isn't leaking gas" ("doesn't stop leaking" is a leak)
  /\b(?:not|never|isn'?t|aren'?t|wasn'?t|doesn'?t|don'?t|didn'?t|no longer)(?: (?!stop|quit|only|just|sure)[a-z]+)? leak(?:s|ing|ed)?(?: (?:any )?(?:natural )?(?:gas|propane))?\b/g,
  // a leak that was repaired already, no gas felt: "gas leak was fixed, now patch the wall", "утечку газа устранили", "no siento gas"
  /\bgas leaks? (?:was|were|is|are|has been|have been|got) (?:already |just |all |now )?(?:fixed|repaired|sealed|resolved|stopped)\b|\bfugas? de gas (?:ya )?(?:fue|esta|quedo) (?:ya )?(?:reparad|arreglad)a\b|\bya (?:arreglaron|repararon|arregle|repare) la fuga de gas\b|\bno (?:se )?(?:siento|siente|sentimos|percibo) (?:el |nada de )?gas\b|(?:^|[^а-я])утечк[а-я]*(?: газа)? (?:уже )?(?:устран|почин|заделал|ликвидир)[а-я]*/g,
];
const GAS_ALARM_ON = [
  new RegExp(`\\b${GAS_DEVICE_EN}(?:'s)?(?:,? [a-z']+){0,4},? ${ON_EN}\\b`), /\b(?:natural gas|gas|co|carbon monoxide|methane|propane) (?:leak )?(?:was |is |has been )?detected\b/,
  new RegExp(`\\b(?:beeping|sounding|blaring|ringing|buzzing) (?:[a-z]+ ){0,2}${GAS_DEVICE_EN}\\b`),
  new RegExp(`\\b${GAS_DEVICE_EN} (?:is |was )?(?:says|said|reads|reading|shows|showing|showed) (?:there is |that there is )?(?:high |a lot of |some )?(?:co|carbon monoxide|gas|\\d{2,4})\\b`),
  new RegExp(`\\b${GAS_DEVICE_ES}\\b.{0,25}\\b${ON_ES}\\b`), new RegExp(`\\b${ON_ES} (?:el |la |los |las |mi |mis )?${GAS_DEVICE_ES}\\b`),
  new RegExp(`(?:^|[^а-я])${GAS_DEVICE_RU}(?:,? [а-я]+){0,3},? ${ON_RU}`), new RegExp(`(?:^|[^а-я])${ON_RU}(?: [а-я]+){0,2} ${GAS_DEVICE_RU}`),
];
// Installing, replacing or buying a gas sensor is planned work ("install a gas leak sensor"): with such a word the sensor's name
// is taken out before the leak words are read. Without one ("gas leak detector found a leak") the leak words still count.
const GAS_SENSOR = /\b(natural gas|gas|propane|methane)( line| pipe)?( leak)? (detector|sensor|alarm|monitor)s?\b|\b(gas|propane)( leak)? detection systems?\b|систем\S* (?:контроля|обнаружения|защиты от) (?:утечк|протечк)\S* газа|\b(detector|alarma|sensor)(es|s)? de (fugas? de )?gas\b|(газов\S* )?(датчик|сигнализатор|сигнализац|газоанализатор)\S*( утечки| протечки)?( газа)?/g;
const GAS_PLANNED = /\b(install\w*|replac\w*|mount\w*|set up|setup|buy\w*|new|add|adding|recommend\w*|price|cost|quote|upgrade\w*|hardwir\w*|hard-wir\w*|put in|swap\w*)\b|\bhow much\b|\b(?:need|needs|needed|want|wants|looking for)(?: to (?:install|replace|buy|get|add|put in))? (?:a |an |new |another |some )*(?=(?:natural gas|gas|propane|methane|co|carbon monoxide)(?: line| pipe)?(?: leak)? (?:detector|sensor|alarm|monitor|detection system))|\b(?:necesito|necesita|necesitamos|busco|buscamos|quiero)(?: (?:un|una|unos|unas|nuevo|nueva))* (?=(?:detector|alarma|sensor)(?:es|s)? de)|\b(instalar|instalacion|cambiar|cambio|reemplaz\w*|poner|colocar|comprar|nuev[oa]s?|montar|presupuesto|precio|cuanto (cuesta|vale|cobran))\b|(?:^|[^а-я])(?:установ|постав|замен|поменя|монтаж|подключ|купить|покупк|нужен|нужна|нужны|новы|нова|подобрать|цена|стоимост|сколько стоит)/;
// A leak test of a new gas line is planned work too.
const GAS_TEST = /\b(?:gas|propane) (?:line |pipe |tank )?(?:leak|pressure) (?:test|testing|check|inspection)s?\b|\b(?:prueba|inspeccion) de (?:fugas? de )?gas\b|опрессовк\S*( газ\S*)?|проверк\S* (?:герметичност\S*|на утечк\S*)( газ\S*)?/g;
// A sensor that is broken, checked or out of battery is a job too ("gas leak sensor is broken", "проверить датчик утечки газа").
const GAS_SENSOR_JOB = /\b(broken|broke|not working|isn'?t working|doesn'?t work|does not work|stopped working|won'?t turn on|dead|batter(y|ies)|chirp\w*|check\w*|test\w*|inspect\w*|repair\w*|fix\w*|servic\w*|calibrat\w*|expired)\b|\b(no funciona|descompuest[oa]s?|rot[oa]s?|revisar|revision|probar|prueba|reparar|arreglar|bateria|pilas?)\b|(?:^|[^а-я])(?:не работа|сломал|сломан|провер|ремонт|почин|батаре|калибр)/;
// ...but a test or a check that found a leak is a leak ("the gas leak check found a leak", "failed the pressure test").
const GAS_FOUND = /\b(found|finds|showed|shows|showing|detected|failed|fails)\b|\b(encontr\w*|detecto|detectaron|fallo)\b|(?:^|[^а-я])(?:нашл|нашел|обнаружил|выявил|показал|не прошл)/;
// Water that smells of rotten eggs or sulfur is the water, not a gas leak ("hot water smells like rotten eggs"); a water heater
// that smells of it may be a gas leak and still warns.
const WATER_SMELL = [
  "\\b(?:hot |cold |tap |well |drinking |shower |faucet |sink |city )?water\\b(?! heater| tank| softener)",
  "(?: (?:from|in|out of|at|coming out of|coming from) (?:the |my |our |a )?(?:tap|taps|faucet|faucets|shower|showers|sink|sinks|kitchen sink|bathroom sink|well|house|home|apartment|condo|kitchen|bathroom|pipes|tub|bathtub|filter|softener))?",
  "(?: (?:is|looks|tastes|seems|turned|became|comes out) [a-z]+(?:,? and|,)?)?(?: (?:now|still|also|really|suddenly|always|sometimes|definitely|kind of|sort of|(?:is |has )?(?:started|starts|starting|began|begins|beginning)(?: to)?))*",
  " (?:(?:smells?|smelling|smelled|stinks?|has an? (?:smell|odou?r))(?: like| of)? (?:sulfur|sulphur|(?:rotten )?eggs?)\\b|has an? (?:sulfur|sulphur|(?:rotten )?eggs?) (?:smell|odou?r)\\b)",
  "|\\b(?:sulfur|sulphur|(?:rotten )?eggs?)(?: smell| odou?r)?(?: only| just)?(?: in| from| with)? (?:the |my |our )?(?:hot |cold |tap |well |drinking )?water\\b(?! heater| tank)",
  "|\\bagua\\b(?: caliente| fria| potable| del pozo| de la llave| del grifo)?(?: (?:de|en|del|de la|de mi|en mi|en la|en el) (?:mi |la |el |nuestra |nuestro )?(?:casa|departamento|apartamento|llave|grifo|regadera|ducha|pozo|cocina|bano|tuberia|tina|fregadero|lavabo|lavamanos|filtro))?",
  "(?: (?:esta|sale|se ve) [a-z]+(?:,? y|,)?)?(?: (?:ahora|todavia|tambien|siempre|a veces|ya))* (?:huele|apesta|tiene olor) a (?:huevos? podridos?|azufre)\\b",
  "|(?:^|[^а-я])(?:горяч\\S* |холодн\\S* |питьев\\S* )?вод(?:а|ы|у|е|ои)(?![а-я])(?: (?:в|из|из-под|на|после) (?:нашеи |нашем |моеи |моем )?(?:квартир|дом|кран|душ|скважин|колод|кухн|ванн|труб|бане|систем|фильтр|смесител|раковин)[а-я]*)?",
  "(?: (?:мутн|желт|ржав|коричнев|бел|странн|плох|грязн)[а-я]*(?:,? и|,)?)?(?: (?:теперь|сильно|очень|иногда|всегда|снова|опять|стала|начала|тоже|еще|уже))* (?:пахнет|воняет|отдает|запахла|завоняла|пахла|воняла|пахнуть|вонять) (?:тухл\\S* яиц\\S*|сероводород\\S*|серои(?![а-я]))",
  "|(?:тухл\\S* яиц\\S*|сероводород\\S*|серы|серои)(?: [а-я]+)? (?:от|из|в) (?:горяче\\S* |холодно\\S* |питьево\\S* )?вод(?:ы|е|ои)(?![а-я])",
  "|(?:^|[^а-я])(?:от|из) (?:горяче\\S* |холодно\\S* |питьево\\S* )?(?:воды|крана)(?: [а-я]+){0,2} (?:запах|пахнет|воняет|несет) (?:тухл\\S* яиц\\S*|сероводород\\S*|серы|серои)",
].join('');
const GAS_WATER_SMELL = new RegExp(WATER_SMELL, 'g'), GAS_WATER_ANY = new RegExp(WATER_SMELL);
// Carbon monoxide in the air ("furnace leaking carbon monoxide", "угарный газ в доме"), where no sensor and no check is spoken of.
const CO_SENSOR = /\bno (?:carbon )?monoxide\b|\b(?:detect|sensor|alarm|monitor|test|check|inspect|prueb|revis)|(?:^|[^а-я])(?:датчик|сигнализ|детектор|газоанализ|провер|измер)/;
const CO_HERE = new RegExp([
  '\\b(?:carbon )?monoxide (?:leak|poison|fumes|smell|level|reading|coming|in (?:the |my |our |a )?(?:house|home|apartment|condo|garage|kitchen|basement|bedroom|room|air)\\b)',
  '\\bco (?:poison|fumes)|(?:^|\\b(?:a|the|possible|is|have|has|got|our|my|for|from|with|think) )co leak\\b(?! repair)|\\b(?:leak(?:s|ing)?|high|emitting|releasing|poisoned by|poisoning from|full of)(?: of)? carbon monoxide\\b',
  '\\b(?:leaking|emitting|releasing|high) co\\b(?! (?:\\d|[a-z]+ing\\b|springs|llc|inc|and))',
  '\\bmonoxido(?: de carbono)? (?:en (?:la |mi |el )?(?:casa|cocina|cuarto|garaje|departamento|apartamento|aire|sala|recamara)|saliendo|sale)\\b|\\b(?:fuga|escape|intoxica|envenena)[a-z]* (?:de |por |con )monoxido\\b',
  '(?:^|[^а-я])угарн[а-я]* газ (?:в|из|от|пошел|попал|скап|скоп)',
].join('|'));
// Gas of another kind is taken out before the leak words are read: from the sewer (a dry trap), of an air conditioner or a fridge.
const OTHER_GAS = [
  '\\b(?:sewer|sewage|septic) gas(?:es)?\\b', '\\bgas(?:es)? del? (?:drenaje|alcantarilla[a-z]*|cloaca|caneria|desague)\\b', 'канализационн[а-я]* газ[а-я]*',
  '\\b(?:refrigerant|freon|a/?c|ac unit|air condition(?:er|ing)|mini ?split) (?:gas )?leak[a-z]*', '\\b(?:gas|refrigerant|freon)(?: gas)? leak[a-z]* (?:in|from|on|at) (?:the |my |our )?(?:a/?c|air condition[a-z]*|mini ?split)\\b',
  '\\bfugas? (?:de |del )?gas (?:refrigerante|(?:del|en el|de mi|en mi) (?:aire|clima|minisplit|refri[a-z]*|congelador))\\b', '\\b(?:aire(?: acondicionado)?|minisplit) (?:con |tiene |tiene una |tira )?(?:fugas? (?:de |del )?)?gas\\b',
  'утечк[а-я]* (?:газа|фреона|хладагента)? ?(?:из|в|у|на) (?:кондиционер|сплит|холодильник)[а-я]*', '(?:кондиционер|сплит)[а-я]* (?:[а-я]+ )?утечк[а-я]*(?: газа| фреона)?',
].join('|');
const OTHER_GAS_ALL = new RegExp(OTHER_GAS, 'g'), OTHER_GAS_ANY = new RegExp(OTHER_GAS);
// The appliance or the tank itself burst or exploded, in the three languages.
const GAS_BLOWN = [
  new RegExp(`\\b(?:gas|propane) ${GAS_THING_EN}(?: (?!(?:and|but|or|not|near|by|didn'?t|glass|doors?|windows?|knobs?|lights?|bulbs?|igniter|ignitor|room|closet)\\b)[a-z']+){0,3} ${BLOWN_EN}\\b(?! (?:(?:a|an|the|its|my|our|water|supply|cold|hot) )*(?:pipes?|hoses?|lines?|valves?|connectors?)\\b)|\\b${BLOWN_EN} (?:gas|propane) ${GAS_THING_EN}\\b`),
  new RegExp(`\\b${GAS_THING_ES} (?:de|a|con) (?:gas|propane)(?: (?!(?:y|pero|o|no)\\b)[a-z]+){0,3} ${BLOWN_ES}\\b|\\b${BLOWN_ES}(?: (?!no\\b)[a-z]+){0,2} ${GAS_THING_ES} (?:de|a|con) (?:gas|propane)\\b`),
  /\bexplosion (?:(?:de|del|por|en) )(?:[a-z]+ ){0,4}(?:gas|propane)\b|\bexplot(?:o|aron) (?:[a-z]+ ){0,4}(?:gas|propane)\b|\bgas (?:[a-z]+ ){0,2}explot(?:o|aron)\b/,
  new RegExp(`(?:^|[^а-я])${BLOWN_RU}(?: ${PART_RU}[а-я]+){0,2} ${GAS_THING_RU}|(?:^|[^а-я])${GAS_THING_RU}(?: ${PART_RU}[а-я]+){0,2} ${BLOWN_RU}`), /(?:^|[^а-я])(?:взрыв[а-я]* (?:[а-я]+ )?газа(?![а-я])|взорвал[а-я]* (?:[а-я]+ )?газ|газ(?:ов[а-я]* [а-я]+)? (?:[а-я]+ )?взорвал)/,
];
// "the glass door of my gas oven", "el vidrio de la estufa de gas", "стекло на газовой плите", "the pipe behind the gas water heater": another thing
const PIPE_EN = '(?:pipe|hose|line|valve|tube|fitting|connector|connection)s?', TO_EN = "(?: (?:that|which|is|are|was|coming|comes|came|going|goes|leading|leads|running|runs|connected|connects|attached|hooked|feeding|feeds|supplying|supplies|up|out|right|just|back|to|on|of|for|from|at|into|in|by|near|next|beside|above|over|behind|under|below|top|the|my|our|a|this))+";
const PIPE_ES = '(?:tubo|tuberia|cano|caneria|manguera|linea|llave|valvula|toma|conexion)(?:e?s)?', TO_ES = '(?: (?:que|va|viene|sale|llega|entra|conecta|conectad[oa]|alimenta|esta|detras|atras|junto|cerca|arriba|abajo|debajo|encima|lado|a|al|de|del|en|para|hacia|por|la|el|mi|nuestro|nuestra))+';
const GAS_ASIDE = [
  // a pipe with water in it, and any pipe of a water heater or a boiler that is not called a gas pipe
  new RegExp(`\\bwater (?:supply |inlet |outlet |shut ?off |feed |main )?${PIPE_EN}${TO_EN} (?:gas|propane) ${GAS_THING_EN}`, 'g'),
  new RegExp(`\\b(?:the|a|an|my|our|one|another|main|top|bottom|hot|cold|supply|inlet|outlet|drain|relief|pressure|copper|pex|flex|flexible|metal|old|small|big|connecting) ${PIPE_EN}${TO_EN} (?:gas|propane) (?:hot |tankless |wall )*(?:(?:water )?boiler|water heater|hot water tank)s?`, 'g'),
  new RegExp(`\\b${PIPE_ES}(?: del? agua(?: (?:caliente|fria))?${TO_ES}| (?:que esta )?(?:detras|atras|junto|cerca|arriba|abajo|debajo|encima|al lado)${TO_ES}) ${GAS_THING_ES} (?:de|a|con) (?:gas|propane)`, 'g'), new RegExp(`\\b${PIPE_ES}${TO_ES} (?:calentador|boiler|termo|caldera)(?:es)? (?:de|a|con) (?:gas|propane)`, 'g'),
  new RegExp(`(?:^|[^а-я])(?:труб|шланг|подводк|вентил|кран)[а-я]*(?: (?:с водои|воды|для воды|горячеи|холоднои|водопровод[а-я]*))*(?: (?:которая|которыи|идет|идущ[а-я]*|стоит))* (?:(?:за|под|над|около|возле|рядом с|у) ${GAS_THING_RU}|(?:к|от|на|из|в|с) газов[а-я]* (?:кот[её]?л|колонк|водонагревател|боилер)[а-я]*)`, 'g'),
  new RegExp(`\\b(?:glass|doors?|windows?|knobs?|handles?|lights?|(?:light ?)?bulbs?|screens?|grates?|lids?|racks?|clock|timer)(?: (?:glass|door|panel|pane|top|cover|window))* (?:of|on|in|from|at|inside|for|to)(?: (?:the|my|our|a|this|that|front|top|old|new))* (?:gas|propane) ${GAS_THING_EN}`, 'g'),
  new RegExp(`\\b(?:pipe|hose|line|valve|tube|fitting|faucet)s? (?:right |just )?(?:by|near|next to|beside|above|over|behind|under|below)(?: (?:the|my|our|a))? (?:gas|propane) ${GAS_THING_EN}`, 'g'),
  new RegExp(`\\b(?:vidrio|cristal|puerta|perilla|manija|foco|ventana|tapa)s?(?: (?:de|del|en|a|la|el|mi|un|una|puerta|ventana))+ ${GAS_THING_ES} (?:de|a|con) (?:gas|propane)`, 'g'),
  new RegExp(`(?:^|[^а-я])(?:стекл|двер|ручк|кнопк|резинк|лампочк|крышк|окошк)[а-я]*(?: (?:в|на|у|от|из|с|дверц[а-я]*|мое[а-я]*|наше[а-я]*|нов[а-я]*|стар[а-я]*))* ${GAS_THING_RU}`, 'g'),
];
/** True when the words describe a gas leak happening now. */
export const gasDanger = (text: string | null | undefined) => {
  const t = risky(norm(text ?? '')); if (t.length <= 2) return false; // ("gas pipe busted", "se rebentó el tubo de gas")
  const said = GAS_NOT.reduce((x, r, i) => x.replace(r, i === 3 ? '$1не' : ' '), t).replace(/ {2,}/g, ' ');
  if (GAS_ALARM_ON.some((r) => r.test(said))) return true;
  // "calentador de agua" is a water heater: its smell is not the water's
  let calm = unplanned(said).replace(GAS_NOT_RU, '$1не').replace(/\b(calentador|tanque|termotanque|boiler)( de)? agua\b/g, '$1').replace(GAS_WATER_SMELL, ' ').replace(OTHER_GAS_ALL, ' ');
  if (!GAS_FOUND.test(calm)) calm = calm.replace(GAS_TEST, ' ');
  // the sensor is planned work, a repair, or said not to go off ("not going off", "не сработал"): its name is taken out first
  if (said !== t || GAS_PLANNED.test(calm) || GAS_SENSOR_JOB.test(calm)) calm = calm.replace(GAS_SENSOR, ' ');
  return GAS.some((r) => r.test(calm)) || GAS_BLOWN.some((r) => r.test(GAS_ASIDE.reduce((x, a) => x.replace(a, ' '), calm))) || (CO_HERE.test(calm) && !CO_SENSOR.test(calm));
};
/** The words say that there is no smell of gas and no leak ("I don't smell gas", «запаха газа нет»): no alarm, also not by the job they lead to. */
export const gasDenied = (text: string | null | undefined) => { const t = risky(norm(text ?? '')); return [...GAS_NOT, GAS_NOT_RU].some((r) => t.search(r) >= 0); };
/** The gas-leak service itself: its page and its search results always show the warning first. */
export const GAS_SERVICES = new Set(['gas-leak-detection-and-repair']);
// A search that begins with that job warns too, so that no way to write a leak is missed ("gas problem", "проблема с газом"),
// unless its words name planned gas work, a pro, a bill or a machine that only does not start.
const GAS_WORK = new RegExp([
  '\\b(?:install|replac|chang|swap|upgrad|mov(?:e|ing)|extend|relocat|run|cap|connect|hook|convert|test|check|inspect|certif|permit|repair|fix|servic|price|cost|quote|estimate|bill|account|station|meter|pressure|valve|shut|turn|pilot|ignit|light|start|work|heat|detect|sensor|alarm|plumb|technic|contract|handym|fireplace|furnace|boiler|tankless|dryer|grill|tank|fitter)[a-z]*\\b',
  '\\b(?:new|add|adding|pro|pros|guy|man|hoses?|appliances?|safety|work|works|how much|no gas|sin gas)\\b|\\bgas (?:to|for) |\\bneed (?:natural )?gas$',
  '\\bno (?:me |nos |le )?(?:sale|llega|hay|viene|tengo|tenemos) (?:el )?gas\\b|\\bgas para\\b|\\b(?:quiero|queremos|necesito|necesitamos) (?:tener |poner )?gas\\b|\\b(?:trabaj|manguer)[a-z]*\\b',
  '\\b(?:instal|cambi|reemplaz|nuev|poner|coloc|conect|mover|agreg|preci|cuant|cuest|cobra|presupuest|revis|prueb|inspec|medidor|recib|factur|permis|cilindr|valvul|llave|cerr|cort|abri|apag|prend|enciend|sirv|funcion|presion|calentador|secador|asador|parrill|tanque|tecnic|plomer|gasfit|gasist|maestr|repar|arregl)[a-z]*\\b',
  '(?:^|[^а-я])(?:не (?:работа|зажига|гор|включа|грее|идет)|нет газ|без газа|установ|постав|став|замен|помен|меня|подключ|подсоед|провест|провод|проклад|перенес|перенос|вывест|вывод|протян|заглуш|отключ|включ|выключ|перекр|провер|опресс|повер|свар|врез|подвод|подвест|подвед|шланг|куп(?:ить|лю|им)|нуж[её]?н[ао]? газ|газ не (?:поступ|пода|доход)|газ (?:в|на) (?:дом|гараж|баню|кухню|участок|дачу|квартиру)(?![а-я])|газ (?:для|к) |газов(?:ые|ых|ую) (?:работ|служб)|газовик|счетчик|колонк|котел|котл|боилер|водонагр|камин|цен|стоим|стоит|сколько|нов|давлен|мастер|специалист|газовщик|техник|сантехник|клапан|датчик|разреш|квитанц|оплат|ремонт|почин|обслуж|услуг|балл?он|оборудов)',
].join('|'));
/** Words of planned gas work, of a gas pro, of a bill, of another gas or of water that smells: no gas leak is meant. */
export const gasPlanned = (text: string | null | undefined) => { const t = spelled(norm(text ?? '')); return GAS_WORK.test(t) || OTHER_GAS_ANY.test(t) || GAS_WATER_ANY.test(t); };

// Sparks, smoke, a burning smell or water at outlets and wires: a fire or shock risk. Planned work ("smoke detector",
// "spark plug", "arc-fault breaker", "chimney") and a burnt-out bulb ("foco quemado", "el foco se quemó") are taken out first.
const ELEC_SKIP = /\b(smoke|fire|co|carbon monoxide)((?: ?\/ ?| ?& ?| and | or |-)(smoke|co|carbon monoxide))? (detector|alarm|sensor)s?\b|\bfire[- ](rated|resistant|pit|place|extinguisher|sprinkler|stop|block|wall)s?\b|\b(detector|alarma|sensor)(es|s)? (de|contra) (humo|incendios?|fuego|monoxido)\b|(датчик|извещател)\S* (дым|пожар)\S*|(дымов|пожарн)\S* (датчик|извещател|сигнализац)\S*|\b(focos?|bombill[oa]s?|lamparas?|bulbos?)( (de|del|de la|de mi) [a-z]+)? (que )?(ya )?(se (me |le |nos |te )?|esta |estan |quedo |quedaron )?(quemad[oa]s?|fundid[oa]s?|quemo|quemaron|fundio|fundieron)\b|\bse (me |le |nos |te )?(quemo|fundio) (el |la |los |las |un |una |mi |mis )?(focos?|bombill[oa]s?|lamparas?|bulbos?)\b|\bse (me |le |nos |te )?(quemaron|fundieron) (el |la |los |las |un |una |mi |mis )?(focos?|bombill[oa]s?|lamparas?|bulbos?)\b(?! (y|e) (el |la |los |las |un |una |unos |unas |mi |mis |su |sus )?(enchufe|contacto|tomacorriente|cable|tablero|interruptor|apagador)(s|es)?\b(?! (funciona|funcionan|sirve|sirven|anda|andan|esta|estan|no|sigue|siguen|queda|quedo|todavia|aun|bien|si)\b))|\bspark ?plugs?\b|\bsparkl\w*|\barc[- ]?fault\b|\bafci\b|искренн\S*|\bsmoke test\w*|\b(?:campanas?|extractor(?:es|as?)?|ductos?)(?: [a-z]+)? (?:de|para) (?:el )?humos?\b/g;
// Appliances and parts named after water are planned work, not water at the wiring ("water heater and outlet"), and so are a
// leak sensor, a wet bar (a home bar with a sink) and the plug of a drain or a tub.
const WATER_SKIP = /\b(water )?leak (detector|sensor|alarm|monitor)s?\b|\bwet (areas?|locations?|rated|listed)\b|\bweather[- ]?proof\b|(?:защит\S*|защищ\S*) от (?:воды|влаги|брызг)|влагозащищ\S*|водонепроницаем\S*|влагостойк\S*|\b(sensor|detector|alarma)(es|s)? de fugas?( de agua)?\b|\bwet[- ]?bars?\b|\bwet[-/ ]?(dry[- ])?(shop[- ]?)?vac(uum)?s?\b|\b(drain|sink|tub|bathtub|bath|basin|pool|spa|freeze|test|cleanout|radiator|oil) plugs?\b|\bwater (heater|softener|filter|sensor|alarm|detector|meter|pump|line|dispenser|fountain|purifier|tank)s?\b|\b(calentador|bomba|filtro|sensor|detector|medidor|suavizador|purificador|tanque)(es)? de agua\b|водонагреват\S*|водопровод\S*|водосток\S*|водоотвод\S*|водоснабж\S*|(?:фильтр|насос|датчик)\S* (?:для )?(?:(?:протечк|затоплени)\S*(?: воды)?|воды)/g;
// "water heater is smoking": the heater stays and only its water goes, before WATER_SKIP takes the two away together
const heater = (t: string) => t.replace(/\bwater (?=heaters?\b)/g, '').replace(/\b(calentador(?:es)?|bombas?) de agua(?: caliente)?\b/g, '$1').replace(/водонагревател/g, 'боилер');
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
  /\b(outlets?|sockets?|plugs?|switch(es)?|panels?|breakers?|cords?|power strips?|surge protectors?)( [a-z]+){0,2}(?:,? (?:but|and|though))?(?: it| they)?(?: is|'s| are|'re| feels| feel| gets| get| is getting| getting| got| keeps getting| became| becomes| runs| running)(?: very| really| too| so| super| extremely| kind of| a bit| a little)? (hot|warm)\b/, /\bsmell(s|ing|ed)? (of |like )?(something |something's |some |plastic |electrical )?(is )?(burning|smoke|burnt|melting)\b(?! (?:(?:from|of|after|when|while|whenever|because)(?: (?:the|my|our|i|we|she|he|they|you|a|all|every|time|last|night'?s|of))* )?(?:cook[a-z]*|fry[a-z]*|fried|bak(?:e|ed|ing)|grill[a-z]*|bbq|food|toast|oil|grease|milk|popcorn|bacon|dinner|cigar[a-z]*|tobacco|incense|candles?)\b)/,
  new RegExp(`\\bsmok(e|ing|ey)\\b.*\\b${WIRE}\\b`), new RegExp(`\\b${WIRE}\\b.*\\bsmok(e|ing)\\b`), new RegExp(`\\b${WIRE}\\b.*\\b(hot|warm) to (the )?touch\\b`), new RegExp(`\\b${WIRE}\\b.{0,20}\\b(melt(ed|ing|s)?|scorched|charred)\\b`),
  new RegExp(`\\bwater\\b.{0,30}\\b(in|into|onto|on|near|from|behind|out of|around|inside|under|over|through)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  new RegExp(`\\b(leak(s|ing|ed)?|drip(s|ping|ped)?|pour(s|ing|ed)?|spray(s|ing|ed)?)\\b.{0,15}\\b(in|into|onto|on|over|behind|inside|through|near|from|out of|around)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  new RegExp(`\\b${WIRE}\\b.{0,30}\\b(wet|damp|soaked|soaking|waterlogged|submerged|under water|dripping|drips|leaking|full of water|got water|has water)\\b`), new RegExp(`\\b(wet|damp|soaked|flooded) ${MOD}${WIRE}\\b`),
  new RegExp(`\\b${WIRE}\\b.{0,20}\\b(on fire|caught (?:on )?fire|catch(es|ing)? (?:on )?fire|in flames|flames?|burning(?! (out|through)))\\b`), new RegExp(`\\b(fire|flames?)\\b.{0,15}\\b(in|from|at|behind|inside|out of)\\b (the |an |a |my |our )?${MOD}${WIRE}\\b`),
  /\belectric(al)? (shock|fire)\b/, /\b(got|get|getting) shocked\b/, /\bshock(s|ed)? me\b/, /\b(?:got|was|were|been|almost|nearly|just) electrocuted\b|\belectrocuted (?:me|my|us|by|when|while)\b|^electrocuted$/, /\b(?:got|get|getting|was|been) zapped\b|\bzap(?:s|ped|ping)? me\b|\bzapped by\b/, /\b(?:got|get|getting|gives?|gave|giving) (?:me |us |you )?(?:an? )?(?:little |small |mild |big |bad )?shocks? (?:from|off|(?:when(?:ever)?|if|by) (?:i |we |you )?touch\w*)\b(?! (?:the |my |your )?(?:price|bill|cost|quote|estimate))/,
  new RegExp(`\\b${WIRE}\\b(?: [a-z]+){0,2} (?:is|are|gets?|feels?|keeps?) [a-z]+ing and (?:very |really )?(?:hot|warm)\\b(?! (?:air|water|tub))`), new RegExp('\\b(?:outlets?|sockets?|plugs?|switch(?:es)?|panels?|breakers?|wires?|wiring|cords?|power strips?) (?:is |are |was |were |got |has |just )*(?:burned|burnt)\\b(?! (?:out|through))'),
  /\b(?:exposed|bare|hanging|loose|dangling|touch(?:ed|ing)?)(?: [a-z]+){0,2} live (?:[a-z]+ )?(?:wires?|wiring|cables?)\b|\blive (?:[a-z]+ )?(?:wires?|wiring|cables?)\b.{0,20}\b(?:hanging|exposed|bare|dangling|sticking out|loose)\b/,
  new RegExp(`\\b(?:burn|black|scorch) marks?\\b.{0,15}\\b(?:on|around|near|behind) (?:the |my |an? )?${MOD}(?:outlets?|sockets?|plugs?|breakers?)\\b`), /\b(?:outlets?|sockets?|plugs?|breakers?)(?: [a-z]+)? (?:(?:turned|turning|went) black|(?:has|have|with|shows?) (?:[a-z]+ )?(?:burn|scorch) marks?)\b/,
  /\bwater\b.{0,20}\b(?:from|through|out of|into|in|inside) (?:the |a |an |my |our )?(?:[a-z]+ )?(?:lights?|lamps?|chandelier)\b(?! (?:green|blue|brown|yellow|gray|grey|pink|colou?r|rain|stream|flow|wells?))/,
  /\b(?:power|electric(?:al)?|utility|high voltage) (?:lines?|wires?|cables?) (?:(?:is|are|has|have|was|came|went|fell|just|hanging) )*(?:down|fell|fallen|snapped)\b(?! (?:to|the|a|my|our|from|for|into|by|along)\b)/, /\b(?:downed|fallen) (?:power |electric(?:al)? |live )?(?:lines?|wires?|cables?)\b/,
  // Spanish (accents are removed first)
  /\bchispa(s|zo|zos)?\b/, /\bchispea(n|ndo)?\b/, /\b(huele|olor) (?:(?:muy |mucho |como |raro )*a )?(plastico |cable |goma |hule )?quemado\b(?! (?:la |el |los )?(?:comida|arroz|aceite|pan|leche|cafe|frijoles))/, /\b(?:huele|olor) a (?:cables?|chamuscado|chamusquina|corto)\b/,
  new RegExp(`\\bhumo\\b.*\\b${WIRE_ES}\\b`),
  /\b(?:breakers?|fusibles?|clavijas?|multicontactos?|corto ?circuito)\b.*\b(?:hum(?:o|ean?|eando)|derr(?:iti|et)\w*)\b|\bhumo\b.*\b(?:breakers?|fusibles?|clavijas?|multicontactos?|corto ?circuito)\b/,
  new RegExp(`\\bmarcas? de quem(?:ad[oa]s?|adura|on(?:es)?)\\b.{0,20}\\b${WIRE_ES_HARD}\\b|\\b${WIRE_ES_HARD}(?: [a-z]+){0,2} (?:chamuscad|ennegrecid)[oa]s?\\b`),
  // (a burnt fuse, "fusible quemado", has only done its work)
  /\b(?:breakers?|clavijas?|multicontactos?|panel electrico)(?: [a-z]+)? (?:quemad|chamuscad)[oa]s?\b|\bse (?:me |le |nos )?(?:quem|derriti|prendi)(?:o|eron|aron) (?:el |la |los |las |un |una |mi )?(?:breakers?|clavijas?|multicontactos?|panel electrico|caja de (?:breakers?|fusibles)|extension electrica)\b|\bextension(?: electrica)? (?:se (?:me )?|esta )?(?:derr(?:iti|et)\w*|quemada|humeando)\b/,
  // after the outlet word, in the same part of the sentence ("el enchufe funciona pero el foco se fundió" is a bulb)
  new RegExp(`\\b${WIRE_ES_HARD}\\b.*\\b(hum(?:o|ean?|eando)\\b|se (me |le |nos |te )?derriti|derriti|derretid|en llamas|ardiendo|fuego|incendi)`),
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
  /\b(descarga|toque) electric/, /\b(?:da|dan|dando) (?:unos )?(?:toques|toquecitos|calambres|calambrazos)\b(?! (?:de pintura|finales))/, /\bme (?:casi )?electrocute\b|\bse (?:me )?electrocut(?:o|aron)\b/, /\bcables? (?:pelad|expuest|suelt|colgand)[a-z]*(?: [a-z]+)? con corriente\b/, /\bme (?:dio|da|dan|dieron|esta dando) (?:un |unos |una )?(?:toques?|toquecitos?|corriente|corrientazos?|calambres?|calambrazos?|descargas?)\b/,
  // Russian (ё is read as е, й as и)
  /(?:^|[^а-я])(?:за)?искр/, /гарью/, /запах гари/, new RegExp(`${RU}(?:${SMELLS_RU}|запах[а-я]*|тянет|несет)(?:,? (?!(?:не|и|а|но)(?![а-я]))[а-я-]+){0,2},? (?:горел|пален|жжен)(?![а-я]* (?:масл|жир|ед[оыу]|пищ|молок|мяс|каш|хлеб|шерст|волос))`), /оплав/, new RegExp(`${RU}дым.*${WIRE_RU}`), new RegExp(`${WIRE_RU}.*${RU}дым`),
  // a burnt or blackened outlet (a bulb and a fuse "перегорели": they have only done their work)
  new RegExp(`${RU}(?:(?:с|об|под)горел[аои]?|обугл[а-я]*|почернел[а-я]*) (?:[а-я]+ )?(?:розетк|вилк|провод|удлинител|выключател|(?:электро)?щит|автомат)|${RU}(?:розетк|вилк|провод|удлинител|выключател|(?:электро)?щит|автомат)[а-я]*(?: (?!не(?![а-я]))[а-я]+)? (?:(?:с|об|под)горел[аои]?|обугл[а-я]*|почернел[а-я]*)(?![а-я])`), new RegExp(`${RU}(?:коротит|коротят|закоротил[аои]?|коротнул[аои]?)(?![а-я])|замыкани.*${RU}дым|${RU}дым.*замыкани`),
  new RegExp(`${RU}(?:шнур|кабел|троиник|зарядк)[а-я]*(?: (?!не )[а-я]+)? (?:плавит|расплав|дымит|загорел)|${RU}(?:шнур|троиник)[а-я]*(?: (?!не )[а-я]+)? (?:горит|греется|раскал)`), new RegExp(`${RU}оголен[а-я]*(?: [а-я]+)? (?:провод|кабел)[а-я]* под напряжением|${RU}(?:провод|кабел)[а-я]* (?:торч|вис|болта|лежит|оголен)[а-я]* под напряжением`), new RegExp(`${WIRE_RU}\\S*(?: [а-я]+)? [а-я]+[еия]т(?:ся)? и (?:сильно |очень )?(?:греется|нагревается|плавится)`),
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
  new RegExp(`${RU}зали(?:л|ва|т)\\S*.{0,20}${WIRE_RU}`), new RegExp(`${WIRE_RU}\\S*.{0,20}${RU}зали(?:л|ва|т)`), /(?:бьет|бьют|бьется|бьются|удар(?:ил|яет|ит)[а-я]*|шиба[а-я]*|шарах[а-я]*|дерга[а-я]*|долбан[а-я]*|стукну[а-я]*|щипл?ет[а-я]*) (?:[а-я]+ )?током(?![а-я])|(?:^|[^а-я])током (?:[а-я]+ )?(?:бьет|бьют|удар(?:ил|яет|ит)|шиба|шарах|дерга|долбан|стукну|щипл?ет)/,
];
// A wire that fell or tore ("провод упал во двор", "se cayó un cable de luz"), but not the thin one of the internet, a TV, a phone or a doorbell.
const WIRE_FELL = /\bcables? (?:de (?:la )?luz |electricos? |de alta tension )?caid[oa]s?\b|\bse (?:cayo|cayeron) (?:un |el |los |unos )?cables?\b|(?:^|[^а-я])(?:провод|кабел)(?:а|ь|и|я)? (?:[а-я]+ )?(?:упал|оборва|порва|свисает|свисают|лежит на земле)|(?:^|[^а-я])(?:упал|оборва|порва)[а-я]* (?:[а-я]+ )?(?:провод|кабел)(?:а|ь|и|я)?(?![а-я])/;
const THIN_WIRE = /\bcables? (?:de |del |de la |de el )?(?:internet|tv|tele|television|telefono|antena|timbre|red|wifi)\b|(?:интернет|антенн|телевиз|сетев|телефон|оптическ)[а-я-]* (?:провод|кабел)[а-я]*|(?:провод|кабел)[а-я]* (?:от |для )?(?:интернет|антенн|телевиз|тв|звон|домофон|телефон|колон|наушник)[а-я]*/g;
// Water spreading fast: a burst pipe or a flood. "Flood light", a flood sensor and leak protection are planned jobs.
const FLOOD_SKIP = /\b(?:gas|propane) (?:line|pipe|main|hose)s?\b|\b(?:tubo|tuberia|cano|linea|manguera)s? (?:de|del|para|con) (?:el )?gas\b|\b(?:gas|propane) (?:tank|cylinder|bottle)s?\b|\b(?:tanque|cilindro|garrafa|bombona|balon)(?:e?s)? (?:de|del|con) (?:gas|propane)\b|газов[а-я]* (?:труб|шланг|магистрал|баллон)[а-я]*|(?:труб|шланг|магистрал)[а-я]* (?:(?:с|для|под|от) )?(?:газ(?:а|ом|у)?(?![а-я])|газов[а-я]*(?![а-я])(?! (?:кот[её]?л|колонк|плит|духовк|печ|водонагревател|боилер)))|\bafter (?:a |the |our )?flood(?:ing)?\b|\bto (?:stop|prevent|avoid) (?:the |yard |basement |garage )?flooding\b|\bdespues de (?:la |una )?inundacion\b|после (?:потопа|затоплени[а-я]*|залива)(?![а-я])|\b(?:luz|luces|lamparas?|reflector(?:es)?|focos?) de inundacion\b|\bflood[- ]?(lights?|lamps?|sensors?|alarms?|detectors?|zones?|insurance|vents?|barriers?|gates?|protection|prevention|control)\b|\b(sensor|detector|alarma)(es|s)? de (inundacion|agua|fugas?)\b|(?:датчик|сигнализатор)\S* (протечк\S*|затоплени\S*|потоп\S*|воды)|от (протечек|затоплени\S*|потоп\S*)|водосточн\S* труб\S*|труб\S* водосточн\S*/g;
// What holds water under pressure. A fan ("вентилятор") is no tap ("вентиль"), the hose of a shower or a vacuum cleaner is no water line, and a gutter torn off by the wind is taken out above.
const PLUMB_RU = '(?:труб(?!к|оч)|шланг(?![а-я]* (?:(?:от|для) )?(?:душ|пылесос|полив|садов))|кран|вентил(?=(?:ь|я|ю|ем|и|еи)(?![а-я]))|радиатор|батаре(?!ик)|боилер|водонагревател|подводк|бачок)[а-я]*', TORE_RU = '(?:сорвал|вырвал|порвал|разорвал|взорвал|рванул|оторвал|лопнул|треснул)';
const WET_ES = '(?:tubos?|tuberias?|canos?|canerias?|mangueras?|llaves?|valvulas?|calentador(?:es)?|boiler|tinacos?|tanques?|flotador(?:es)?|grifos?|regaderas?|duchas?|drenajes?|conexion(?:es)?|lavadoras?|lavavajillas|lavaplatos|inodoros?|excusados?|taza|tina|cisternas?|bombas?|toma|radiador(?:es)?|agua)';
// The same for water: "I drilled into a water pipe", "perforé la tubería de agua", «я пробил трубу с водой»; a drill, a nail or a screw in a pipe that is not named hit water most likely.
const WATER_LINE_EN = '(?:(?:main|cold|hot|old|copper|pvc|pex|underground|buried|plastic|metal|small|big) )*(?:water|sprinkler|irrigation) (?:supply |main )?(?:line|pipe|main|hose)s?', ANY_PIPE_EN = '(?:copper |pvc |pex |old |hidden )*pipes?\\b(?! (?:clamp|bracket|strap|hanger))';
const FLOOD_HURT = [
  ...cutEn(WATER_LINE_EN), new RegExp(`\\b(?:drilled|nailed|screwed|saw(?:ed|n)) (?:right |straight |a hole )?(?:into|through) ${THE_EN}${ANY_PIPE_EN}`), new RegExp(`\\b(?:nail|screw|drill(?: bit)?) (?:just |accidentally )?(?:went (?:right |straight )?(?:into|through)|hit|punctured|pierced) ${THE_EN}${ANY_PIPE_EN}`),
  new RegExp(`\\b(?:water|supply|washer|washing machine|dishwasher|toilet|sink|faucet|fridge|refrigerator|ice ?maker) (?:supply )?(?:lines?|hoses?|connectors?) (?:has |have |just |had )*(?:burst|exploded|ruptured|split open|blew (?:up|apart)|${OFF_EN})`),
  breakEs('(?:tuberia|tubo|cano|caneria|linea|manguera)(?:e?s)? (?:principal )?del? agua'),
  new RegExp(`(?:^|[^а-я])(?:${PIERCE_RU}|${HIT_RU}(?: [а-я]+){0,3} (?:в|по|на)) (?:[а-я]+ ){0,2}(?:водопроводн[а-я]* (?:труб|шланг)|(?:труб|стояк|шланг)[а-я]* (?:(?:с|от) (?:холодн[а-я]* |горяч[а-я]* )?вод|водопровод|(?:холодн|горяч)[а-я]* вод|отоплени))`),
  /(?:^|[^а-я])(?:просверл|проткн|продыряв)[а-я]*л[аи]? (?:[а-я]+ ){0,2}труб[уы](?![а-я])/, new RegExp(`(?:^|[^а-я])попал[аи]? (?:[а-я]+ )?${TOOL_RU} в (?:[а-я]+ )?труб[уы](?![а-я])|(?:^|[^а-я])${TOOL_RU} (?:[а-я]+ )?(?:попал|вошел|угодил)[аи]? в (?:[а-я]+ )?труб[уы](?![а-я])`),
];
const FLOOD = [
  ...FLOOD_HURT,
  /\bflood(ed|ing|s)?\b/, /\bwater mains? (?:is |has |just )?(?:break|broke|broken|burst|ruptured?)\b/, /\bburst(ing)? (water )?(pipes?|water lines?|supply lines?|hoses?)\b/, /\b(?:(?:water|supply) lines?|pipes?) (?:has |have |just |had )?(?:burst|broke|exploded|split|ruptured)\b/, /\b(?:broken|ruptured) (?:water )?(?:pipes?|water lines?|supply lines?|water mains?)\b/,
  // the break as a noun: "water line rupture", "ruptura de la tubería"
  /\b(?:(?:water|supply) (?:line|pipe|hose)|pipe)s? (?:rupture|break|breakage|explosion)s?\b/, /\b(?:rupture|break)s? (?:in|of) (?:the |a |my |our |this )?(?:(?:water|supply) (?:line|pipe|main|hose)|pipe)s?\b/, /\b(?:ruptura|rotura|reventon|rompimiento|estallido|quiebre)(?:e?s)? (?:de|del|en) (?:el |la |las |los |una? |mi )?(?:tuberia|tubo|cano|caneria|manguera)s?\b/,
  // "the water line next to the heater burst", "the hose behind the washer burst"
  /\b(?:(?:water|supply|washer|washing machine|dishwasher|toilet|sink|faucet|shower|fridge|ice ?maker) (?:lines?|hoses?|connectors?|valves?)|pipes?|hoses?)(?: (?!(?:and|but|or|not|no|never|might|may|could|can|if|before|so|will|would|to (?:burst|explode|rupture)|doesn'?t|don'?t|didn'?t|won'?t|isn'?t)\b)[a-z']+){1,8} (?:burst|exploded|ruptured|split open|blew (?:up|off|apart))\b/,
  /\bwater (is )?(everywhere|pouring|gushing|spraying|spreading|shooting)\b/, /\bwater (is )?(pouring|gushing|coming|dripping|leaking|running|streaming) (down )?(through|from|out of) (the |my |our )?ceiling\b/, /\bceiling (?:is |keeps |started )?(?:leaking|dripping|pouring) (?:water|a lot|badly|everywhere)\b/,
  /\bwater (is )?all over (the |my |our )?(floors?|place|house|home|kitchen|bathroom|basement|garage|room|laundry|hallway|carpet)\b/,
  /\b(basement|room|kitchen|garage|house|floor|bathroom|laundry|crawl ?space) (is )?(filling|filled) (up )?with water\b/,
  /\b(?:water heater|water tank|boiler|washer|washing machine|dishwasher|toilet|valve|radiator) (?:has |have |just |had )?(?:burst|exploded|blew up)\b/,
  /\b(?:toilet|sink|bathtub|tub|shower|washer|washing machine|dishwasher|water) (?:is |keeps |started |was |just |has |won'?t stop |will not stop |can'?t stop )*overflow(?:s|ing|ed)\b(?! (?:drain|plate|cover|gasket|valve|pipe|tube|hole))/,
  /\binunda(cion|do|da|ndo)\b/, /\bse (?:me |nos |le |te )?(?:esta |esta )?inund/, /\bagua a chorros\b/, /\btecho (?:[a-z]+ )?chorrea(?:ndo)?\b/, /\bagua (?:que )?(?:cae|cayendo|chorreando|goteando|entrando) (?:del|por el) techo\b|\b(?:cae|cayendo|gotea|goteando|entra|entrando) (?:mucha )?agua (?:del|por el) techo\b/, /\b(tubo|tuberia|cano|caneria) (roto|rota|revento|reventad[oa]|quebrad[oa])\b/, /^(?:ayuda |auxilio )?se (?:me |nos )?revento[.!? ]*$/, new RegExp(`\\b${WET_ES}\\b(?: (?!(?:no|nunca|y|pero|si|para|antes)\\b)[a-z]+){0,8} revent(?:o|aron|ad[oa]s?)\\b|\\brevent(?:o|aron|ad[oa]s?)\\b(?: [a-z]+){0,3} ${WET_ES}\\b`),
  /\bfuga (?:muy )?(?:grande|fuerte|enorme) de agua\b|\b(?:mucha agua|chorros? de agua|agua a chorro)(?: [a-z]+)? (?:de|del|por) (?:la |el |una? )?(?:pared|techo|piso|tubo|tuberia)\b/, /\bse (me |nos |le |te )?(revento|rompio|quebro) (una |la |el |un )?(tuberia|tubo|cano|caneria)\b/, /\brevento (la |una |el |un )?(tuberia|tubo|cano|caneria)\b/, /\bagua por (todos lados|todas partes|todo el (piso|suelo))\b/,
  /потоп/, /затоп/, /затаплива/, /прорвал/, /(?:прорыв|порыв|разрыв)[а-я]* (?:[а-я]+ )?(?:труб|водопровод)/, /лопнул.*труб/, /труб.*лопнул/, /хлещет/, /заливает/, /залило/, /(?:нас|меня|квартиру|потолок) залива|залива\S* (?:нас|меня|соседи|сверху)|соседи (?:сверху )?залива/,
  // a pipe, a hose or a tap that tore off, a fountain of water, and we are the ones who flood the neighbours
  new RegExp(`(?:^|[^а-я])${TORE_RU}[аои]?(?:сь|ся)? (?:(?!резьб|душев|садов|полив)[а-я]+ )?${PLUMB_RU}`), new RegExp(`(?:^|[^а-я])${PLUMB_RU}(?: (?!(?:и|а|но|не|если|чтобы|резьб[а-я]*|сад[а-я]*|огород[а-я]*|двор[а-я]*|машине|авто[а-я]*|душ[а-я]*|пылесос[а-я]*)(?![а-я]))[а-я]+){0,4} ${TORE_RU}`),
  /(?:вода|воды|бьет|льет|льется|течет)(?: [а-я]+)? (?:фонтаном|рекои|ручьем)(?![а-я])|фонтан[а-я]*(?: [а-я]+)? (?:из|с) (?:[а-я]+ )?(?:труб|кран|шланг|стен|батаре|потолк|под )/, /(?:^|[^а-я])вода (?:[а-я]+ )?(?:бьет|льет|льется|хлещет|вырывается) (?:из|с|со|сквозь|через) (?:[а-я]+ )?(?:труб|стен|пола(?![а-я])|потолк|шланг|батаре|радиатор|под )/,
  /(?:^|[^а-я])(?:топ(?:им|лю|ит|ят)|затаплива[а-я]+|залива(?:ем|ю|ет|ют)|залил[аи]?) (?:[а-я]+ )?сосед(?:еи|а|ку)(?![а-я])/,
  // the neighbours flood us ("нас топят соседи"); a bare "у нас топят" is about the heating, so the neighbours must be named
  /соседи (?:сверху )?(?:опять |снова )?(?:нас |меня )?(?:топят|затапливают|затопили|залили)|(?:топят|затапливают) (?:нас |меня )?соседи/,
  /(льется|льет|течет|бежит|капает)(?: вода)? с потолка|с потолка (?:[а-я]+ )?(?:вода )?(?:льется|льет|течет|бежит|капает)/,
  /(?:^|(?:^|[^а-я])(?!(?:горяч|холодн|ржав|грязн|мутн|желт|плох|слаб|тепл|вонюч|жестк|питьев)[а-я]* )[а-я]+ )вода (?:уже |стоит |течет |бежит )?(?:по все(?:му|и|м)|везде|повсюду|всюду)(?![а-я])(?!(?: в (?:доме|квартире))? (?:слаб|плох|ржав|мутн|желт|грязн|холодн|горяч|тепл|еле|чуть|не |нет|жестк|вонюч))|(?:^|[^а-я])(?:весь пол|вся (?:кухня|ванная|квартира)|все|полы?) в воде(?![а-я])/,
];
/** True when the words describe sparks, smoke, a burning smell or water at wiring, or that something in the house burns (lib/burning.ts): fire or shock risk. */
// "el enchufe de la lámpara" is the plug: it stays the plug when the bulb words are taken out
const ES_PLUG_OF = new RegExp(`\\b${WIRE_ES_HARD} (de la|del|de) (lamparas?|focos?|bombill[oa]s?)\\b`, 'g');
// smoke, sparks or a burning smell said not to be there ("no sale humo", "no sparks or smoke", "не искрит", "дыма нет")
const ELEC_NOT = new RegExp(`(?:\\bno (?:sparks?|smoke|burning smell|burn marks?)(?:,? (?:or|nor|no) (?:sparks?|smoke|burning smell|burn marks?))*\\b|\\b(?:didn'?t|did not|doesn'?t|does not|don'?t|do not|never|isn'?t|is not|wasn'?t|was not|aren'?t|are not) (?:spark|smok)\\w*\\b|\\bno (?:sale|salio|hay|hubo|echa|echo|tiene|vi|veo|huele a) (?:humo|chispas?|fuego|quemado)\\b|(?:^|[^а-я])(?:не (?:искрит|искрила|искрило|искрят|искрили|дымит|дымится|дымила|(?:пахнет|воняет) (?:гарью|горел[а-я]*|пален[а-я]*))|нет (?:искр|дыма|запаха гари)|(?:искр|дыма)(?: тоже)? нет)(?![а-я]))(?:,? (?:but|and|though|yet|pero|sino|y|но|а|зато|однако)(?![a-zа-я]))?`, 'g');
export const elecDanger = (text: string | null | undefined) => { const t = calm(heater(risky(norm(text ?? ''))).replace(ES_PLUG_OF, '$1').replace(ELEC_SKIP, ' ').replace(ELEC_NOT, ' ')).replace(WATER_SKIP, ' ').replace(AFTER_PREP_RU, '$1ъ'); return t.length > 2 && (ELEC.some((r) => r.test(t)) || burning(t) || fireRu(t) || WIRE_FELL.test(t.replace(THIN_WIRE, ' '))); };
// A flood said not to be there: "no flooding, just a small drip", "no hay inundación", «потопа нет», «чтобы не затопить соседей». What else the words tell stays
// ("No, flooding everywhere" denies nothing: the comma stands in between). One never seen before is here now ("never seen flooding like this", "nunca vi una inundación así",
// «такого потопа ещё не было»), and «у нас потоп нет возможности перекрыть воду» denies the tap, not the flood.
const SUCH_FLOOD_RU = /(^|[^а-я])так(?:ого|ое|ои|их|ие) (?:потоп|затоплени|наводнени)[а-я]*/g;
const FLOOD_NOT = new RegExp(['\\b(?:no|not|never|without|nothing|nobody|(?:is|was|are|were|did|does|do|has|have|had)n\'?t)(?: (?:is|was|been|has|have|had|got|gets?|seen|a|an|any|real|really|actually|yet|even|more|signs? of))* flood(?:s|ing|ed)?\\b(?! (?:like (?:this|that|it)\\b|(?:this|so|as|that) (?:bad|much|big|serious|severe|quick|fast)|before\\b|until\\b|till\\b))',
  '\\b(?:no|sin|nunca|ningun|ninguna|nada)(?: (?:hay|hubo|es|era|fue|tengo|tenemos|vi|veo|esta|estaba|estan|se|me|nos|le|les|ha|han|habido|sido|quedo|una|ninguna|alguna|todavia|aun|nada|(?:senal(?:es)?|signos?|indicios?|rastros?|riesgo|peligro) de))* inund[a-z]+(?![a-z]| (?:asi|igual|como (?:es[ta]a|la)|tan|tanto|semejante|parecida|de (?:este|esta|ese)|antes|hasta)\\b)',
  '(?:^|[^а-я])(?:потоп(?:а|ов)|(?:затоплени|наводнени)[яи]|затоплении)(?: (?:пока|еще|уже|вроде|там|тут|у нас|никакого))* (?:нет(?! (?:возможност|сил|времени|доступ))|не было|не видно|не вижу)(?![а-я])', '(?:^|[^а-я])(?:нет|без|не|не было|никакого|никаких)(?: (?:пока|еще|никакого))* (?:потоп|затоплени|наводнени)[а-я]*',
  '(?:^|[^а-я])не (?:затоп|затаплива|залива|залил|залит|топит|топят|топлю|прорвал|хлещет)[а-я]*'].join('|'), 'g');
/** True when the words describe a burst pipe or water spreading fast. */
export const floodDanger = (text: string | null | undefined) => { const t = unplanned(risky(norm(text ?? ''))).replace(FLOOD_SKIP, ' ').replace(SUCH_FLOOD_RU, '$1все залило').replace(FLOOD_NOT, ' '); return t.length > 2 && FLOOD.some((r) => r.test(t)); };
/** Which first-minutes warning the words need: gas first, then fire or shock, then water. */
export const dangerOf = (text: string | null | undefined): 'gas' | 'elec' | 'flood' | null => (gasDanger(text) ? 'gas' : elecDanger(text) ? 'elec' : floodDanger(text) ? 'flood' : null);
/** The most serious danger in any of the texts: the words as typed and as read with a typo fixed ("gas leek" is a gas leak). */
export const worstDanger = (...texts: (string | null | undefined)[]): 'gas' | 'elec' | 'flood' | null => {
  const found = texts.map((t) => dangerOf(t));
  return found.includes('gas') ? 'gas' : found.includes('elec') ? 'elec' : found.includes('flood') ? 'flood' : null;
};
