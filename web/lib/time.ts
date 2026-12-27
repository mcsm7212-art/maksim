// All schedules are in Bay Area time, wherever the server runs.
export const TZ = 'America/Los_Angeles';
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' });
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function pacificParts(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, weekday: WD.indexOf(p.weekday) };
}
/** Pacific wall clock minus UTC at an instant, in ms (-8 h in winter, -7 h in summer). */
const offsetAt = (t: number) => { const p = pacificParts(new Date(t)); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - t; };
/** Date for a Pacific wall-clock time (day may overflow, e.g. d = 32). The offset is read at the answer itself, so a
 *  time on the day the clocks change is right too (8 AM stays 8 AM on the second Sunday of March). A time the spring
 *  change skips (2:30 AM that day) moves forward to 3:30 AM. */
export function atPacific(y: number, m: number, d: number, h: number, min = 0): Date {
  const want = Date.UTC(y, m - 1, d, h, min);
  const t1 = want - offsetAt(want);
  const t2 = want - offsetAt(t1);
  return new Date(offsetAt(t2) === offsetAt(t1) ? t2 : Math.max(t1, t2));
}
/** The two-hour visit starts of one Pacific day for working stretches given in wall-clock minutes ([start, end], 24:00 =
 *  1440): every two hours from the start of each stretch, where the whole visit, in real hours, ends by closing time.
 *  On the spring clock change a start the clock skips (2:30 AM) is left out, and a closing time it skips ends the stretch
 *  when the clocks jump; in the autumn the repeated hour counts, so a visit that fits in real time is offered.
 *  `hours`: a longer job (0104) ends by the end of the working day, over the break too; one longer than the day starts with it. */
export function visitStarts(y: number, m: number, d: number, rules: [number, number][], hours: number | null = null): { ms: number; h: number }[] {
  const out = new Map<number, number>(); let closes = 0;
  // The instant of a wall-clock minute of this day, or null for a minute the clock skips.
  const real = (min: number): number | null => {
    const ms = atPacific(y, m, d, 0, min).getTime(); const at = pacificParts(new Date(ms)); const want = new Date(Date.UTC(y, m - 1, d, 0, min));
    return at.d === want.getUTCDate() && at.h === want.getUTCHours() && at.min === want.getUTCMinutes() ? ms : null;
  };
  for (const [sm, em] of rules) {
    let end = real(em);
    if (end == null) { let k = em; while (k > sm && real(k) == null) k--; const last = real(k); if (last == null) continue; end = last + 6e4; }
    closes = Math.max(closes, end);
    for (let t = sm; t < em; t += 120) {
      const ms = real(t);
      if (ms == null || ms + 2 * 36e5 > end) continue;
      out.set(ms, Math.floor(t / 60));
    }
  }
  const all = [...out].sort((a, b) => a[0] - b[0]).map(([ms, h]) => ({ ms, h }));
  return hours && hours > 2 ? all.filter((x, i) => i === 0 || x.ms + hours * 36e5 <= closes) : all;
}
/** A clock time in the visitor's language: 24-hour in Russian ("19:05"), "7:05 PM" in English and Spanish. */
export function clockText(h: number, min: number, lang: string = 'en'): string {
  const mm = String(min).padStart(2, '0');
  return lang === 'ru' ? `${h}:${mm}` : `${h % 12 || 12}:${mm}\u00a0${h < 12 ? 'AM' : 'PM'}`; // a no-break space: "10:00 AM" is never torn over two lines
}
/** A day and month in numbers the way each language writes them: "21.12" in Russian, "21/12" in Spanish, "12/21" in English; with `y` the year too. */
export function dayMonth(m: number, d: number, lang: string = 'en', y?: number): string {
  const s = lang === 'ru' ? `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}` : lang === 'es' ? `${d}/${m}` : `${m}/${d}`;
  return y ? `${s}${lang === 'ru' ? '.' : '/'}${y}` : s;
}
type Day = { y: number; m: number; d: number };
/** Does a day say its year? Without one it is read as the nearest such day: "Fri 1/9" in December is the coming January. So
 *  a day of another year says it (not in the two weeks before and after New Year), and so does one more than half a year away. */
