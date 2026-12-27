// Work in a pro's own words. The site lets a pro join with a trade that is not in the list ("Roofing") and add jobs of their
// own ("Chimney cleaning"), so a client who types it must find that pro. Pure text work, shared by the search and the friends
// page. The names themselves are the pro's English words; who has any: ownWords in lib/names-index.ts.
import { fold } from './areas';

/** Words that fit any work, or only ask for help: they find nobody by themselves ("repair"), and nobody is left out for them. */
const ANY = new RegExp(`^(${[
  'repair\\w*|fix\\w*|install\\w*|replac\\w*|servic\\w*|clean\\w*|maint\\w*|works?|working|jobs?|needs?|needed|want|look\\w*|find|help|new|old|broken|house|home|near|nearby|cheap|best|good|some\\w*|person|people|company|guys?|special\\w*|contractors?|techn\\w*|pros?|please|with|from|that|this|have|and|for|the|our|your|make|build|change|check|inspect\\w*|emergency|urgent|today|tomorrow|small|big',
  'ремонт\\p{L}*|(по|от)?чин\\p{L}*|починить|отремонт\\p{L}*|(у|по)?став\\p{L}*|устан\\p{L}*|замен\\p{L}*|помен\\p{L}*|(по|про)?чист\\p{L}*|обслуж\\p{L}*|(с)?делать|работ\\p{L}*|нуж(ен|на|но|ны)|надо|ищу|наити|мастер\\p{L}*|специалист\\p{L}*|хочу|дом\\p{L}{0,2}|рядом|срочно|сегодня|нов\\p{L}{1,3}|стар\\p{L}{1,3}|для|или|как|кто',
  'repar\\w*|arregl\\w*|instal\\w*|cambi\\w*|reempl\\w*|limpi\\w*|manten\\w*|trabaj\\w*|necesit\\w*|busc\\w*|quier\\w*|casa|alguien|tecnic\\w*|para|una?|del?|los|las|con|por|que|mi',
].join('|')})$`, 'u');
/** The same trade in other words, also in Spanish and Russian (a pro's own words are English): one word for all of them. */
const SAID: [RegExp, string][] = [
  [/^(roof\w*|кровел\p{L}*|кровл\p{L}*|крыш\p{L}*|techad\w*|techos?|tejados?)$/u, 'roof'], [/^(paint\w*|покрас\p{L}*|маляр\p{L}*|красить|pint(or|ores|ura|ar))$/u, 'paint'], [/^(til(e|es|er|ing)|плитк\p{L}*|плиточ\p{L}*|azulej\w*)$/u, 'tile'],
  [/^(hvac|heating|cooling|furnace\w*|condition\w*|кондиц\p{L}*|климат\p{L}*|climatiz\w*|calefac\w*)$/u, 'hvac'], [/^(chimneys?|fireplaces?|дымоход\p{L}*|трубочист\p{L}*|chimeneas?|deshollin\w*)$/u, 'chimney'],
  [/^(landscap\w*|garden\w*|lawns?|yard|садов\p{L}*|газон\p{L}*|ландшафт\p{L}*|jardin\w*|cesped)$/u, 'garden'], [/^(floors?|flooring|паркет\p{L}*|ламинат\p{L}*|pisos?)$/u, 'floor'], [/^(windows?|окн\p{L}*|окон\p{L}*|ventanas?)$/u, 'window'],
  [/^(locksmith\p{L}*|cerrajer\p{L}*|замочник\p{L}*)$/u, 'locksmith'], [/^(carpent\p{L}*|carpinter\p{L}*|плотни\p{L}*|столяр\p{L}*)$/u, 'carpenter'], [/^(drywall\w*|sheetrock|гипсокартон\p{L}*|tablaroca)$/u, 'drywall'],
  [/^(plaster\w*|stucco|штукатур\p{L}*|estuco)$/u, 'plaster'], [/^(weld\w*|сварщик\p{L}*|сварк\p{L}*|сварочн\p{L}*|soldador\w*|soldadura)$/u, 'weld'], [/^(concrete|cement\w*|бетон\p{L}*|concreto|hormigon)$/u, 'concrete'],
  [/^(insulat\w*|утепл\p{L}*|aislamiento|aislante)$/u, 'insulation'], [/^(pools?|бассеин\p{L}*|piscinas?|albercas?)$/u, 'pool'], [/^(solar\w*|солнечн\p{L}*)$/u, 'solar'], [/^(fenc\w*|забор\p{L}*)$/u, 'fence'],
];
/** «Techo» is the roof and the ceiling: beside a lamp, a fan, paint or a hole it is the ceiling, no work for a roofer. */
const CEILING = /(^|[^a-z])(lampar|luz|luces|foco|ventilad|abanico|pint|hoyo|hueco|agujer|griet|manch|moho|drywall|tablaroca|yeso|textur|plafon)/;
const words = (s: string) => (CEILING.test(fold(s)) ? fold(s).replace(/(^|[^a-z])techos?(?![a-z])/g, '$1ceiling') : fold(s)).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).map((w) => SAID.find(([re]) => re.test(w))?.[1] ?? w);
/** One word in two forms: "shingle" and "shingles", "weld" and "welding". The same first letters (four at least), and a short rest. */
const same = (a: string, b: string) => {
  if (a === b) return true;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return i >= 4 && a.length - i <= 4 && b.length - i <= 4;
};
const among = (w: string, list: string[]) => list.some((x) => same(w, x));

