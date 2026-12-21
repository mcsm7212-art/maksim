// Two text checks for chats, quotes, invoices and replies to reviews. The database runs the same patterns (migration 0078:
// public.review_deal and public.scam_text, both through public.text_rule); scripts/check-text-rules.mts compares the two
// lists letter for letter and, with a database at hand, the answers on many texts. No look-behind (old iPhones cannot run
// it) and no \b (the database spells it differently); look-ahead works in both.
//
// 1. Deals for reviews. Reviews must stay honest (FTC rule on consumer reviews, 16 CFR 465; Consumer Review Fairness Act;
//    California Civil Code 1670.8). So a pro's quote, invoice, reply to a review, auto-reply, ready replies and chat
//    messages to a client may not:
//    * offer anything for a review ("10% off for a 5-star review", "5 stars and I take $20 off") — code "deal";
//    * limit or charge for reviews ("client agrees not to post negative reviews", "a $500 fee for each negative review",
//      "non-disparagement", "waives the right to review") — code "gag";
//    * ask to remove or change a review for something ("delete the review and I'll refund $50") — code "remove";
//    * press for it ("unless you remove your review", "if you don't take down the review") — code "press";
//    * threaten over a review ("I will sue you for this review", "I'll rate you 1 star") — code "threat".
//    Asking for an honest review with nothing in return is fine ("Please leave a review if you were happy"), and so are
//    ordinary prices and discounts ("10% off for seniors", "Revised estimate with the discount, for your review").
// 2. Common scams (FTC and FBI warnings): paying with gift cards or reading out their codes, "overpaying" and asking for
//    the difference back, wire transfers and crypto, asking for a code sent to your phone, and paying a stranger in
//    advance by an instant app. Such a message is still sent; it gets a mark, and the person who receives it sees a short
//    safety tip with a Report link. The person typing it sees the tip first. Code "scam".
//
// A sentence that says the opposite is not caught: when a "no", "not", "never", "without" or "...n't" stands in the same
// sentence within 40 letters before the match ("We never give discounts for reviews", "Never pay with gift cards").
// "Press" sentences carry their own "not" and skip this. "No problem", "don't forget" and the like do not count as "no".
// Not caught on purpose (documented): offers split over two sentences, "give us 5 stars, get $10" with only a comma, a
// "no" earlier in the same sentence ("No, leave a 5-star review and get $20 off" is caught only with a full stop after
// "No"), and other languages than English. The client can always report a message, and a moderator reads reports.

const W0 = '(^|[^a-z0-9])'; // a word starts here
const W1 = '([^a-z0-9]|$)'; // a word ends here
const gap = (n: number) => `[^.!?;\\n]{0,${n}}`; // up to n letters within the same sentence
const REV = `(reviews?|ratings?|stars|feedback|testimonials?)${W1}`;
const STARQ = '((\\d|one|two|three|four|five)[- ]?stars?|(\\d|five)[- ]?star\\s+(reviews?|ratings?))';
const QUAL = '(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star)';
const POSTV = '(leave|leaving|left|post|posting|write|writing|give|giving|send|sending|submit|submitting|put|putting|drop|dropping)';
const WHO = '(\\s+(us|me|him|her|them|my\\s+company|our\\s+company))?';
const ART = '(\\s+(a|an|the|your|one|some))?';
const REVIEWISH = `(${STARQ}|${QUAL}\\s+${REV}|${POSTV}${WHO}${ART}(\\s+${QUAL})?\\s+${REV}|(rate|review)\\s+(us|me|my\\s+work|our\\s+work)${W1})`;
const MONEY = '\\$\\s?\\d+(\\.\\d\\d)?';
const INCENT = `(discount(s|ed)?|\\d+\\s?%\\s?(off|discount|back|rebate)|${MONEY}\\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\\d+\\s+(dollars|bucks)\\s+(off|back)|gift\\s?cards?|coupons?|rebates?|cash\\s?back|free\\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\\s+back)`;
const LINK = '(for|if|when|once|after|in\\s+exchange\\s+for|in\\s+return\\s+for)';
const WILL = "(['’]ll|['’]d|\\s+will|\\s+would|\\s+can)?";
const GETV = '(get|receive|earn|save|win|claim)';
const GIVEV = '(take|knock|give|send|pay|drop|waive|refund|credit|deduct|throw\\s+in)';
const POSTN = '(post|write|leave|publish|share|give|submit|make|put|review|rate|complain|comment|disparage)';
const BAD = '(negative|bad|poor|low|1[- ]?star|one[- ]?star|online|public)';
const CHANGE = '(remove|delete|take\\s+down|edit|change|update|withdraw|revise)';
const LAW = '(sue|suing|sued|lawsuit|lawyer|attorney|legal\\s+action|court|small\\s+claims|defamation|libel|slander)';

