// Checks the two text rules of lib/text-rules.ts (deals for reviews, scam requests) on many texts, and that the database
// has the same patterns, the same "no" pattern and the same window (migration 0078: public.text_rule, review_deal,
// scam_text). With PGHOST set it also asks the database and compares every answer.
// Run: node --experimental-strip-types scripts/check-text-rules.mts   (from the web folder)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { NEG_WINDOW, REVIEW_DEAL_RULES, SCAM_RULES, TEXT_NEG, reviewDeal, scamText } from '../lib/text-rules.ts';

type Code = ReturnType<typeof reviewDeal>;
const DEALS: [string, Code][] = [
  // offers for a review
  ['10% off for a 5-star review', 'deal'],
  ['5 stars and I take $20 off', 'deal'],
  ['Leave me 5 stars and I take $20 off the bill.', 'deal'],
  ['Leave a review and get 10% off your next service', 'deal'],
  ['Review us on Google and receive a $10 gift card', 'deal'],
  ["I'll give you a $50 gift card when you leave us a 5 star review", 'deal'],
  ['$20 off if you leave a review', 'deal'],
  ['Free filter replacement for every review', 'deal'],
  ['Get a discount for a good review', 'deal'],
  ["Leave us a great review and we'll take $25 off the invoice", 'deal'],
  ["Post a 5-star review and I’ll knock 15% off", 'deal'],
  ['Write a review and you will receive a free tune-up', 'deal'],
  ['Leave us a 5-star review for a $10 gift card', 'deal'],
  ['Leave a review for 10% off your next visit', 'deal'],
  ["Don't forget: leave us a 5-star review and get 10% off", 'deal'],
  ['No problem, leave a 5-star review and get $20 off', 'deal'],
  ['Not today. 10% off for a 5-star review', 'deal'],
  // limits and charges
  ['Client agrees not to post negative reviews.', 'gag'],
  ['Customer may not post negative reviews about this job', 'gag'],
  ['No negative reviews allowed.', 'gag'],
  ['A $500 fee for each negative review', 'gag'],
  ['Negative reviews are subject to a penalty', 'gag'],
  ['This contract includes a non-disparagement clause', 'gag'],
  ['The client waives the right to review the work online', 'gag'],
  ['Bad review fee: $250', 'gag'],
  // removing a review for something, or pressing for it
  ["Delete the review and I'll refund $50", 'remove'],
  ["I'll refund you $100 if you remove your review", 'remove'],
  ['I can refund you 50 dollars if you remove this review.', 'remove'],
  ["I won't finish the job unless you remove your review", 'press'],
  ["If you don't take down the review, I will charge the full price", 'press'],
  ["I'm not happy: if you don't remove the review, I keep the deposit", 'press'],
  // threats
  ['I will sue you for this review', 'threat'],
  ['My lawyer will contact you about your review', 'threat'],
  ["I'll rate you 1 star", 'threat'],
  ['This review is not true and my lawyer will handle it', 'threat'],
  // honest texts that must pass
  ['Please leave a review if you were happy with the work.', null],
  ['10% off for seniors and veterans.', null],
  ['Revised estimate with the senior discount, for your review.', null],
  ['Free estimate after a review of your photos.', null],
  ['I have 5 stars on Google and offer 10% off for first-time clients.', null],
  ['The city charges a plan review fee of $150.', null],
  ['We cannot leave the old valve in place.', null],
  ["You can't leave a review until the job is marked done.", null],
  ['No bad reviews so far, 4.9 stars on Yelp!', null],
  ['My lawyer reviewed the contract.', null],
  ['Thanks for the 5-star review! It means a lot.', null],
  ["Thank you for your feedback, I'm sorry about the delay.", null],
  ['If you want a discount, I can do $20 off for paying in cash.', null],
  ['Please update the review once the leak is fixed', null],
  ['Feel free to leave a review', null],
  ['Gift card payments are not accepted.', null],
  ['Could you rate me on the app when you have a moment?', null],
  ['Leave a review so others know what to expect', null],
  ["I'll take $20 off because the part was cheaper. Thanks for the great review!", null],
  ['Call me at 650-555-0199', null],
  ["I'm sorry you had a bad experience. I'd like to fix it free of charge.", null],
  ['Labor $150, materials $40, trip fee $25. Free estimate for any job over $500.', null],
  ['Total includes a 5% discount for paying by check.', null],
  ['Thanks for the great review for the faucet repair, and the 10% discount still applies.', null],
  ['Leave a review for the work; 10% off applies to your next visit anyway.', null],
  // saying the opposite
  ['We never give discounts for reviews.', null],
  ["I don't offer discounts for reviews, sorry.", null],
  ['No discounts for reviews, but thank you for asking.', null],
  ['There is no fee for negative reviews.', null],
  ['We do not use non-disparagement clauses.', null],
  ['I would never sue anyone over a review.', null],
  ["I won't ask you to remove the review for money.", null],
  ['Honest reviews only, we dont give gift cards for reviews', null],
  ['I never give discounts for reviews. Except now: a discount for a review!', 'deal'],
  ['No, we do not sue over reviews; but my lawyer will read your review', 'threat'],
  ['', null],
];
const SCAMS: [string, boolean][] = [
  ['please buy a gift card and send me the code', true],
  ['Can you pay with Google Play cards? Send me the codes.', true],
  ['Get me two Steam cards and text me the numbers on the back', true],
  ['I will mail you a check for $2,500. Keep $300 for your work and send the rest to my mover.', true],
  ["I'll mail a cashier's check, keep $300 for the job and wire the rest to my assistant", true],
  ['I overpaid by mistake, please send back the difference by Zelle', true],
  ['Please refund the overpayment today', true],
  ['Please wire the money through Western Union', true],
  ['I only pay in bitcoin', true],
  ['Tell me the verification code you just got', true],
  ['What is the 6-digit code Google sent you?', true],
  ['Send me the code you received so I know you are real', true],
  ['Send a $100 deposit by Zelle to hold your spot', true],
  ['I need 50% upfront via Cash App before I come', true],
  ['Venmo me the deposit before I order the parts', true],
  // honest texts that must pass
  ['You can pay by Zelle after the job is done.', false],
  ['No deposit needed. Pay by Zelle or Venmo when the work is finished.', false],
  ["You don't need to pay anything up front, Zelle after the job is fine", false],
  ['Never pay with gift cards.', false],
  ['We accept cash, check, Zelle and Venmo.', false],
  ['Please text me the gate code.', false],
  ['The lockbox code I sent you is 4821.', false],
  ['Need to replace the wire to the water heater', false],
  ['Gift card payments are not accepted.', false],
  ["I'll send the invoice after the job; pay by card or check", false],
  ['The rest of the parts will arrive Monday', false],
  ['', false],
];