function yearSaid(p: Day, n: Day = pacificParts(new Date())): boolean {
  const days = Math.abs(Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(n.y, n.m - 1, n.d)) / 864e5;
  return days > 182 || (p.y !== n.y && days > 14);
}
const yearOf = (p: Day): Intl.DateTimeFormatOptions => (yearSaid(p) ? { year: 'numeric' } : {});
export function slotLabel(iso: string, tr: ((s: string) => string) & { lang?: string } = (s) => s, lang?: string): [string, string] {
  const L = lang ?? tr.lang ?? 'en';
  const t = new Date(iso); const p = pacificParts(t); const n = pacificParts(new Date());
  const dd = Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(n.y, n.m - 1, n.d)) / 864e5);
  const day = dd === 0 ? tr('Today') : dd === 1 ? tr('Tomorrow') : `${tr(WD[p.weekday])} ${dayMonth(p.m, p.d, L, yearSaid(p, n) ? p.y : undefined)}`;
  return [day, clockText(p.h, p.min, L)];
}
/** A visit time inside a sentence ("by 1:00 PM tomorrow"): the clock first, then the day; "today" and "tomorrow" in lower
 *  case, and in Russian and Spanish the weekday too (those languages write it so; English keeps "Tue"). */
export function inlineSlot(iso: string, tr: ((s: string) => string) & { lang?: string } = (s) => s, lang: string = tr.lang ?? 'en'): string {
  return `${slotLabel(iso, tr, lang)[1]} ${inlineDay(iso, tr, lang)}`;
}
/** The same with the day first ("Free today 10:00 AM"), as lists and cards say it. */
export const dayClock = (iso: string, tr: ((s: string) => string) & { lang?: string } = (s) => s, lang: string = tr.lang ?? 'en') => `${inlineDay(iso, tr, lang)} ${slotLabel(iso, tr, lang)[1]}`;
/** The day a company is asked for (/book, `day=`) that holds this moment: 'today', 'tomorrow', else 'week' (the next seven days), or null. */
export function askDay(iso: string, now: Date = new Date()): 'today' | 'tomorrow' | 'week' | null {
  const p = pacificParts(new Date(iso)), n = pacificParts(now); const d = Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(n.y, n.m - 1, n.d)) / 864e5);
  return d === 0 ? 'today' : d === 1 ? 'tomorrow' : d > 1 && d < 7 ? 'week' : null;
}
/** Only the day of it: "today", "Tue 12/22", "вт 22.12", a year ago "Tue 12/30/2025". */
export function inlineDay(iso: string, tr: ((s: string) => string) & { lang?: string } = (s) => s, lang: string = tr.lang ?? 'en'): string {
  const [day] = slotLabel(iso, tr, lang);
  return day === tr('Today') || day === tr('Tomorrow') || lang !== 'en' ? day.charAt(0).toLocaleLowerCase(lang) + day.slice(1) : day;
}
// (Russian writes "25 дек. 2026 г.": without the "г.", or a sentence that ends with a date ends with two dots)
export const noG = (s: string) => s.replace(/\s*г\.$/, '');
export const dateLabel = (iso: string, lang: string = 'en') => noG(new Date(iso).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }));
/** The month of a check, for a short label: "Dec 2026" (Spanish "dic 2026", Russian "декабрь 2026"). */
export const monthLabel = (iso: string, lang: string = 'en') => noG(new Date(iso).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: lang === 'ru' ? 'long' : 'short', year: 'numeric' }));
/** The preferred day as the client meant it when sending: "tomorrow" counts from the day of the request, not from today
 *  (a request sent yesterday for "today" shows yesterday's date, so the office sees the wish has passed). */
export function prefLabel(pref: string | null | undefined, created: string | null | undefined, tr: (s: string, v?: Record<string, string | number>) => string): string {
  if (!pref) return tr('any day');
  if (!created) return tr(pref === 'week' ? 'this week' : pref);
  const c = pacificParts(new Date(created));
  const day = (add: number) => slotLabel(atPacific(c.y, c.m, c.d + add, 12).toISOString(), tr)[0];
  if (pref === 'today') return day(0);
  if (pref === 'tomorrow') return day(1);
  return `${day(0)} – ${day(6)}`;
}
const LOC = (lang: string) => (lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US');
/** Today's date in the Bay Area as YYYY-MM-DD (quotes are valid "until" a Pacific day). */
export function pacificToday(now: Date = new Date()): string {
  const p = pacificParts(now);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
/** A calendar day (YYYY-MM-DD) in words: "December 27, 2026", "27 de diciembre de 2026", "27 декабря 2026". */
export function dayWords(ymd: string, lang: string = 'en'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd); if (!m) return ymd;
  return noG(new Intl.DateTimeFormat(LOC(lang), { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))));
}
/** The Bay Area day of a moment, in words (when a quote was withdrawn or declined). */
export function momentDayWords(iso: string, lang: string = 'en'): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  return noG(new Intl.DateTimeFormat(LOC(lang), { year: 'numeric', month: 'long', day: 'numeric', timeZone: TZ }).format(d));
}
/** A day N months after a YYYY-MM-DD day, kept inside the month: January 31 + 1 month is February 28 (or 29), not March 3. */
export function addMonths(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** When a chat last moved, as people say it: "now", "5 min. ago", "3 hr. ago", "yesterday", a weekday within the week,
 *  then the date (Bay Area days, the reader's language). */
export function chatWhen(iso: string, lang: string = 'en', now: Date = new Date()): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  const rtf = new Intl.RelativeTimeFormat(LOC(lang), { numeric: 'auto', style: 'short' });
  if (mins < 1) return rtf.format(0, 'second');
  if (mins < 60) return rtf.format(-mins, 'minute');
  const today = pacificToday(now); const day = pacificToday(d);
  if (day === today) return rtf.format(-Math.floor(mins / 60), 'hour');
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 864e5);
  if (days === 1) return rtf.format(-1, 'day');
  if (days > 1 && days < 7) return new Intl.DateTimeFormat(LOC(lang), { weekday: 'long', timeZone: TZ }).format(d);
  return dateLabel(iso, lang);
}
/** How long ago something was written, in full words: "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago";
 *  after a week the date says more. The exact time stands in the title of the label (components/Ago). */
