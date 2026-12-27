import { CLAIM_ERROR, HANDLE_CLAIM_ERROR, LANG_CLAIM_ERROR, LETTERS_ERROR, NAME_CLAIM_ERROR, SITE_NAME_ERROR, TEXT_CLAIM_ERROR, TEXT_LETTERS_ERROR, TRADE_CLAIM_ERROR } from './claim-errors';

// Same rule as public.bad_text() in the database (migrations 0033, 0094 and 0103): rude words in English, Spanish and
// Russian, also with tricks like sh1t or f*ck. Used to warn in the form; the database refuses them anyway.
// The lists are kept letter for letter as in the database: scripts/check-open-text.mts compares them.
/** Anywhere in a word: no ordinary word has these inside ("Matsushita", "niggling", «скипидар», turpentine, and "pichinga", a jug, are looked at). */
export const RUDE_ANY = '(fuck|shit(?!a|o|su|zu|eru)|bitch|cunt(?!h)|asshole|whore|nigg(?!l)|fagg|porn(?!chai|sak|thip|tip)|pussy(?![ -]willow)|motherf|mierda|(?<!pi)ching(a(?!ri)|ue(?!tt))|hijuep|hijoput|pendej|cabron|maricon|пизд|шлюх|дерьм|говн|залуп(?!ил|лен)|пидор|(?<!ски)пидар|гандон|pizd|blyad|blyat|pidor|zalup)';
/** Whole words only ("sex bolt" is a door bolt, "bastard file" is a file). */
export const RUDE_WORD = '(^|[^a-zа-я])(cock|cocks|sex(?![ -]bolt)|sexy|anal|cum|tits|boobs?|penis|vagina|rape|slut|bastard(?![ -](file|cut|rasp|saw|thread|size))|retard|nude|ass|puta|puto|culo|verga|joto|pinche|жоп[аыуе]|сук[аи]|мудак|мраз[ьи]|еба[лт]|ебл[аио]|zhop[ae]|suka)($|[^a-zа-я])';
/** At the start of a word: "страхуем" (we insure) and "ослаблять" (to loosen) are ordinary words with the same letters inside. */
export const RUDE_START = '(^|[^a-zа-я])(ебан|заеб|уеб|выеб|отъеб|выбляд|бля([дт]|$|[^а-я])|(на|по|ни|до|о|а|за|от)?ху[йяеию])';
/** Valves are called so: ball cock, sill cock, stopcock, petcock. */
export const VALVES = '(ball|sill|stop|pet|bib|gas|curb|corporation|drain|hose|air|water|angle|test|gauge|pilot|shut-?off|cut-?off)[ -]?cocks?|boob lights?|nude (paint|colou?r|shade|tone)s?|ass[\'’]y|cum laude|same[ -]sex|pinche (aqui|aca|el boton|el enlace|de cocina)';
/** Plain numbers are not letters in disguise: "455 dollars" is not "ass dollars". */
export const PLAIN_NUMBER = '(^|[^a-z0-9@$!|*])[0-9][0-9.,]*(?![a-z0-9@$!|*])';
// (an old iPhone cannot read a pattern that looks behind, the whole page would stop: «скипидар» and "pichinga" are taken out of the text instead)
const ANY = new RegExp(RUDE_ANY.replace('(?<!ски)', '').replace('(?<!pi)', '')), WORD = new RegExp(RUDE_WORD), START = new RegExp(RUDE_START), VALVE = new RegExp(VALVES, 'g'), NUMBER = new RegExp(PLAIN_NUMBER, 'g');
const plain = (s: string) => { const t = s.replace(VALVE, ' ').replace(/скипидар/g, 'ски').replace(/piching/g, 'pi '); return ANY.test(t) || WORD.test(t) || START.test(t); };

export function badText(t: string | null | undefined): boolean {
  const map: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '@': 'a', $: 's', '5': 's', '!': 'i', '|': 'i' };
  const flat: Record<string, string> = { ё: 'е', á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u', ñ: 'n' };
  const s = (t ?? '').toLowerCase().replace(NUMBER, ' ').replace(/[0134@$5!|]/g, (c) => map[c]).replace(/[ёáéíóúüñ]/g, (c) => flat[c]);
  return ['u', 'i', 'a', 'o', 'e'].some((v) => plain(s.replace(/\*/g, v)));
}
/** Letters that are not Latin (Cyrillic, Greek, Hebrew, Arabic, Indic, Thai, Chinese, Japanese, Korean). Accents are fine. */
export const nonLatin = (t: string | null | undefined) => /[\u0400-\u052F\u0370-\u03FF\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0EFF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(t ?? '');
/** @deprecated kept for older imports */
export const hasCyrillic = nonLatin;

// Spanish typed in Latin letters: recognised by typical words (place names like Los Altos or Del Mar alone are not enough).
const ES_STRONG = new Set('que con para por muy más mas soy tengo años trabajo trabajos servicio servicios reparación reparacion reparaciones instalación instalacion baño baños cocina agua tubería tuberia tuberías plomero plomería plomeria hago también tambien todo todos casa casas precio precios calentador fuga fugas limpieza pintura techo techos electricista mantenimiento cliente clientes rápido rapido calidad experiencia hablo español espanol y o pero cuando donde nuestro nuestros sus mis hacemos ofrezco ofrecemos garantía garantia'.split(' '));
const ES_WEAK = new Set('el la los las del una unos un de al'.split(' '));
const EN = new Set('the and for with to of in on my i we you your a an is are at by from or our it this that have has will can all do fix install repair service services'.split(' '));
export function looksSpanish(t: string | null | undefined): boolean {
  const s = (t ?? '').toLowerCase();
  if (/[¿¡]/.test(s)) return true;
  const w = s.split(/[^a-záéíóúüñ]+/).filter(Boolean);
  const strong = w.filter((x) => ES_STRONG.has(x)).length, weak = w.filter((x) => ES_WEAK.has(x)).length, en = w.filter((x) => EN.has(x)).length;
  return strong >= 1 && strong + weak > en;
}
/** Not English: other alphabets, or Spanish words. Use for texts; for names use nonLatin only. */
export const notEnglish = (t: string | null | undefined) => nonLatin(t) || looksSpanish(t);
/** Where another language is allowed, but everybody reads it (a post, a reply to a review): said while it is typed. */
export const READS_ENGLISH = 'Most clients here read English. If you can, write in English: everyone sees this, and the site does not translate it.';
export const ENGLISH_ONLY = 'Write in English (Latin letters): clients in California read English. The site translates only its own menus, not your text.';

/** Turns the database refusals into words people understand. */
export function cleanWordsError(msg: string): string | null {
  if (/inappropriate words/.test(msg)) return 'Please remove rude or offensive words. Clients see this text.';
  if (/english only/.test(msg)) return ENGLISH_ONLY;
  if (/site name/.test(msg)) return SITE_NAME_ERROR;
  if (/odd letters/.test(msg)) return LETTERS_ERROR;
  if (/look-alike letters/.test(msg)) return TEXT_LETTERS_ERROR;
  if (/license claim: name/.test(msg)) return NAME_CLAIM_ERROR;
  if (/license claim: text/.test(msg)) return TEXT_CLAIM_ERROR;
  if (/license claim: handle/.test(msg)) return HANDLE_CLAIM_ERROR;
  if (/license claim: trade/.test(msg)) return TRADE_CLAIM_ERROR;
  if (/license claim: languages/.test(msg)) return LANG_CLAIM_ERROR;
  if (/license claim/.test(msg)) return CLAIM_ERROR;
  return null;
}
