import { badText } from './clean-words';

// What people write where others read it (posts, comments, questions, answers, the Lounge, projects, a neighbor's "about"):
// no rude words, no phone numbers, no emails, no street addresses. The form says it while the person types, the server
// before it saves, and the database has the last word (public.open_text, migration 0094). The patterns are the same there:
// scripts/check-open-text.mts compares the two lists letter for letter and, with a database at hand, the answers on many
// texts. No look-behind (old iPhones cannot run it) and no \b (the database spells it differently). Everything is matched
// in small letters.
//
// Let through on purpose: companies' free lines (PG&E 1-800-743-5000), 911, 811; the city, a ZIP code, a street without a
// number; numbers of things ("model 2319456789", "permit 6505550199"); amps, inches, years and prices.
export type OpenProblem = 'words' | 'phone' | 'email' | 'address';

/** Taken out before the search: "serial no. 2319456789", "part 6505550199", "Hwy 92", "exit 412". */
export const THING_NO = String.raw`(^|[^a-zа-я])((serial|serie|model|modelo|part|parts|pieza|sku|upc|s/n|p/n|permit|permiso|license|licence|licencia|lic|cslb|модел[ьи]|серийн[а-я]*|артикул|детал[ьи]|лицензи[яи])([\s.:]{0,3}(numbers?|num|no|n|número|numero|номер))?[\s.:#№]{0,4}[0-9a-z-]*[0-9][0-9a-z-]*|(hwy|highway|route|exit|interstate)[\s-]{0,2}[0-9]{1,3}(?![0-9]))`;

const SEP = String.raw`[\s.()/–—-]{0,3}`;
const FREE = '8(00|33|44|55|66|77|88)'; // a company's free line, not a person's phone
export const PHONE_RULES: readonly string[] = [
  // 650-555-0199, (650) 555 0199, +1 650.555.0199, 6505550199, 650 555 01 99
  String.raw`(^|[^0-9a-z#$])([+]?1${SEP})?[(]?(?!${FREE})[2-9]\d\d${SEP}[2-9]\d\d${SEP}\d\d${SEP}\d\d(?![0-9])`,
  // +52 55 1234 5678
  String.raw`[+]\s?(?!1${SEP}${FREE})\d([\s().–—-]{0,2}\d){8,14}`,
  // call 555-0199
  String.raw`(^|[^a-zа-я])(call|text|txt|phone|tel|cell|mobile|whatsapp|llama|llame|llámame|llamame|teléfono|telefono|celular|звони|звоните|позвони|позвоните|тел|телефон)[^0-9\n]{0,15}[2-9]\d\d[\s.–—-]\d{4}(?![0-9])`,
  String.raw`wa[.]me/[0-9]`,
];

export const EMAIL_RULE = String.raw`[a-z0-9._%+-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,}`;

