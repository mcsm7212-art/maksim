// Pacific times on the days the clocks change, and counts with the right word form.
// Run from web/:  node --experimental-strip-types tests/unit/time-and-counts.test.mts
import { amPm, atPacific, clockText, inlineSlot, momentClock, momentText, pacificParts, prefLabel, sentAt, shortDay, slotLabel, stampWords, todayWords, visitStarts } from '../../lib/time.ts';
import { FORMS, nForm, tFrom } from '../../lib/i18n-base.ts';

let bad = 0;
const eq = (got: string, want: string, what: string) => { if (got !== want) { bad++; console.log(`FAIL ${what}: got "${got}", want "${want}"`); } };
const wall = (d: Date) => { const p = pacificParts(d); return `${p.y}-${p.m}-${p.d} ${p.h}:${String(p.min).padStart(2, '0')}`; };

// 8 AM stays 8 AM on the second Sunday of March and the first Sunday of November.
eq(wall(atPacific(2027, 3, 14, 8)), '2027-3-14 8:00', 'spring change, 8 AM');
eq(wall(atPacific(2027, 11, 7, 8)), '2027-11-7 8:00', 'fall change, 8 AM');
eq(wall(atPacific(2026, 3, 8, 9, 30)), '2026-3-8 9:30', 'spring change, 9:30 AM');
eq(wall(atPacific(2027, 3, 14, 2, 30)), '2027-3-14 3:30', 'the skipped hour moves forward');
eq(wall(atPacific(2026, 12, 32, 12)), '2027-1-1 12:00', 'day overflow');
// Every quarter hour of two years comes back as the same wall clock (except the hour the spring change skips).
let off = 0;
for (let day = 0; day < 731; day++) for (let q = 0; q < 96; q++) {
  const h = Math.floor(q / 4), mi = (q % 4) * 15; const p = pacificParts(atPacific(2026, 1, 1 + day, h, mi));
  const ref = new Date(Date.UTC(2026, 0, 1 + day));
  if (p.y !== ref.getUTCFullYear() || p.m !== ref.getUTCMonth() + 1 || p.d !== ref.getUTCDate() || p.h !== h || p.min !== mi) off++;
}
eq(String(off), '8', 'quarter hours that do not exist (2:00-2:45 on two spring days)');

// Two-hour visits on the clock-change days: none runs past closing time, none starts at a time that does not exist.
const starts = (y: number, m: number, d: number, rules: [number, number][]) => visitStarts(y, m, d, rules).map((x) => wall(new Date(x.ms)).split(' ')[1]).join(',');
eq(starts(2027, 3, 14, [[90, 210]]), '', 'spring: 1:30-3:30 has no two real hours (1:30 to 3:30 is one hour)');
eq(starts(2027, 3, 14, [[30, 150]]), '', 'spring: closing at 2:30, a time the clock skips, ends the day at the jump');
eq(starts(2027, 3, 14, [[0, 240]]), '0:00', 'spring: 0:00-4:00 (three real hours) has one visit');
eq(starts(2027, 3, 14, [[480, 960]]), '8:00,10:00,12:00,14:00', 'spring: an ordinary day is unchanged');
eq(starts(2026, 11, 1, [[90, 150]]), '1:30', 'fall: 1:30-2:30 is two real hours, one visit');
eq(starts(2026, 11, 1, [[510, 1020]]), '8:30,10:30,12:30,14:30', 'fall: an ordinary day with a half-hour start');
eq(starts(2026, 12, 21, [[1200, 1440]]), '20:00,22:00', 'a stretch to midnight');
eq(starts(2026, 12, 21, [[480, 600], [540, 720]]), '8:00,9:00', 'overlapping stretches, no duplicates');

