// The note a client sees when they ask the pro they already found for one more job this pro may not take: found for a
// toilet (under $1,000, no permit), then "and change the water heater too". It never blocks anything: the words are only
// a guess ("Looks like …"), and the hard stop is the booking rule (migration 0078).
import { canTakeJob, SERVICES, type Service, type Trade } from './catalog';
import { asksFix, asksNew, rankExact } from './search';

/** `prices`: the pro's own prices by job id (the smallest job counted), as the license rule reads them. `talk`: the words
 *  are a chat, where most sentences ask for no work ("the roof is fine"), so there the note waits for words that ask. */
export type Asked = { trade: Trade; license?: string | null; minJob?: number | null; prices?: Record<string, number>; talk?: boolean };

/** The license rule of the search list for this pro and job: own price or else the usual one, never under the smallest job. */
export const proMayTake = (p: Asked, s: Service) => canTakeJob(p, s, p.prices?.[s.id] ?? null) && ((p.minJob ?? 0) < 1000 || (p.trade !== 'handyman' && Boolean(p.license)));

// One wish at a time: "fix the toilet and change the water heater" is read in two parts.
const ENDS = /[.!?;\n]+/u, PARTS = /[,¿¡]|\s+(?:and|plus|then|и|а|y|e)\s+/iu;
// Words that ask for work, besides asksNew ("change", "new", "поставить").
const WORK = /\b(need|want|put|build|add|remodel|renovat|convert|remov|demolish|knock|tak(e|ing) (down|out)|run (a|the)|upgrad|rewir|repip|repair|fix|leak|broke|crack|pour|(you|to|please) do\b)|нуж(н|ен)|хочу|хотим|постро|строит|добав|ремонт|переде|снес|снос|убрать|перен[её]с|пров(ести|едите)|пролож|подвест|почин|делать|делаете|сдела(й|ете)|теч[её]т|протек|сломал|треснул|\b(necesit|quier|construi|agreg|remodel|renov|conver|quitar|tumbar|tirar|repar|arregl|gote|fuga|hacer?\b|hacen\b)/iu;
// Words that name no thing to work on, though the search knows them: "a new address", "our house", "how much do you charge
// to install a faucet" (no car charger), «пришлите счёт» (no water meter).
const PLAIN = /^(new|house|home|charge[ds]?|meters?|replac\p{L}*|install\p{L}*|chang\p{L}*|нов(ый|ая|ое|ые|ого|ому|ую|ой|ых|ом|ым)|дом[аеу]?|сч[её]т[ау]?|сч[её]тчик(а|е|у|ом)?|замен\p{L}*|помен\p{L}*|установ\p{L}*|постав\p{L}*|nuev[oa]s?|casas?|medidor|cambi\p{L}*|instal\p{L}*|poner)$/iu;
const NEW = /^(new|нов(ый|ая|ое|ые|ого|ому|ую|ой|ых|ом|ым)|nuev[oa]s?)$/iu;
const HAVE = /\b(have|has|got|bought|is|are|was)\b|(^|\s)у (меня|нас)\s|купил|нов(ый|ая|ое|ые)\s*$|\b(tengo|tenemos|hay|es|son|compr[eéa]\p{L}*)(?!\p{L})/iu;
// Done long ago ("we remodeled the kitchen last year"), or only a tap was shut off.
const PAST = /\blast (year|month|week|summer|winter|spring|fall)\b|\bago\b|прошл(ом|ый|ой|ым)\s|(год|года|лет|месяца?|месяцев|недел[юи]) назад|\bpasad[oa]\b|\bhace (un|una|dos|tres|unos|varios|\d+)\b|(shut|turned|switched)\s+(it\s+)?off|\bclosed\b|выключил|перекры|закры|отключил|\b(cerr[eé]|apagu[eé]|cort[eé])(?!\p{L})/iu;
// "The water heater is 12 years old, can you replace it?"
const IT = /\b(it|one|them)\b|(^|\s)(его|е[её]|их)(?!\p{L})|[aei]rl[oa]s?\b/iu;
// Only a small part of the thing: a cover, a handle, a label ("knob and tube" is old wiring, no knob).
const PIECE = /\b(covers?|lids?|handles?|latch(es)?|labels?|stickers?|gaskets?|brackets?|straps?|knobs?(?![\s-]+(and|n|&)[\s-]+tube)|hinges?|screws?|bulbs?)\b|(^|[^\p{L}])(крышк|ручк|наклейк|подпис|этикет|кронштейн|креплени|хомут|петл|лампочк|заглушк)\p{L}*|\b(tapas?|manijas?|etiquetas?|juntas?|empaques?|soportes?|bisagras?|tornillos?|perillas?|bombill[oa]s?)\b/iu;
// One pipe, or a few: "one of the pipes in the house", «замена трубы в доме» (the word is the same as in «поменять трубы», so what stands before it tells).
const SOME_PIPES = /\b(one|two|three|some|few|couple|pieces?|parts?|sections?|una (de|tuber\p{L}*)|algun[oa]s?|unas|dos|tres|parte|pedazos?|tramos?)\b|(^|[^\p{L}])((одн|част|кус|участ)\p{L}*|две|два|три|пар[аеуы]|несколько)(?!\p{L})|(^|[^\p{L}])(замен[ауыое]й?|ремонт(а|у|ом|е)?|(починк|установк|прокладк|утечк|теч|протечк|разрыв|прорыв)\p{L}*)\s+(\p{L}+\s+)?трубы(?!\p{L})/iu;
/** Only the door or the lock of a panel. */
const PANEL_DOOR = /\b(doors?|locks?|puertas?|puertit[ao]s?|cerraduras?|chapas?)\b|(^|[^\p{L}])(двер|замок|замк|замоч)/iu;
/** Words that may stand beside a bare "panel" and still leave it the electrical one: "replace the old panel in the garage", "нужна новая панель". Any other word names the panel or what it belongs to
 *  (a fence, a cabinet, a lattice, a pegboard, a kitchen splash back), and nobody needs a license for that one. */