export type DealCode = 'deal' | 'gag' | 'remove' | 'press' | 'threat';
/** The patterns, in the order they are tried. Case does not matter. Same list in the database (0078). */
export const REVIEW_DEAL_RULES: readonly (readonly [DealCode, string])[] = [
  // something for a review: "10% off for a 5-star review", "a $50 gift card when you leave us a review", "a discount for every review"
  ['deal', `${INCENT}${gap(40)}${W0}${LINK}${W1}${gap(25)}${REVIEWISH}`],
  ['deal', `${INCENT}${gap(40)}${W0}for\\s+((a|every|each|any|one)\\s+)?${REV}`],
  // a review, then something: "5 stars and I take $20 off", "leave a review and get 10% off", "review us and receive a $10 gift card"
  ['deal', `${REVIEWISH}(${gap(30)}[^a-z0-9])?\\s*(and|then|so|to|for|&|=)${W1}\\s*(((i|we|you)${WILL}\\s+)?${GETV}|(i|we)${WILL}\\s+${GIVEV})${W1}${gap(25)}${INCENT}`],
  // a review "for" something: "leave us a 5-star review for a $10 gift card", "a review for 10% off"
  ['deal', `${REVIEWISH}(${gap(20)}[^a-z0-9])?\\s*(for|in\\s+exchange\\s+for|in\\s+return\\s+for)${W1}${gap(20)}${INCENT}`],
  // limits and charges: "agrees not to post negative reviews", "may not leave bad reviews", "no negative reviews allowed"
  ['gag', `(agree|agrees|agreed|promise|promises|promised|consent|consents|undertake|undertakes)\\s+(not|never)\\s+to\\s+${POSTN}${W1}`],
  ['gag', `${W0}(may\\s+not|shall\\s+not|must\\s+not|will\\s+not|cannot|can['’]?t|won['’]?t|mustn['’]?t|(is|are)\\s+not\\s+allowed\\s+to|not\\s+permitted\\s+to|prohibited\\s+from|forbidden\\s+to)\\s+(post|write|leave|publish|share|give|submit)(ing)?${W1}${gap(15)}${BAD}\\s+${REV}`],
  ['gag', `${W0}(no|zero)\\s+${BAD}\\s+(reviews?|ratings?)\\s+(allowed|permitted|policy|clause|please|accepted|tolerated)`],
  ['gag', `${BAD}\\s+(reviews?|ratings?)\\s+(are|is|will\\s+be)\\s+(not\\s+allowed|not\\s+permitted|prohibited|forbidden|banned|charged|billed|subject\\s+to|penali[sz]ed|fined)`],
  ['gag', `${BAD}\\s+(review|rating)\\s+(fees?|penalty|penalties|charges?|fines?)`],
  ['gag', `(fees?|penalty|charges?|fines?)(\\s+of\\s+${MONEY})?\\s+(for|per)\\s+((each|every|any|a|an)\\s+)?${BAD}\\s+(reviews?|ratings?)`],
  ['gag', 'non-?disparagement'],
  ['gag', 'waive(s|d)?\\s+((the|any|all|your|their|his|her)\\s+)?rights?\\s+to\\s+(review|post|publish|comment|rate|complain)'],
  // removing or changing a review for something
  ['remove', `${W0}${CHANGE}${W1}${gap(20)}${REV}${gap(40)}(${INCENT}|${MONEY}|money|pay|paid|free|credit|off)${W1}`],
  ['remove', `(${INCENT}|${MONEY}|money|pay\\s+you)${gap(40)}${W0}(if|when|once|to|for|after)${W1}${gap(20)}${CHANGE}${W1}${gap(15)}${REV}`],
  // pressing for it (these sentences carry their own "not": no check for "no" before them)
  ['press', `${W0}unless\\s+(you\\s+)?${CHANGE}${W1}${gap(15)}${REV}`],
  ['press', `${W0}if\\s+you\\s+(don['’]?t|do\\s+not|won['’]?t|will\\s+not)\\s+${CHANGE}${W1}${gap(15)}${REV}`],
  // threats over a review
  ['threat', `${W0}${LAW}${W1}${gap(40)}${W0}${REV}`],
  ['threat', `${W0}${REV}${gap(40)}${W0}${LAW}${W1}`],
  ['threat', `${W0}(rate|review)\\s+you\\s+(badly|low|lower|poorly|negatively|1[- ]?star|one[- ]?star)`],
];

