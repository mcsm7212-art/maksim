// California (CSLB bulletin 24-07): someone without a contractor license may advertise small jobs only if the ad says
// they are not licensed, and must not say they are licensed or a contractor. NovaFides adds the "No contractor
// license" label itself. The database checks the same way with the same patterns (migration 0071: claim_copies,
// license_claim, license_claim_text, lookalike_letters, odd_letters); a test compares both on many texts.
//  * Names and short addresses never claim a license; business names and own trades only with a license NovaFides
//    checked. There every "licensed", "license", "lic", "contractor", "contracting", "CSLB" and "bonded" counts.
//  * The description, experience, skills and area are free text: there only a claim counts ("licensed", "bonded",
//    "CSLB", a license number, a contractor license, "general contractor" as a title or "I am a contractor"), while
//    honest sentences pass: "I am not licensed", "I worked for a licensed contractor", "contractor-grade sinks",
//    "a valid driver's license", "a contractor license is not required for jobs under $1,000".
//  * The text is made plain first: wide or accented letters (NFKD), hidden characters, the Latin look-alike letters
//    ı ł ø đ ŋ ŧ, and digit or sign swaps (L1censed, B0nded); signs inside a word (Licen-sed, Bond.ed) and dots or
//    spaces in "L.I.C." and "C.S.L.B." do not hide a claim either. Letters of other scripts that only look Latin are
//    refused: in names by oddLetters, in free text by lookAlikeLetters.
//  * Not caught on purpose (documented): letters spelled out with spaces ("L i c e n s e d") and unusual phrasings
//    in free text; the license label is always shown next to the text and the admin checks every new pro.
const JOIN_SRC = String.raw`[-._'’‘ʻʼ*~+=:/]`;
const STRICT_SRC = String.raw`(licen[cs]|contract(or|ing)|c[^a-z0-9]{0,2}s[^a-z0-9]{0,2}l[^a-z0-9]{0,2}b|bonded|(^|[^a-z]|ca)(l[i1!|]c|l[^a-z0-9]{1,2}[i1!|][^a-z0-9]{1,2}c)([^a-z]|$))`;
const STRICT_J_SRC = String.raw`(^|[^a-z])(licen[cs][a-z]*|contract(ors|or|ing)|bonded|cslb)([^a-z]|$)`;
const NEG_SRC = String.raw`((^|[^a-z])(not|non|nor|no|never|without|dont|doesnt|isnt|arent|cannot|cant|havent|hasnt)|n['’]t)([ -]+(have|has|holds|hold|carries|carry|needs|need|been|be|yet|currently|any|an|a|the|my|our|own|state|california|ca|cslb|contractor['’]?s?|general|valid|active)){0,4}[ -]+(licen[cs]ed([ -]+(general[ -]+)?contract(ors|or|ing))?|licen[cs]es?|bonded|cslb|contract(ors|or|ing))(([ ]*[,&/][ ]*|[ -]+)(and|nor|or)?[ -]*(licen[cs]ed|bonded|insured|licen[cs]es?))?`;
const POST_SRC = String.raw`((california|state|ca|cslb|contractor['’]?s?|an|a|the)[ -]+){0,3}licen[cs]es?[ -]+((is|are)[ -]+)?(not|isn['’]?t|aren['’]?t)[ -]+(required|needed|necessary)`;
const B1_SRC = String.raw`(^|[^a-z])((working|worked|works|work|employed|trained|apprenticed|apprentice|helper|assistant|subcontracting|subcontracted|subcontractor|subcontract|partnering|partnered|partner)([ -]+(?!(done|performed|completed|installed|is|are|was|were)([^a-z]|$))[a-z0-9'’]+){0,3}[ -]+(alongside|under|with|for|to)|(hired|employed|trained|referred|recommended)[ -]+by)[ -]+((several|various|other|local|large|small|general|licensed|bonded|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|the|our|an|my|a)[ -]+){0,4}(contract(ors|or|ing)|plumbers?|electricians?|builders?|roofers?|carpenters?|professionals?|pros?|companies|company|firms?|crews?|businesses|business)([ -]+(companies|company|firms?|crews?|businesses|business))?`;
const B2_SRC = String.raw`contract(ors|or)(['’]?s)?[ -]?(grade|quality|pricing|prices|price|discounts|discount|rates|rate|packs|pack|bags|bag|welcome|supplies|supply)`;
const B3_SRC = String.raw`(than|unlike|instead[ -]+of)[ -]+((your|any|big|large|general|licensed|the|an|a)[ -]+){0,3}contract(ors|or|ing)`;
const FREE_SRC = String.raw`((^|[^a-z])licen[cs]ed([^a-z]|$)|(^|[^a-z])bonded([^a-z]|$)|c[^a-z0-9]{0,2}s[^a-z0-9]{0,2}l[^a-z0-9]{0,2}b|(^|[^a-z]|ca)(l[i1!|]c|l[^a-z0-9]{1,2}[i1!|][^a-z0-9]{1,2}c)([^a-z]|$)|contract(ors|or)[^a-z0-9]{0,3}s?[^a-z0-9]{0,3}licen[cs]e|licen[cs]e[^a-z0-9]{0,3}(#|no([^a-z]|$)|num|[0-9])|(^|[.!?;:•·|/,(

	]|[ ]-[ ])[ ]*([a-z'’-]+[ ]+){0,2}contract(ors|or|ing)([^a-z]|$)|(^|[^a-z])(i['’]?m|i[ ]+am|we['’]?re|we[ ]+are|i['’]?ve[ ]+been|we['’]?ve[ ]+been|i[ ]+have[ ]+been|we[ ]+have[ ]+been|your|as[ ]+an?|work[ ]+as[ ]+an?|working[ ]+as[ ]+an?)[ ]+((an?|the|your)[ ]+)?([a-z'’-]+[ ]+){0,2}contract(ors|or|ing)([^a-z]|$))`;
