// The note a client sees when they ask the pro they already found for one more job this pro may not take: found for a
// toilet (under $1,000, no permit), then "and change the water heater too". It never blocks anything: the words are only
// a guess ("Looks like …"), and the hard stop is the booking rule (migration 0078).
import { canTakeJob, SERVICES, type Service, type Trade } from './catalog';
import { asksNew, rankExact } from './search';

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
const without = (s: string, no: RegExp) => s.split(/\s+/).filter((w) => !no.test(w.replace(/[^\p{L}]/gu, ''))).join(' ');
/** The words ask for a new thing or a change; "we have a new heater" only says so. */
const asks = (s: string) => asksNew(s) && !(HAVE.test(s) && !asksNew(without(s, NEW)));

/** The job these words clearly ask for when this pro may not take it, else null. */
export function askedBeyond(words: string, pro: Asked): Service | null {
  if (pro.license && pro.trade !== 'handyman') return null;
  let last = ''; // the part just before
  for (const sentence of words.slice(0, 2000).split(ENDS)) {
    let wish = false; // whether it asked for something new: "replace the toilet and the water heater"
    const parts = sentence.split(PARTS).filter((x) => x.trim().length > 2);
    for (const part of parts) {
      const n = part.trim().split(/\s+/).length, wants = asks(part), also: boolean = !wants && wish && n < 5;
      const s = read(also ? `${part} replace` : wants && last && (n < 3 || IT.test(part)) ? `${last} ${part}` : part, pro, Boolean(pro.talk) || (n < 2 && parts.length > 1));
      if (s) return s;
      last = part; wish = wants || also;
    }
  }
  return null;
}

/** `ask`: the words must ask for work: in a chat, and for one word of a list ("caulking: kitchen, bath, windows"). */
function read(part: string, pro: Asked, ask: boolean): Service | null {
  if (part.trim().length < 4) return null;
  // Only jobs whose own thing is named: "install new windows" is not "New fence installation".
  const named = new Set(rankExact(SERVICES, without(part, PLAIN)).map((h) => h.s.id));
  const hits = named.size ? rankExact(SERVICES, part).filter((h) => named.has(h.s.id)).slice(0, 6) : []; const top = hits[0];
  if (!top || top.score < 6 || proMayTake(pro, top.s) || PAST.test(part)) return null;
  const wants = asks(part), whole = part.trim().toLowerCase();
  if (ask && !wants && !WORK.test(part) && ![top.s.name, top.s.ru, top.s.es].some((x) => x.toLowerCase() === whole)) return null;
  // Another job just as likely, which this pro may take ("water heater": repair or replace?): no note unless the words
  // ask for a new one.
  if (hits.some((h) => h !== top && h.score >= (wants ? 1 : 0.7) * top.score && proMayTake(pro, h.s))) return null;
  return top.s;
}