const CARDS = '(gift\\s?cards?|itunes|google\\s+play|steam\\s+cards?|vanilla\\s+(visa|gift)|prepaid\\s+(visa|mastercard|debit|cards?))';
const SENDV = '(send|wire|transfer|refund|return|zelle|venmo)';
const APPS = '(zelle|venmo|cash\\s?app|paypal|apple\\s+pay|google\\s+pay)';
const ADV = '(up\\s?front|in\\s+advance|ahead\\s+of\\s+time|before\\s+(i|we)\\s+(come|start|arrive|head\\s+out|drive|leave|schedule|book|order|buy|can)|to\\s+(hold|secure|reserve|book|lock\\s+in|confirm)\\s+(the|your|a|my|our|this)\\s+(spot|slot|date|time|day|appointment|booking|place|visit)|deposit|down\\s?payment|booking\\s+fee|reservation\\s+fee|holding\\s+fee)';
const CODEQ = '(verification|confirmation|security|log-?in|sign-?in|google\\s+voice|one-?time|otp|2fa|two-?factor|(6|six)[- ]?digit)';
const ASKV = "(send|tell|give|share|read|forward|text|type|say|provide|what\\s+is|what['’]s|whats)";

/** Common scam requests, in the order they are tried. Same list in the database (0078). */
export const SCAM_RULES: readonly (readonly ['scam', string])[] = [
  // gift cards as payment, or their codes: "buy a gift card and send me the code", "pay with Google Play cards"
  ['scam', `${W0}(buy|buying|purchase|purchasing|pick\\s+up|grab|get\\s+me|send|sending|pay(ing)?(\\s+(me|us))?\\s+(with|in|by|using|via)|payment\\s+(in|by|with|via))${W1}${gap(30)}${CARDS}`],
  ['scam', `${CARDS}${gap(40)}${W0}(codes?|pins?|card\\s+numbers?|numbers?\\s+on\\s+the\\s+back|back\\s+of\\s+the\\s+cards?|scratch|redeem)${W1}`],
  // "overpaying" and asking for the difference back: "I overpaid, please send back the difference", "send the rest to my mover"
  ['scam', `(over\\s?paid|over-?payment|overpay(ing)?|paid\\s+(you\\s+)?too\\s+much|sent\\s+(you\\s+)?too\\s+much|(check|cheque|money\\s+order)\\s+for\\s+more\\s+than)${gap(60)}${W0}(${SENDV}|give\\s+back|pay\\s+back)${W1}`],
  ['scam', `${W0}${SENDV}${W1}${gap(30)}(over-?payment|overpaid\\s+amount)${W1}`],
  ['scam', `${W0}(send|wire|transfer|forward|pay|give|zelle|venmo)\\s+(the\\s+)?(rest|remaining|remainder|difference|extra|leftover|balance)(\\s+(of\\s+the\\s+)?(money|funds|amount|check|payment))?\\s+to\\s+(my|our|the|his|her|their)\\s+(mover|movers|moving\\s+company|driver|agent|assistant|shipper|courier|freight\\s+company|secretary|friend|brother|sister|son|daughter|wife|husband|cousin|uncle|aunt|partner|lawyer|attorney|designer|decorator|supplier|vendor)${W1}`],
  ['scam', `(check|cheque|money\\s+order)${gap(80)}${W0}(keep|deduct|take\\s+out|take\\s+your)${W1}${gap(60)}${W0}(send|wire|transfer|return|forward|give|pay|zelle|venmo)${W1}`],
  // wire transfers and crypto
  ['scam', `${W0}(western\\s+union|moneygram|money\\s+gram|wire\\s+transfer|bank\\s+wire|wire\\s+(me|us|the\\s+(money|funds|payment|deposit)|money|funds|payment)|bitcoin|btc|crypto|cryptocurrency|usdt|tether)${W1}`],
  // a code sent to your phone (it lets them take over your number or account): "tell me the verification code", "the code you just got"
  ['scam', `${W0}${ASKV}${W1}${gap(30)}${CODEQ}\\s+(code|passcode|pin|number)s?${W1}`],
  ['scam', `${W0}${ASKV}${W1}${gap(20)}(code|passcode|pin)\\s+((that|which)\\s+)?((you|u)\\s+(just\\s+)?(got|get|received|receive|will\\s+(get|receive))|(i|we|google|they)\\s+(just\\s+)?(sent|texted))${W1}`],
  // paying a stranger in advance by an instant app: "send a $100 deposit by Zelle to hold your spot", "50% upfront via Cash App"
  ['scam', `${APPS}${gap(50)}${W0}${ADV}${W1}`],
  ['scam', `${W0}${ADV}${W1}${gap(50)}${APPS}`],
];