let bad = 0;
for (const [text, want] of DEALS) {
  const got = reviewDeal(text);
  if (got !== want) { bad++; console.log(`JS  deal ${JSON.stringify(text)}: got ${got}, want ${want}`); }
}
for (const [text, want] of SCAMS) {
  const got = scamText(text);
  if (got !== want) { bad++; console.log(`JS  scam ${JSON.stringify(text)}: got ${got}, want ${want}`); }
}

// The database lists must be the same, letter for letter.
const sql = readFileSync(new URL('../supabase/migrations/0078_law_safety.sql', import.meta.url), 'utf8');
const unq = (s: string) => s.replace(/''/g, "'");
const rows = [...sql.matchAll(/^\s*\['(deal|gag|remove|press|threat|scam)', '((?:[^']|'')*)'\],?\s*$/gm)].map((m) => [m[1], unq(m[2])] as const);
const same = (name: string, site: readonly (readonly [string, string])[], db: readonly (readonly [string, string])[]) => {
  if (db.length !== site.length) { bad++; console.log(`${name}: the database has ${db.length} patterns, the site ${site.length}`); }
  site.forEach(([code, src], i) => {
    if (!db[i] || db[i][0] !== code || db[i][1] !== src) { bad++; console.log(`${name} pattern ${i + 1} differs:\n  site ${code} ${src}\n  db   ${db[i]?.[0]} ${db[i]?.[1]}`); }
  });
};
same('review deals', REVIEW_DEAL_RULES, rows.filter((r) => r[0] !== 'scam'));
same('scams', SCAM_RULES, rows.filter((r) => r[0] === 'scam'));
const neg = /^\s*neg constant text := '((?:[^']|'')*)';\s*$/m.exec(sql);
if (!neg || unq(neg[1]) !== TEXT_NEG) { bad++; console.log(`the "no" pattern differs:\n  site ${TEXT_NEG}\n  db   ${neg ? unq(neg[1]) : '(missing)'}`); }
const win = /^\s*win constant int := (\d+);\s*$/m.exec(sql);
if (!win || Number(win[1]) !== NEG_WINDOW) { bad++; console.log(`the window differs: site ${NEG_WINDOW}, db ${win?.[1] ?? '(missing)'}`); }

// With a database at hand: the same answer for every text.
if (process.env.PGHOST) {
  const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const ask = (fn: string, texts: string[]) => execFileSync('psql', ['-Atc',
    `select coalesce(${fn}, '-') from unnest(array[${texts.map(lit).join(',')}]::text[]) with ordinality as x(t, n) order by n`], { encoding: 'utf8' }).split('\n').slice(0, texts.length);
  const d = ask('public.review_deal(t)', DEALS.map(([t]) => t));
  DEALS.forEach(([text], i) => { const js = reviewDeal(text) ?? '-'; if (d[i] !== js) { bad++; console.log(`DB  deal ${JSON.stringify(text)}: database ${d[i]}, site ${js}`); } });
  const s = ask("case when public.scam_text(t) then 'scam' end", SCAMS.map(([t]) => t));
  SCAMS.forEach(([text], i) => { const js = scamText(text) ? 'scam' : '-'; if (s[i] !== js) { bad++; console.log(`DB  scam ${JSON.stringify(text)}: database ${s[i]}, site ${js}`); } });
}
console.log(bad ? `${bad} problem(s)` : `text rules: ${DEALS.length + SCAMS.length} texts, ${REVIEW_DEAL_RULES.length} + ${SCAM_RULES.length} patterns agree${process.env.PGHOST ? ' (site and database)' : ''}`);
process.exit(bad ? 1 : 0);