export function agoWords(iso: string, lang: string = 'en', now: Date = new Date()): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return lang === 'ru' ? 'только что' : lang === 'es' ? 'ahora mismo' : 'just now';
  const rtf = new Intl.RelativeTimeFormat(LOC(lang), { numeric: 'auto', style: 'long' });
  if (mins < 60) return rtf.format(-mins, 'minute');
  const days = Math.round((Date.parse(`${pacificToday(now)}T00:00:00Z`) - Date.parse(`${pacificToday(d)}T00:00:00Z`)) / 864e5);
  if (days < 1) return rtf.format(-Math.floor(mins / 60), 'hour');
  return days < 7 ? rtf.format(-days, 'day') : dateLabel(iso, lang);
}
/** Clock times of a page look alike: clockText writes "6:54 AM" in Spanish too, while the browser says "6:54 a.m." or
 *  "6:54 a. m.", by its age (and a sentence that ends with it would end with two periods). The space before AM and PM never
 *  breaks: "10:00" and "AM" do not stand in two lines. */
export const amPm = (s: string) => s.replace(/\s([ap])\.\s?m\./g, (_, x: string) => `\u00a0${x.toUpperCase()}M`).replace(/(\d)\s(?=[AP]M\b)/g, '$1\u00a0');
/** The exact moment, for the title of such a label: "Dec 24, 2026, 3:15 PM". */
export const momentText = (iso: string, lang: string = 'en') => amPm(new Date(iso).toLocaleString(LOC(lang), { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }));
/** A moment with its weekday: "Mon, Dec 21, 7:45 PM", "lun, 21 de dic, 7:45 PM", "пн, 21 дек., 19:45" (with its year when it is far away: yearSaid). */
export const stampWords = (d: Date, lang: string = 'en', tz: string = TZ) => amPm(new Intl.DateTimeFormat(LOC(lang), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz,
  ...yearOf(tz === TZ ? pacificParts(d) : { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }) }).format(d));
/** The same without the weekday, for the line under a message: "Dec 21, 7:45 PM". */
export const sentAt = (iso: string, lang: string = 'en') => amPm(new Date(iso).toLocaleString(LOC(lang), { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...yearOf(pacificParts(new Date(iso))) }));
/** Only the clock of a moment: "7:45 PM", "19:45". */
export const momentClock = (iso: string, lang: string = 'en') => { const p = pacificParts(new Date(iso)); return clockText(p.h, p.min, lang); };
/** Today (or another day) in the Bay Area with its weekday, for the pro's Today heading: "Monday, December 21", "lunes, 21 de diciembre",
 *  "понедельник, 21 декабря" (with its year when it is far away: yearSaid). */
export function todayWords(lang: string = 'en', now: Date = new Date()): string {
  return noG(new Intl.DateTimeFormat(LOC(lang), { weekday: 'long', month: 'long', day: 'numeric', timeZone: TZ, ...yearOf(pacificParts(now)) }).format(now));
}

/** A calendar day (YYYY-MM-DD) short, with its weekday: "Wed, Dec 23", "mié, 23 dic", "ср, 23 дек." (with its year when it is far away: yearSaid). */
export function shortDay(ymd: string, lang: string = 'en', weekday: 'short' | 'long' = 'short'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd); if (!m) return ymd;
  return noG(new Intl.DateTimeFormat(LOC(lang), { weekday, month: 'short', day: 'numeric', timeZone: 'UTC', ...yearOf({ y: +m[1], m: +m[2], d: +m[3] }) }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))));
}
/** The Bay Area day n days from today, as YYYY-MM-DD. */
export function pacificDayPlus(n: number, now: Date = new Date()): string {
  const p = pacificParts(now);
  return new Date(Date.UTC(p.y, p.m - 1, p.d + n)).toISOString().slice(0, 10);
}