const HIDDEN = /[\u0300-\u036F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/gu;
const LOOK: Record<string, string> = { 'ı': 'i', 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ŋ': 'n', 'ŧ': 't', 'Ł': 'l', 'Ø': 'o', 'Đ': 'd', 'Ŋ': 'n', 'Ŧ': 't' };
const SWAP: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '@': 'a', $: 's', '5': 's', '!': 'i', '|': 'i' };
const JOIN = new RegExp(JOIN_SRC, 'gu'), STRICT = new RegExp(STRICT_SRC, 'u'), STRICT_J = new RegExp(STRICT_J_SRC, 'u'), FREE = new RegExp(FREE_SRC, 'u');
// Honest phrases taken out of free text before the check: negations, someone else's license, "contractor-grade".
const STRIP = [NEG_SRC, POST_SRC, B1_SRC, B2_SRC, B3_SRC].map((s) => new RegExp(s, 'gu'));

/** The plain text, the same with digit and sign swaps, and both without the signs inside words (as public.claim_copies). */
function copies(t?: string | null): string[] {
  const s = (t ?? '').normalize('NFKD').replace(HIDDEN, '').toLowerCase().replace(/[ıłøđŋŧŁØĐŊŦ]/gu, (c) => LOOK[c]);
  const w = s.replace(/[0134@$5!|]/gu, (c) => SWAP[c]);
  return [s, w, s.replace(JOIN, ''), w.replace(JOIN, '')];
}

/** Names, business names, own trades and short addresses: any of the words counts (public.license_claim). */
export function claimsLicense(t?: string | null): boolean {
  const c = copies(t);
  return STRICT.test(c[0]) || STRICT.test(c[1]) || STRICT_J.test(c[2]) || STRICT_J.test(c[3]);
}

/** The description, experience, one skill or the area: only a claim counts (public.license_claim_text). */
export function textClaimsLicense(t?: string | null): boolean {
  return copies(t).some((x) => FREE.test(STRIP.reduce((a, r) => a.replace(r, ' x '), x)));
}

// Names, business names and own trades: Latin letters (accents are fine), digits and common signs only. Text in
// another alphabet gets the "English only" message instead (the same alphabets as nonLatin in lib/clean-words.ts).
// ʻ and ʼ are letters of Hawaiian and other names (Kealiʻi).
const ODD = /[^\u0020-\u007E\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F\u02BB\u02BC\u2018\u2019\u201C\u201D\u2013\u2014]/u;
const OTHER_ALPHABET = /[\u0400-\u052F\u0370-\u03FF\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0EFF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
/** True when a name uses letters of other scripts that only look Latin, symbols or invisible characters. */
export const oddLetters = (t?: string | null) => !OTHER_ALPHABET.test(t ?? '') && ODD.test((t ?? '').normalize('NFKD').replace(/[\u0300-\u036F]/g, ''));
// Free text may have emoji, signs and flags, but not letters of scripts that only look Latin (ꜱ ʟ Ꮮ ᒪ 🅛).
const LOOKALIKE = /[\u0180-\u02AF\u0530-\u058F\u10A0-\u10FF\u13A0-\u167F\u16A0-\u16FF\u1D00-\u1DBF\u1E00-\u1EFF\u2100-\u214F\u2C60-\u2CFF\u2D30-\u2D7F\uA4D0-\uA4FF\uA720-\uA7FF\uAB30-\uABBF\u{1F150}-\u{1F169}\u{1F170}-\u{1F189}]/u;
/** True when free text has letters that only look Latin (public.lookalike_letters). */
export const lookAlikeLetters = (t?: string | null) => LOOKALIKE.test((t ?? '').normalize('NFKD').replace(/[\u0300-\u036F]/g, ''));

/** A CSLB license number counts only with 5 to 8 digits (the database rule, public.pro_license_no). */
export function cslbNo(n?: string | null): string | null {
  const x = (n ?? '').replace(/\s/g, '');
  return /^\d{5,8}$/.test(x) ? x : null;
}

/** A person's name (the name clients see). */
export const NAME_CLAIM_ERROR = 'Your name cannot say “licensed”, “contractor”, “bonded” or “CSLB”. A license NovaFides checked shows on your page as its own badge.';
/** A business name without a license NovaFides checked. */
export const CLAIM_ERROR = 'Without a license NovaFides has checked, a business name cannot say “licensed”, “contractor”, “bonded” or “CSLB”: in California only licensed contractors may say that.';
/** The own trade without a license NovaFides checked. */
export const TRADE_CLAIM_ERROR = 'Without a license NovaFides has checked, your trade cannot say “licensed”, “contractor”, “bonded” or “CSLB”: in California only licensed contractors may say that.';
/** The description, experience, skills and area without a license NovaFides checked. */
export const TEXT_CLAIM_ERROR = 'Without a license NovaFides has checked, your description, experience, skills and area cannot claim a license: “licensed”, “bonded”, “CSLB”, a license number, or calling yourself a contractor. You may write that you are not licensed or that you worked for a contractor. Your page shows your license status on its own.';
/** The short address (novafides.pro/…), printed on business cards. */
export const HANDLE_CLAIM_ERROR = 'Your short address cannot say “licensed”, “contractor”, “bonded” or “CSLB”.';
/** Names, business names and own trades. */
export const LETTERS_ERROR = 'Your name, business name and trade can use Latin letters, digits and common signs only.';
/** The description, experience, skills and area. */
export const TEXT_LETTERS_ERROR = 'Your description, experience, skills and area have letters of another alphabet that only look Latin. Please type them with ordinary letters.';
/** An older text that claims a license while there is no checked license: clients do not see it. */
export const HIDDEN_TEXT_NOTE = 'Clients do not see this text now: it claims a license, and NovaFides has no checked license for you at the moment. Change the text, or have your license checked again.';