const BARE_PANEL = /^(panels?|panell?|the|and|for|from|with|this|that|its|our|your|new|old|older|bad|main|sub|service|existing|current|whole|entire|house|home|garage|basement|outside|outdoors?|exterior|inside|interior|hallway|laundry|utility|building|apartment|condo|please|help|can|could|would|should|you|need\p{L}*|want\p{L}*|have|has|had|got|get|are|was|were|been|very|too|small|full|outdated|obsolete|rust\p{L}*|years?|replac\p{L}*|chang\p{L}*|install\p{L}*|upgrad\p{L}*|swap\p{L}*|put|move|moving|relocat\p{L}*|someone|somebody|who|how|much|cost|price|quote|permit|city|insurance|inspect\p{L}*|also|just|asap|now|tablero|los|las|una?|del?|mis?|nuestro|nuev[oa]s?|viej[oa]s?|casa|garaje|afuera|exterior|departamento|principal|necesit\p{L}*|quier\p{L}*|cambi\p{L}*|instal\p{L}*|reemplaz\p{L}*|actualiz\p{L}*|poner|por|favor|para|con|панел\p{L}*|нов\p{L}*|стар\p{L}*|главн\p{L}*|основн\p{L}*|дом\p{L}{0,2}|гараж\p{L}*|подвал\p{L}*|квартир\p{L}*|улиц\p{L}*|снаружи|нуж[ен]\p{L}*|надо|хочу|хотим|мне|нам|наш\p{L}*|мо[йяюе]\p{L}*|замен\p{L}*|поменя\p{L}*|постав\p{L}*|установ\p{L}*|пожалуйста|можете|сделать|это)$/iu;
/** "Upgrade my panel for a new oven", "panel upgrade for a hot tub": the oven is why the electrical panel grows. */
const BIGGER_PANEL = /\bupgrad\p{L}*\s+((my|our|the|a|an|main|old|existing|service|home|house)\s+)*panels?\s.*\b(for|because|to|so)\b|(^|\b(main|service|my|our|the|a|need|want|new|do)\s+)panel upgrades?\b|\b(bigger|larger)\s+(main\s+)?panel\b|\b(ampli|actualiz|aument)\p{L}*\s+((el|mi|un|nuestro)\s+)?(panel|tablero)\b|\b(panel|tablero)\s+m[aá]s\s+(grande|potente)\b/iu;
/** "I need a larger panel for my fence", "un panel más grande para la cerca": that one has no wires. ("A bigger panel for the hot tub", "… for the window AC" has.) */
const OTHER_PANEL = /\b(for|on|of|in|to)\s+((my|our|the|a|an|this|that|new|old)\s+)*(shower(?!\s+(heater|pump))|fence|gate|bath ?tub|tub)|\bfor\s+((my|our|the|a|an|this|that|new|old)\s+)*(walls?|ceilings?|doors?|decks?|roofs?|windows?(?!\s+(ac|a\/c|air|unit))|closets?|cabinets?|beds?|headboards?|stairs?|counters?|trampolines?)\b|\b(para|de)\s+((el|la|las|los|mi|una?|nuestr[oa]|nuev[oa])\s+)*(cerca|valla|barda|reja|port[oó]n|regadera|ducha|tina|ba[nñ]era)(?!\p{L})|\bpara\s+((el|la|las|los|mi|una?|nuestr[oa]|nuev[oa])\s+)*(puertas?|pared(es)?|techos?|ventanas?|cama|cabecera|escaleras?|cl[oó]set|gabinetes?)(?!\p{L})/iu;
const ELECTRIC = /el[eé]ctr|\bamp(ere|erio|eraje)s?\b|\b(main|service|load|sub)[\s-]*(service\s+)?panels?\b|\bzinsco|\bfederal pacific|\bfpe\b|\bstab[\s-]?lok|\bpushmatic|\bsquare d\b|\btrip(s|ped|ping)?\b|breakers?\b|\bfuses?\b|\bamps?\b|\d ?a(mp)?\b|circuit|electric|fusible|pastilla|эл[еи]ктр|щит|автомат|ампер|\d ?а(?!\p{L})/iu;
// Jobs whose name says more than their thing: the note waits for words that mean it. One pipe is no repipe of the whole house.
const HEATER = /heat|boiler|hot water|gallon|\bgal\b|calent|caliente|termotanque|нагр|бойлер|х[ие]т[еэ]р|горяч|колонк|галлон/iu, TANK = /\btanks?\b|\btanques?\b|\btanquecito|dep[oó]sito|cisterna|(^|[^\p{L}])бач?о?к/iu;
const ALL = /\b(all|whole|entire|every|tod[ao]s?|enter[ao]|complet[ao])\b|(^|[^\p{L}])(весь|всю|вс[её]|всего|целиком|полностью)(?!\p{L})/iu;
/** `all`: every word written, not only this part of it. */
const MEANS: Record<string, (s: string, all: string) => boolean> = {
  // "The toilet tank is cracked, I need a new tank", "My toilet is old. Please replace the tank": a tank alone is no water heater
  'tank-water-heater-replacement': (s, all) => HEATER.test(s) || !TANK.test(s) || (HEATER.test(all) && !/toilet|flush|flapper|septic|inodoro|retrete|excusado|s[eé]ptic|унитаз|туалет|септик/iu.test(s)),
  'whole-house-repipe-pex-copper': (s) => /repip|\b(whole|entire|all|every|throughout)\b|(^|[^\p{L}])(вс[еёюя]|весь|всех|всего|целиком|полностью)(?!\p{L})|разводк|\b(tod[ao]s?|enter[ao]|complet[ao])\b/iu.test(s)
    || (/\bpipes\b.*\b(house|home)\b|труб(ы|ах)?(?!\p{L}).*\sдом|tuber[ií]as.*\bcasa\b/iu.test(s) && !SOME_PIPES.test(s)),
  'new-fence-installation': (s) => /\bnew\b|\binstall|\bbuild|нов(ый|ого|ую|ая|ой)(?!\p{L})|постав|постро|установ|nuev|instal|construir/iu.test(s) || !/\b(panel(es|s)?|pickets?|boards?|posts?|sections?|slats?|tablas?|postes?|seccion(es)?)\b|(^|[^\p{L}])(панел|секци|доск|досок|столб|штакет)/iu.test(s),
  // the side panel of a tub, a shower panel: a piece, not a new tub
  'bathtub-or-shower-installation': (s) => !/\bpanel(es|s)?\b|(^|[^\p{L}])панел/iu.test(s),
  // one board of the siding, not all of them; tiles or a shelf taken off a wall, or something in it, not the wall itself (or a part of it)
  'siding-repair': (s) => ALL.test(s) || !/\b(pieces?|boards?|cracks?|holes?|pedazos?|tablas?|grietas?)\b|(^|[^\p{L}])(кус|доск|досок|трещин)/iu.test(s),
  'interior-wall-removal': (s) => !/\b(from|off|on|in|behind)\s+((the|a|an|my|our|this|that|one)\s+)?(\p{L}+\s+)?walls?\b|(^|\s)(?!(parte|mitad|pedazo|secci[oó]n|eliminaci[oó]n|demolici[oó]n|remoci[oó]n|derribo|retiro)\s)\p{L}+\s+(de|en)\s+(la|una|mi)\s+pared(?!\p{L})|(^|\s)(со?|на|в)\s+(\p{L}+\s+)?стен/iu.test(s),
  'panel-upgrade-100a-to-200a': (s) => !PANEL_DOOR.test(s) && (ELECTRIC.test(s) || (BIGGER_PANEL.test(s) && !OTHER_PANEL.test(s)) || s.split(/[^\p{L}]+/u).every((w) => w.length < 3 || BARE_PANEL.test(w))),
};
// Beside the thing of a big job stands the name of a small part of it, or of something else there: "new pipe under the bathroom sink" is no new vanity, "replace the pool pump" no hot water pump,
// «поменять пульт от гаражных ворот» no fence. Such a job is small, and "nobody here may take it" would turn its client away. ("A new vanity with a faucet" is a vanity: WITH.)
const WITH = /\b(with|including|incl|con|incluye(ndo)?|incluid[oa]s?)\b|(^|\s)(с|со)\s/iu;
const WATER_BITS = 'drains?|stoppers?|plugs?|p-?traps?|traps?|pipes?|faucets?|taps?|hoses?|lines?|valves?|aerators?|gaskets?|washers?|sprayers?|spouts?|overflows?|pop-?ups?|caulk\\p{L}*|silicone|sealants?|desag[uü]es?|tap[oó]n(es)?|sif[oó]n(es)?|cespol|tubos?|tuber[ií]as?|llaves?|grifos?|mangueras?|v[aá]lvulas?|sellador|mezcladoras?';
const WATER_BITS_RU = 'пробк|слив|сифон|труб|кран|смесител|шланг|гофр|клапан|излив|герметик|подводк|прокладк';
const words = (latin: string, ru = '') => new RegExp(`(^|[^\\p{L}])(${latin})(?!\\p{L})${ru ? `|(^|[^\\p{L}])(${ru})` : ''}`, 'iu');
const HEATER_BITS = words('pans?|flex|lines?|hoses?|blankets?|jackets?|vent pipes?|flues?|valves?|anodes?|rods?|elements?|thermostats?|thermocouples?|pilot( light)?|igniters?|burners?|dip tubes?|connectors?|nipples?|sensors?|control board|filters?|insulation|timers?|bandejas?|mangueras?|l[ií]neas?|v[aá]lvulas?|[aá]nodos?|resistencias?|termostatos?|pilotos?|quemador(es)?|sensor(es)?|cobijas?', 'тэн|анод|термостат|клапан|шланг|подводк|поддон|датчик|фитил|горелк|запальник|труб');
const SMALL: Record<string, RegExp> = {
  'bathroom-vanity-and-sink-installation': words(`${WATER_BITS}|mirrors?|lights?|drawers?|doors?|knobs?|espejos?|cajon(es)?|puertas?|luz|luces`, `${WATER_BITS_RU}|зеркал|ящик|двер|свет`),
  'bathtub-or-shower-installation': words(`${WATER_BITS}|heads?|showerheads?|arms?|rods?|curtains?|bars?|doors?|handheld|hand held|cartridges?|grout\\p{L}*|mats?|shel(f|ves)|seats?|bench(es)?|cortinas?|puertas?|barras?|cartuchos?|lechada`, `${WATER_BITS_RU}|лейк|штанг|штор|полк|двер|поруч|картридж|затирк|коврик`),
  'tank-water-heater-replacement': HEATER_BITS, 'tankless-water-heater-installation': HEATER_BITS,
  'new-fence-installation': words('gates?|garages?|puertas?|port[oó]n(es)?|garajes?', 'калитк|ворот|гараж'),
  'window-replacement': words('panes?|glass|cranks?|films?|screens?|locks?|blinds?|shades?|shutters?|curtains?|sills?|trims?|casings?|seals?|latch(es)?|operators?|tint(ing)?|air conditioners?|ac|guards?|vidrios?|cristal(es)?|mosquiteros?|persianas?|cortinas?|manivelas?|pel[ií]culas?|sellos?', 'стекл(?!опак)|сетк|пл[её]нк|штор|жалюз|подоконник|уплотнител|реш[её]тк'),
  'kitchen-remodel': words('back ?splash(es)?|splash ?backs?|salpicaderos?', 'фартук'),
  'cleanout-installation': words('caps?|plugs?|covers?|lids?|tap(a|as|[oó]n)', 'крышк|заглушк|пробк'), 'sewer-line-repair-replacement': words('caps?|plugs?|covers?|lids?|tap(a|as|[oó]n)', 'крышк|заглушк|пробк'),
  'concrete-patio-or-driveway': words('cracks?|seal(ing|er|ed)?|grates?|drains?|wash\\p{L}*|clean\\p{L}*|paint\\p{L}*|patch\\p{L}*|stains?|grietas?|sellar|lavar|limpiar|pintar|manchas?', 'трещин|помы|мойк|покрас|реш[её]тк|пятн|герметиз'),
  'level-2-ev-charger-installation': /\bcharger('s)?\s+(cables?|cords?|holders?|hooks?|plugs?|connectors?)\b|\b(cable|cord|holder)\s+(of|for|from)\s+((the|my|our)\s+)?((ev|car|tesla)\s+)?charger/iu,
  'hot-tub-or-spa-wiring': words('filters?|covers?|pumps?|heaters?|jets?|lids?|steps?|chemicals?|clean\\p{L}*|drain\\p{L}*|filtros?|tapas?|cubiertas?|bombas?|limpi\\p{L}*', 'фильтр|крышк|насос|форсунк|чист'),
  'deck-building': words('steps?|stairs?|boards?|rail\\p{L}*|posts?|gates?|lights?|furniture|umbrellas?|stain\\p{L}*|paint\\p{L}*|seal\\p{L}*|clean\\p{L}*|wash\\p{L}*|escal(on|ón|ones|eras?)|tablas?|barandal(es)?|pint\\p{L}*|sellar|limpi\\p{L}*', 'ступен|доск|досок|перил|покрас|лестниц|шлиф'),
  'gas-line-installation-extension': words('remotes?|hoses?|connectors?|knobs?|flex|mangueras?|perillas?', 'шланг|пульт|ручк'),
  'water-filtration-or-softener-installation': words('cartridges?|refills?|salt|fridges?|refrigerators?|cartuchos?|sal|refrigerador(es)?', 'картридж|соль|соли|холодильник'),
  'siding-repair': words('paint\\p{L}*|wash\\p{L}*|clean\\p{L}*|pint\\p{L}*|lav\\p{L}*|limpi\\p{L}*', 'покрас|помы|мойк'),
  // (a few boards, not two rooms of them)
  'flooring-installation-per-room': /\b(one|two|three|few|some|couple|loose|una|dos|tres|unas|algunas)\s+((?!((bed|bath|living)?rooms?|halls?|hallways?|kitchens?|cuartos?|rec[aá]maras?|habitaci\p{L}*|ba[nñ]os?|salas?|cocinas?)\s)\p{L}+\s+){0,3}(boards?|planks?|tiles?|tablas?|duelas?|lozas?)(?!\p{L})|(^|[^\p{L}])(одн|две|три|несколько|пар[ау])\p{L}*\s+((?!комнат|спальн|ванн|кух|зал|гостин|квартир|этаж)\p{L}+\s+){0,3}(доск|досок|планк|плит)|\b(transition|threshold) strips?\b/iu,
  'recessed-lighting': words('trims?|bulbs?|aros?|focos? de (la|las|una|mi|mis) (luz|luces|l[aá]mparas?)', 'лампочк|рамк'),
  'home-battery-backup-preparation': words('doorbells?|sump|smoke|detectors?|alarms?|cameras?|computers?|timbre|alarmas?|c[aá]maras?', 'звонк|датчик|насос|камер|сигнализац'),
};
// …and jobs whose thing has the same name in small jobs: the words must say more of it.
const MUST: Record<string, RegExp> = {
  'water-filtration-or-softener-installation': /whole|entire|soften|system|filtration|central|\b(for|of) (the|my|our) (house|home)\b|\b(house|home) water filter|\bmain (water )?(line|pipe)|sistema|suaviz|ablanda|(toda|para|de) la casa|entrada|умягч|смягч|софт|систем|магистрал|(^|\s)ввод|(вс[её]го|весь|всём|целый|в|на|для) дома?(?!\p{L})/iu, // (a new filter alone is a cartridge, or a small one under the sink)
  'expansion-tank-installation': /tank|vessel|tanque|vaso|dep[oó]sito|танк|(^|[^\p{L}])ба(к|ч[оеё]?к)/iu, // (an expansion valve is another thing)
  'bathroom-remodel': /model|модел|makeover|renov|redo|updat|upgrad|\bgut|full|complet|whole|entire|\bnew (\p{L}+ )?bath|\b(add|build|make|install|put( in)?) (an?|one|another|a second|the second|second) (\p{L}+ )?bath(room)?s?(?=\s*$|\s+(in|on|to|at|for|off|by|under|next|near|upstairs|downstairs)\b)|\binto\b|conver|reform|rehac|actualiz|agreg|construi|baño nuevo|nuevo baño|tod[oa] el baño|\b(instalar|poner|hacer) (un|otro) ((segundo|medio) )?baño(?=\s*$|\s+(en|para|abajo|arriba|junto)\b)|ремонт|ключ|переде|обнов|полност|целиком|сделать|добав|постро|обустро|нов(ая|ую|ой)(?!\p{L})/iu, // ("install bars in the bathroom" is none)
  'hot-water-recirculation-pump': /recirc|circulat|\bhot\b|instant|calient|р[её]?циркул|циркул|горяч/iu,
  'seismic-gas-shut-off-valve': /seismic|quake|automatic|tiembl|shak(e|es|ing)|s[ií]smic|sismo|terremoto|temblor|autom[aá]tic|сейсм|землетряс|автомат/iu,
  'garage-conversion': /conver|transform|\bturn|\binto\b|\badu\b|apartment|studio|room|living|office|\bgym\b|finish|insulat|dormitorio|cuarto|habitaci|oficina|estudio|vivienda|recámara|переде|перестро|комнат|жил|студи|офис|кабинет|квартир|превра/iu,
};
/** A shower head in Mexican Spanish, unless the words speak of the whole shower. */
const REGADERA = /\bregadera\b/iu, WHOLE_SHOWER = /tina|bañera|ducha|plato|base|pared|cabina|completa|azulejo|baño nuevo/iu;
/** Words about a repair or a trouble name no job that makes the thing new: "fix a stuck window", "the hot tub does not heat", "la ventana no cierra" (but "update the kitchen" and «ремонт кухни» do). */
const REPAIR_JOB = /repair|leak|remediation|service-line|expansion-tank/, RENEW = /\bupdat|actualiz|\btod[ao] (el baño|la cocina)|\b(romper|demoler|tumbar|demolish|((break|tear|rip|bust|jackhammer)(ing)?|torn|broken) (\p{L}+\s+){0,3}(up|out|down))(?!\p{L})|снест|разбить|демонтаж|обнов|ремонт\p{L}*\s+(\p{L}+\s+)?(кухн|ванн|сануз)/iu;
const TROUBLE = /\b(do(es)?|did|will)(n['’]?t| not)\b|\bwon['’]?t\b|\b(cracked|chipped|jammed|noisy|error|flicker(s|ed|ing)?\b|buzz(es|ing)?\b|(goes|went|is) out|(lights?|lamps?|bulbs?|fans?|power|pilot|it) out$|(parpadea|zumba)\p{L}*|no (funcion|enciend|calient|prend|abr|cierr|arranc)\p{L}*)|(^|[^\p{L}])(не (работа|гре|включа|запуска|открыва|закрыва|завод)|ошибк|треснул|мига|мерца|гуд)/iu;
const mends = (id: string, s: string) => !REPAIR_JOB.test(id) && !RENEW.test(s) && (asksFix(s) || (!asksNew(s) && TROUBLE.test(s)));
const small = (id: string, s: string) => { const x = s.replace(/\b(single|double|dual|triple)[\s-]pane[ds]?\b|\b(doble|triple) (vidrio|cristal)(es)?/giu, ' ').replace(/^.*\b(need|want|get|install)\s+(a\s+)?new windows?\b/iu, 'new window'); return (Boolean(SMALL[id]?.test(x)) && !WITH.test(x)) || (id in MUST && !MUST[id].test(s)) || (id === 'bathtub-or-shower-installation' && REGADERA.test(s) && !WHOLE_SHOWER.test(s)); };
/** The reason of a wish names a small part of the thing ("Replace my window because the glass is cracked"): the wish is read by itself first. */
const WHY_WORD = '(because|[\'’]cause|cuz|porque|ya que|потому (что|как)|так как|поскольку', WHY = new RegExp(`\\s+${WHY_WORD}|since|due to|pues|debido a|т\\.\\s?к\\.|из-за)(?!\\p{L}).*$`, 'iu'), WHY_FIRST = new RegExp(`^\\s*${WHY_WORD})(?!\\p{L})`, 'iu');
const without = (s: string, no: RegExp) => s.split(/\s+/).filter((w) => !no.test(w.replace(/[^\p{L}]/gu, ''))).join(' ');
/** The words ask for a new thing or a change; "we have a new heater" only says so. */
const asks = (s: string) => asksNew(s) && (!HAVE.test(s) || asksNew(without(s, NEW)) || /(^|\s)нуж(ен|на|но|ны)\s/iu.test(s));

/** The words name a job of their own, whoever may take it: "replace the faucet". */
const namesJob = (s: string) => (rankExact(SERVICES, without(s, PLAIN))[0]?.score ?? 0) >= 6;

/** The job these words clearly ask for when this pro may not take it, else null. */
export function askedBeyond(said: string, pro: Asked): Service | null {
  if (pro.license && pro.trade !== 'handyman') return null;
  let last = ''; // the part just before
  for (const sentence of said.slice(0, 2000).split(ENDS)) {
    let wish = false; // whether it asked for something new: "replace the toilet and the water heater"
    const parts = sentence.split(PARTS).filter((x) => x.trim().length > 2);
    for (const [k, part] of parts.entries()) {
      const n = part.trim().split(/\s+/).length, wants = asks(part), plain = part.replace(WHY, ''), also: boolean = !wants && wish && plain.trim().split(/\s+/).length < 5;
      if (!wants && parts.length > 1 && WHY_FIRST.test(part)) {
        const s = wish && !namesJob(last) ? read(`${last} ${part}`, pro, false, said) : null; // "Replace it, because the water heater leaks"
        if (s) return s; last = part; continue;
      } // "…, because the water heater is old" asks for nothing
      const whole = also ? `${plain} replace${part.slice(plain.length)}` : wants && last && (plain.trim().split(/\s+/).length < 3 || IT.test(plain)) ? `${last} ${part}` : part, alone = whole.replace(WHY, ''), ask = Boolean(pro.talk) || (n < 2 && parts.length > 1);
      // (the reason is read only where the wish names no job itself: "we want a new one because the water heater is 20 years old")
      const s = (alone !== whole && read(alone, pro, ask, said)) || (alone !== whole && namesJob(alone) ? null : read(whole, pro, ask, said));
      if (s) return s;
      last = part; wish = wants || also;
    }
  }
  return null;
}

/** `ask`: the words must ask for work: in a chat, and for one word of a list ("caulking: kitchen, bath, windows"). */
function read(part: string, pro: Asked, ask: boolean, all: string): Service | null {
  if (part.trim().length < 4) return null;
  // Only jobs whose own thing is named: "install new windows" is not "New fence installation".
  const own = new Set(rankExact(SERVICES, without(part, PLAIN)).map((h) => h.s.id));
  const hits = own.size ? rankExact(SERVICES, part).filter((h) => own.has(h.s.id)).slice(0, 6) : []; const top = hits[0];
  if (!top || top.score < 6 || proMayTake(pro, top.s) || PAST.test(part)) return null;
  const wants = asks(part), whole = part.trim().toLowerCase(), named = [top.s.name, top.s.ru, top.s.es].some((x) => x.toLowerCase() === whole);
  if (!named && ((ask && !wants && !WORK.test(part)) || PIECE.test(part) || small(top.s.id, part) || MEANS[top.s.id]?.(part, all) === false || mends(top.s.id, part))) return null;
  // Another job just as likely, which this pro may take ("water heater": repair or replace?): no note unless the words
  // ask for a new one.
  if (hits.some((h) => h !== top && h.score >= (wants ? 1 : 0.7) * top.score && proMayTake(pro, h.s))) return null;
  return top.s;
}