// Word forms: Russian 1 / 2-4 / 5-20 / 21 / 22 / 25 / 111; Spanish and English one / other.
const ru = [[1, '1 год'], [2, '2 года'], [4, '4 года'], [5, '5 лет'], [11, '11 лет'], [12, '12 лет'], [21, '21 год'], [22, '22 года'], [25, '25 лет'], [111, '111 лет']] as const;
for (const [n, want] of ru) eq(nForm(n, 'ru', FORMS.yrs), want, `ru yrs ${n}`);
eq(nForm(1, 'es', FORMS.yrs), '1 año', 'es 1'); eq(nForm(3, 'es', FORMS.yrs), '3 años', 'es 3');
eq(nForm(1, 'en', FORMS.yrs), '1 yr', 'en 1'); eq(nForm(7, 'en', FORMS.yrs), '7 yrs', 'en 7');
eq(nForm(1, 'en', FORMS.reviewsN), '1 review', 'en review 1');
eq(nForm(3, 'ru', FORMS.mi), '📍 3 мили от вас', 'ru miles 3'); eq(nForm(21, 'ru', FORMS.mi), '📍 21 миля от вас', 'ru miles 21');
eq(nForm(1, 'ru', FORMS.found), 'Найден 1 мастер', 'ru found 1'); eq(nForm(14, 'ru', FORMS.found), 'Найдено 14 мастеров', 'ru found 14');
eq(nForm(0, 'en', FORMS.found), '0 pros found', 'en found 0');

// Clock times look alike on a page: Spanish says "2:54 PM" in every place, whatever the browser's own way ("2:54 p.m.",
// "2:54 p. m."), and the space before AM and PM never breaks (\u00a0): "2:54" and "PM" do not stand in two lines.
const at = '2026-12-25T22:54:00Z';
for (const [got, want] of [[momentText(at, 'es'), '2:54\u00a0PM'], [stampWords(new Date(at), 'es'), '2:54\u00a0PM'], [sentAt(at, 'es'), '2:54\u00a0PM'], [momentClock(at, 'es'), '2:54\u00a0PM'], [momentClock(at, 'ru'), '14:54'], [sentAt(at, 'ru'), '14:54']] as const) eq(got.slice(-want.length), want, 'the clock');
eq(amPm('a las 6:54 a. m.'), 'a las 6:54\u00a0AM', 'a. m.'); eq(amPm('6:54 p.m. del lunes'), '6:54\u00a0PM del lunes', 'p.m.');
eq(sentAt(at, 'en').slice(-7), '2:54\u00a0PM', 'en'); eq(clockText(9, 0), '9:00\u00a0AM', 'clockText'); eq(clockText(9, 0, 'ru'), '9:00', 'clockText ru');
eq(amPm('from 6:54 PM to 7 PMs'), 'from 6:54\u00a0PM to 7 PMs', 'only a clock');

// One o'clock is "la 1:00" in Spanish, every other hour "las 2:00": the article stands in the sentence, the time comes later.
const es = tFrom({ 'at {t}': 'a las {t}', 'At {t}': 'Las {t}: llega', 'from {a} to {b}': 'de las {a} a las {b}' }, 'es');
eq(es('at {t}', { t: '1:00\u00a0PM' }), 'a la 1:00\u00a0PM', 'one'); eq(es('at {t}', { t: '11:00\u00a0AM' }), 'a las 11:00\u00a0AM', 'eleven');
eq(es('At {t}', { t: '1:30\u00a0PM' }), 'La 1:30\u00a0PM: llega', 'one, first word'); eq(es('from {a} to {b}', { a: '11:00\u00a0AM', b: '1:00\u00a0PM' }), 'de las 11:00\u00a0AM a la 1:00\u00a0PM', 'from eleven to one');
// A day after such a time has its own word; a time without an article (a list, a stamp) stays as it is.
for (const [day, want] of [['hoy', 'de hoy'], ['mañana', 'de mañana'], ['lun 28/12', 'del lun 28/12'], ['sáb 2/1', 'del sáb 2/1'], ['mié 30/12', 'del mié 30/12'], ['mar 30/12/2025', 'del mar 30/12/2025']] as const) {
  eq(es('at {t}', { t: `5:00\u00a0PM ${day}` }), `a las 5:00\u00a0PM ${want}`, day); eq(es('at {t}', { t: `1:00\u00a0PM ${day}` }), `a la 1:00\u00a0PM ${want}`, `one o'clock, ${day}`);
}
eq(es('visit {t}', { t: '5:00\u00a0PM hoy' }), 'visit 5:00\u00a0PM hoy', 'no article, no word');