/** What a pro says in their own words: the trade (when it is not in the list) and the jobs. */
export type OwnWords = { trade: string | null; jobs: string[] };
/** Whether the words a client typed ask for it: the own job they name, null when they name only the trade; undefined: neither.
 *  "shingle repair", "Chimney", "roofer", «кровельщик». */
export function ownFit(typed: string, own: OwnWords): string | null | undefined {
  const all = words(typed), tell = all.filter((w) => !ANY.test(w)), trade = words(own.trade ?? '');
  // Only words that fit any work ("house cleaning"): the whole name must have been typed.
  if (!tell.length) { const whole = (n: string) => { const w = words(n); return w.length > 0 && w.every((x) => among(x, all)); }; return own.jobs.find(whole) ?? (own.trade && whole(own.trade) ? null : undefined); }
  const jobs = own.jobs.map((name) => ({ name, w: words(name) })).filter(({ w }) => tell.some((x) => among(x, w)) && tell.every((x) => among(x, w) || among(x, trade)))
    .sort((a, b) => all.filter((x) => among(x, b.w)).length - all.filter((x) => among(x, a.w)).length);
  return jobs[0]?.name ?? (tell.some((x) => among(x, trade.filter((t) => !ANY.test(t)))) ? null : undefined);
}
/** Where the work is: "repair plaster wall" asks for the plaster. */
const PLACE = /^(walls?|ceilings?|rooms?|kitchens?|bath\w*|garages?|basements?|стен\p{L}*|потол\p{L}*|комнат\p{L}*|кухн\p{L}*|ванн\p{L}*|гараж\p{L}*|pared(es)?|cuartos?|cocinas?|banos?|garajes?)$/u;
/** The words name this trade and nothing else ("plaster repair" for a plasterer): none of them can have meant another thing ("floor lamp" does, for a
 *  flooring pro). */
export function justTrade(typed: string, trade: string | null): boolean {
  const own = words(trade ?? '').filter((w) => !ANY.test(w)), tell = words(typed).filter((w) => !ANY.test(w) && !PLACE.test(w));
  return tell.length > 0 && tell.every((w) => among(w, own));
}
/** Whether a job of the site's list is one the pro does by their own words: an own job of the same name ("Gutter cleaning"), or
 *  the trade it belongs to ("Roof repair" for a roofer). The answer as above. */
export function ownDoes(job: string, own: OwnWords): string | null | undefined {
  const w = words(job), trade = words(own.trade ?? '');
  return own.jobs.find((n) => { const x = words(n); return w.every((a) => among(a, x)); }) ?? (trade.length > 0 && trade.every((x) => among(x, w)) ? null : undefined);
}