// Words that are not a street's name: "200 amp panel", "20 minute drive", "12 outlets on Elm St", "10 amps each way",
// "2022 model garage door drive belt".
const NOT_NAME = '(a|an|the|on|in|at|to|by|of|off|or|and|for|from|with|near|my|our|your|his|her|their|this|that|these|those|each|every|either|both|no|any|some|all|same|other|another|half|is|are|was|were|has|had|have|it|its|so|if|but|not|out|up|down|over|under|around|along|across|through|then|than|per|about|between|exit|corner|am|pm|years?|yrs?|months?|weeks?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|miles?|mi|feet|foot|ft|inch|inches|yards?|yds?|meters?|sq|square|amps?|volts?|watts?|kw|kwh|hp|rpm|cfm|gpm|gallons?|gal|psi|gauge|ga|btu|degrees?|percent|dollars?|bucks|cash|cars?|wheels?|story|stories|bedrooms?|bathrooms?|baths?|units?|homes?|houses?|people|pros?|jobs?|times?|pieces?|pcs|packs?|lbs?|pounds?|tons?|models?|motors?|doors?|garage|panels?|breakers?|circuits?|outlets?|switch|switches|lights?|pipes?|copper|wires?|pumps?|tanks?|heaters?|valves?|screws?|bolts?|nails?|tiles?|sheets?|belts?|openers?)';
const NAME = String.raw`((?!${NOT_NAME}([^a-z]|$))[a-z][a-z'’.]*|\d{1,3}(st|nd|rd|th))`;
const HOUSE = String.raw`(^|[^0-9a-z$#.,])`;
// a number of one or two digits is a house only with a plain name after it: "a 2 way street", "14 mm hex drive", "2 leaks", "3/4
// brass street elbow" (a fitting) are not one
const SHORT_NAME = String.raw`((?!(${NOT_NAME}|mm|cm|v|w|st|nd|rd|th|way|lane|phase|speed|pole|prong|gang|star|hex|torx|impact|belt|chain|gear|disk|disc|hard|test)([^a-z]|$))([a-z][a-z'’.]*[a-rt-z'’.]|[a-z])|\d{1,3}(st|nd|rd|th))`;
const FITTING = 'elbows?|ells?|tees?|fittings?|90s?|45s?';
const AFTER = String.raw`([\s-]+[0-9/]{1,4}|[a-z])?\s+`; // "1234 1/2 ", "1234B "
export const ADDRESS_RULES: readonly string[] = [
  // 1234 Elm St, 22 5th Avenue, 500 Old County Rd (but "20 old street lights")
  String.raw`${HOUSE}\d{2,5}${AFTER}(${NAME}\s+){1,4}(street(?!\s+(trees?|lights?|lamps?|parking|level|signs?|side|sweeping|cleaning|${FITTING}))|st|avenue|ave|boulevard|blvd|rd|ln|parkway|pkwy|hwy|cir)([^a-z0-9]|$)`,
  // the endings that are ordinary words need a longer number: 1234 Arroyo Way, 815 Hamilton Court (but "1500 paid way too much")
  String.raw`${HOUSE}\d{3,5}${AFTER}(${NAME}\s+){1,3}(road|lane|drive|dr|court|ct|circle|terrace|way|place|pl|highway|loop|plaza|alley)(?!\s+(too|more|less|better|worse|over|under|down|back|of|belts?|shafts?|motors?|size|sockets?|bits?|wheels?|there|time|work|repairs?|trees?|lights?|signs?|parking))([^a-z0-9]|$)`,
  // Bay Area streets with no ending: 1200 El Camino Real, 500 Broadway, 3000 Alameda de las Pulgas
  String.raw`${HOUSE}\d{2,5}${AFTER}((n|s|e|w|north|south|east|west)[.]?\s+)?(el\s+camino|alameda\s+de|broadway|embarcadero|(calle|avenida|paseo|camino)\s+[a-z]{3,})([^a-z0-9]|$)`,
  // 7 Elm Street, 5 5th Ave
  String.raw`(^|[^0-9a-z$#.,/-])[1-9][a-z]?\s+(${SHORT_NAME}\s+){1,2}(street(?!\s+(trees?|lights?|lamps?|parking|power|level|signs?|side|sweeping|cleaning|${FITTING}))|st|avenue|ave|boulevard|blvd|rd|ln)([^a-z0-9]|$)`,
  // 42 Oak Drive, 15 Hamilton Court
  String.raw`${HOUSE}\d\d${AFTER}(${SHORT_NAME}\s+){1,2}(road|lane|drive|dr|court|ct|circle|terrace)(?!\s+(too|more|less|better|worse|over|under|down|back|of|belts?|shafts?|motors?|size|sockets?|bits?|wheels?|there|time|work|repairs?|trees?|lights?|signs?|parking|trips?|tests?))([^a-z0-9]|$)`,
];

/** Spaces of other widths become plain ones, invisible letters go: the same line stands in the database. */
export const WIDE_SPACES = String.raw`[\u00a0\u2000-\u200a\u202f\u205f\u3000]`, UNSEEN = String.raw`[\u00ad\u200b-\u200f\u2060\ufeff]`;
const WIDE = new RegExp(WIDE_SPACES, 'g'), HID = new RegExp(UNSEEN, 'g');

const re = (s: string) => new RegExp(s);
const PHONES = PHONE_RULES.map(re), ADDRESSES = ADDRESS_RULES.map(re), EMAIL = re(EMAIL_RULE), THINGS = new RegExp(THING_NO, 'g');

/** Everything that should not be in an open text, in the order the database looks (it names the first one). */
export function openProblems(text: string | null | undefined): OpenProblem[] {
  const t = (text ?? '').replace(WIDE, ' ').replace(HID, '').toLowerCase(); const out: OpenProblem[] = [];
  if (!t.trim()) return out;
  if (badText(t)) out.push('words');
  const said = t.replace(THINGS, ' ');
  if (PHONES.some((r) => r.test(said))) out.push('phone');
  if (EMAIL.test(t)) out.push('email');
  if (ADDRESSES.some((r) => r.test(said))) out.push('address');
  return out;
}

/** What to tell the person: kind words, one line each. */
export const OPEN_SAY: Record<OpenProblem, string> = {
  words: 'Please take out the rude words: other people read this.',
  phone: 'Please take out the phone number: other people read this. They can write to you here on the site. If it is a model or serial number, put the word "model" or "serial" before it.',
  email: 'Please take out the email address: other people read this. They can write to you here on the site.',
  address: 'Please take out the street address: other people read this. The city is enough. For a store, write its name and city.',
};
/** The line for the first problem in the texts, or null. The server asks this before it saves. */
export const openTextError = (...texts: (string | null | undefined)[]): string | null => {
  for (const t of texts) { const p = openProblems(t)[0]; if (p) return OPEN_SAY[p]; }
  return null;
};
/** A photo that was picked is not in the storage any more (photos_own, 0109). */
export const PHOTO_GONE = 'A photo is not here any more. Remove it and add it again.';
/** The same line from the database's own refusal ("open text: phone"), or null when it refused for another reason. */
export const openRefusal = (msg: string | null | undefined): string | null => {
  const m = /open text: (words|phone|email|address)|photo gone:/.exec(msg ?? ''); return m ? (m[1] ? OPEN_SAY[m[1] as OpenProblem] : PHOTO_GONE) : null;
};