// A day without its year is read as the nearest such day, so a day of another year says it (not in the two weeks around New
// Year), and so does one more than half a year away: "Fri 1/9" read on December 27 would be the coming January.
const Real = Date;
const on = (now: string, f: () => void) => {
  const ms = Real.parse(now);
  globalThis.Date = class extends Real { constructor(...a: unknown[]) { if (a.length) super(...(a as [number])); else super(ms); } static now() { return ms; } } as DateConstructor;
  try { f(); } finally { globalThis.Date = Real; }
};
const T = (lang: string, d: Record<string, string> = {}) => Object.assign((s: string) => d[s] ?? s, { lang });
const day = (iso: string, lang = 'en', d = {}) => slotLabel(iso, T(lang, d))[0];
on('2026-12-27T18:00:00Z', () => {
  eq(day('2025-12-30T14:00:00Z'), 'Tue 12/30/2025', 'a year ago'); eq(day('2025-12-30T14:00:00Z', 'es', { Tue: 'Mar' }), 'Mar 30/12/2025', 'a year ago, es'); eq(day('2025-12-30T14:00:00Z', 'ru', { Tue: 'Вт' }), 'Вт 30.12.2025', 'a year ago, ru');
  eq(day('2026-01-09T14:00:00Z'), 'Fri 1/9/2026', 'last January beside the coming one'); eq(day('2027-01-08T16:00:00Z'), 'Fri 1/8', 'the coming January'); eq(day('2027-01-10T20:00:00Z'), 'Sun 1/10', 'two weeks ahead'); eq(day('2027-01-11T20:00:00Z'), 'Mon 1/11/2027', 'two weeks and a day');
  eq(day('2026-12-28T20:00:00Z'), 'Tomorrow', 'tomorrow'); eq(day('2026-10-03T20:00:00Z'), 'Sat 10/3', 'this autumn'); eq(day('2026-06-20T20:00:00Z'), 'Sat 6/20/2026', 'more than half a year ago');
  eq(inlineSlot('2025-12-30T14:00:00Z', T('es', { Tue: 'Mar' })), '6:00\u00a0AM mar 30/12/2025', 'in a sentence');
  eq(prefLabel('week', '2025-12-30T14:00:00Z', T('en')), 'Tue 12/30/2025 – Mon 1/5/2026', 'a week asked for a year ago');
  eq(sentAt('2025-12-30T14:00:00Z'), 'Dec 30, 2025, 6:00\u00a0AM', 'under a message'); eq(sentAt('2026-12-20T14:00:00Z'), 'Dec 20, 6:00\u00a0AM', 'a message of this week'); eq(sentAt('2025-12-30T14:00:00Z', 'ru'), '30 дек. 2025 г., 6:00', 'under a message, ru');
  eq(stampWords(new Date('2025-12-30T14:00:00Z')), 'Tue, Dec 30, 2025, 6:00\u00a0AM', 'with the weekday'); eq(stampWords(new Date(Date.UTC(2025, 11, 30, 6)), 'en', 'UTC'), 'Tue, Dec 30, 2025, 6:00\u00a0AM', 'a wall clock of the database'); eq(stampWords(new Date('2026-12-31T16:00:00Z')), 'Thu, Dec 31, 8:00\u00a0AM', 'this Thursday');
  eq(shortDay('2025-12-30'), 'Tue, Dec 30, 2025', 'a day'); eq(shortDay('2025-12-30', 'ru'), 'вт, 30 дек. 2025', 'a day, ru'); eq(shortDay('2026-12-30', 'ru'), 'ср, 30 дек.', 'a near day, ru'); eq(shortDay('2025-12-30', 'en', 'long'), 'Tuesday, Dec 30, 2025', 'a day of the board');
  eq(todayWords('en', new Date('2026-01-09T18:00:00Z')), 'Friday, January 9, 2026', 'an invite of last January'); eq(todayWords('ru', new Date('2026-01-09T18:00:00Z')), 'пятница, 9 января 2026', 'an invite, ru'); eq(todayWords('en', new Date('2026-12-28T18:00:00Z')), 'Monday, December 28', 'an invite for tomorrow');
});
// The first days of January: what was a fortnight ago needs no year. The year is the Bay Area's, not the server's.
on('2027-01-08T18:00:00Z', () => { eq(day('2026-12-26T20:00:00Z'), 'Sat 12/26', 'two weeks back'); eq(day('2026-12-20T20:00:00Z'), 'Sun 12/20/2026', 'before that'); });
on('2027-01-01T02:00:00Z', () => { eq(day('2026-12-01T20:00:00Z'), 'Tue 12/1', 'New Year’s Eve, evening: still this year'); eq(day('2027-01-01T20:00:00Z'), 'Tomorrow', 'New Year’s Day'); });

console.log(bad ? `${bad} failed` : 'all right');
process.exit(bad ? 1 : 0);