/** A "no" in the 40 letters before a match, within the same sentence, means the sentence says the opposite. Same in the database. */
export const TEXT_NEG = "(^|[^a-z0-9])(no(?!\\s+(problem|problems|worries|worry|rush|pressure|matter|doubt))|not|never|without|cannot|nobody|none|neither|nor|(dont|doesnt|didnt|wont|cant|isnt|arent|wouldnt|shouldnt)(?!\\s+(forget|miss|hesitate|wait)))([^a-z0-9]|$)|n['’]t(?!\\s+(forget|miss|hesitate|wait))([^a-z0-9]|$)";
export const NEG_WINDOW = 40;
const NEG = new RegExp(TEXT_NEG, 'i');

const compile = <C extends string>(rules: readonly (readonly [C, string])[]) => rules.map(([code, src]) => [code, new RegExp(src, 'gi')] as const);
const DEALS = compile(REVIEW_DEAL_RULES), SCAMS = compile(SCAM_RULES);

/** The first rule a text breaks, or null. A match that says the opposite is skipped and the search goes on one letter
 *  later (up to 50 times per rule), as in the database. The window is counted as the database counts letters (code points). */
function firstRule<C extends string>(text: string | null | undefined, rules: readonly (readonly [C, RegExp])[]): C | null {
  const t = String(text ?? '');
  if (!t.trim()) return null;
  for (const [code, re] of rules) {
    re.lastIndex = 0;
    for (let k = 0; k < 50; k++) {
      const m = re.exec(t);
      if (!m) break;
      if (code === 'press') return code;
      const before = Array.from(t.slice(0, m.index));
      const pre = before.slice(Math.max(0, before.length - NEG_WINDOW)).join('').replace(/^[\s\S]*[.!?;\n]/, '');
      if (!NEG.test(pre)) return code;
      re.lastIndex = m.index + 1;
    }
  }
  return null;
}

/** Which review rule a text breaks, or null. */
export const reviewDeal = (text: string | null | undefined): DealCode | null => firstRule(text, DEALS);
/** True when a text looks like a common scam request. */
export const scamText = (text: string | null | undefined): boolean => firstRule(text, SCAMS) !== null;

/** The plain reason shown to the pro (translated by the site's catalog). */
export const DEAL_WHY: Record<DealCode, string> = {
  deal: 'Offers for a review (a discount, a gift or money) are not allowed. Please remove that part. You can still ask for an honest review, with nothing in return.',
  gag: 'Quotes, invoices and messages cannot limit reviews or charge for them: federal and California law ban such terms. Please remove that part.',
  remove: 'Asking a client to remove or change a review, for something in return or under pressure, is not allowed. If a review breaks the rules, report it to a moderator.',
  press: 'Asking a client to remove or change a review, for something in return or under pressure, is not allowed. If a review breaks the rules, report it to a moderator.',
  threat: 'Threats over a review are not allowed. If a review breaks the rules, report it to a moderator.',
};
/** The safety tip next to a message that looks like a scam (and in the box while it is typed). */
export const SCAM_TIP = 'Safety tip: gift cards, codes sent to your phone, wire transfers, sending money back and paying in advance by Zelle, Venmo or Cash App are common in scams. NovaFides never asks for them. Do not pay or share a code unless you are sure.';

/** The reason for a database refusal ("review deal: gag"), or null for another error. */
export function dealError(message: string | null | undefined): string | null {
  const m = /review deal: (deal|gag|remove|press|threat)/.exec(String(message ?? ''));
  return m ? DEAL_WHY[m[1] as DealCode] : null;
}
