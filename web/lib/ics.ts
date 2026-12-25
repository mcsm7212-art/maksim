// Minimal iCalendar (RFC 5545) reading and writing for calendar sync.
import { atPacific, TZ } from './time';

const unfold = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');

type Prop = { value: string; params: Record<string, string> };
function prop(line: string): [string, Prop] {
  // the value starts at the first colon outside quotes (a quoted parameter may hold one: TZID="(UTC-08:00) Pacific Time")
  let i = -1, q = false;
  for (let k = 0; k < line.length; k++) { const c = line[k]; if (c === '"') q = !q; else if (c === ':' && !q) { i = k; break; } }
  if (i < 0) i = line.indexOf(':');
  const head = line.slice(0, i); const value = line.slice(i + 1);
  const [name, ...ps] = head.match(/(?:[^;"]|"[^"]*")+/g) ?? [head];
  const params: Record<string, string> = {};
  for (const p of ps) { const e = p.indexOf('='); const k = e < 0 ? p : p.slice(0, e); if (k) params[k.toUpperCase()] = (e < 0 ? '' : p.slice(e + 1)).replace(/"/g, ''); }
  return [name.toUpperCase(), { value, params }];
}

// Time zones of event times: an IANA name (America/New_York) as it is, also inside a longer path some apps write
// (/mozilla.org/…/America/New_York); Outlook's Windows names for the common zones; anything else, and times with no zone,
// are read as Bay Area time (the pro's own).
const WINDOWS: Record<string, string> = {
  'pacific standard time': TZ, 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix',
  'central standard time': 'America/Chicago', 'eastern standard time': 'America/New_York', 'us eastern standard time': 'America/Indiana/Indianapolis',
  'alaskan standard time': 'America/Anchorage', 'hawaiian standard time': 'Pacific/Honolulu', 'utc': 'UTC', 'coordinated universal time': 'UTC',
  'gmt standard time': 'Europe/London', 'w. europe standard time': 'Europe/Berlin', 'romance standard time': 'Europe/Paris',
  'central europe standard time': 'Europe/Budapest', 'e. europe standard time': 'Europe/Chisinau', 'russian standard time': 'Europe/Moscow',
  'fle standard time': 'Europe/Kiev', 'israel standard time': 'Asia/Jerusalem', 'china standard time': 'Asia/Shanghai', 'tokyo standard time': 'Asia/Tokyo',
};
const zones = new Map<string, Intl.DateTimeFormat | null>();
function zoneFormat(tz: string): Intl.DateTimeFormat | null {
  if (!zones.has(tz)) {
    let f: Intl.DateTimeFormat | null = null;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }); } catch { f = null; }
    zones.set(tz, f);
  }
  return zones.get(tz)!;
}
// Outlook's display names: "(UTC-08:00) Pacific Time (US & Canada)".
const NAMED: [RegExp, string][] = [[/pacific time/i, TZ], [/arizona/i, 'America/Phoenix'], [/mountain time/i, 'America/Denver'], [/central time/i, 'America/Chicago'],
  [/eastern time/i, 'America/New_York'], [/alaska/i, 'America/Anchorage'], [/hawaii/i, 'Pacific/Honolulu'], [/coordinated universal time|^\(?utc\)?$/i, 'UTC']];
export function zoneOf(tzid?: string): string {
  if (!tzid) return TZ;
  const raw = tzid.trim();
  const win = WINDOWS[raw.toLowerCase()]; if (win) return win;
  if (zoneFormat(raw)) return raw;
  const tail = raw.match(/[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2}$/)?.[0];
  if (tail && zoneFormat(tail)) return tail;
  return NAMED.find(([re]) => re.test(raw))?.[1] ?? TZ;
}
/** The moment of a wall-clock time in a time zone (day may overflow). Bay Area time uses the site's own rule. Seconds are
 *  kept (an event ending at 18:00:30 still covers a visit at 18:00). */
function atZone(tz: string, y: number, m: number, d: number, h: number, min: number, sec = 0): Date {
  if (sec) return new Date(atZone(tz, y, m, d, h, min).getTime() + sec * 1000);
  if (tz === TZ) return atPacific(y, m, d, h, min);
  if (tz === 'UTC') return new Date(Date.UTC(y, m - 1, d, h, min));
  const f = zoneFormat(tz)!;
  const off = (t: number) => { const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t; };
  const want = Date.UTC(y, m - 1, d, h, min);
  const t1 = want - off(want); const t2 = want - off(t1);
  return new Date(off(t2) === off(t1) ? t2 : Math.max(t1, t2));
}

// The clock changes of a zone in a year, by the local day they happen on: the moment the clocks change and the offsets
// before and after it. Found from the offset at each week's start, halving to the minute where it changes; kept per
// zone and year, so a repeat started decades ago looks at its clock changes cheaply.
type Change = { at: number; before: number; after: number };
const changeYears = new Map<string, Map<number, Change>>();
function changesOf(tz: string, y: number): Map<number, Change> {
  const k = `${tz}|${y}`;
  let v = changeYears.get(k);
  if (v) return v;
  v = new Map();
  const f = tz === 'UTC' ? null : zoneFormat(tz);
  if (f) {
    const off = (x: number) => { const p = Object.fromEntries(f.formatToParts(new Date(x)).map((q) => [q.type, q.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - x; };
    for (let a = Date.UTC(y - 1, 11, 25, 12), oa = off(a); a < Date.UTC(y + 1, 0, 8, 12);) {
      const b = a + 7 * 864e5, ob = off(b);
      if (ob !== oa) {
        let lo = a, hi = b; // the offset is oa at lo and ob at hi
        while (hi - lo > 6e4) { const mid = lo + Math.floor((hi - lo) / 12e4) * 6e4; if (off(mid) === oa) lo = mid; else hi = mid; }
        // kept on every local day whose times it skips or repeats: in America/Nuuk the clocks go from 22:59 to midnight,
        // so 23:30 of the day before is the time that is not there (Codex Part 7 review 4)
        const ch = { at: hi, before: oa, after: ob };
        const w0 = hi + Math.min(oa, ob), w1 = hi + Math.max(oa, ob);
        for (let n = Math.floor(w0 / 864e5); n * 864e5 < w1; n++) v.set(n, ch);
      }
      a = b; oa = ob;
    }
  }
  if (changeYears.size > 2000) changeYears.clear();
  changeYears.set(k, v);
  return v;
}
const changeOn = (tz: string, y: number, m: number, d: number): Change | undefined => {
  if (tz === 'UTC') return undefined;
  const n = dayNo(y, m, d);
  return changesOf(tz, ymdOf(n).y).get(n);
};
/** Whether the clocks change that day in the zone (its day is not 24 hours long). */
const clocksChange = (tz: string, y: number, m: number, d: number) => changeOn(tz, y, m, d) !== undefined;
/** A wall-clock time as a moment: null when the clocks skip it that day (spring forward: a repeat then is no repeat and
 *  not counted, as RFC 5545 says); a time that comes twice (fall back) is its first one. Any size of change (30 minutes
 *  on Lord Howe Island too). */
function wallTime(tz: string, y: number, m: number, d: number, h: number, mi: number, se: number): number | null {
  const c = changeOn(tz, y, m, d);
  if (!c) return atZone(tz, y, m, d, h, mi, se).getTime();
  // before the change the time reads with the old offset, from the change on with the new one; between the two (the
  // clocks jumped forward) it is not there
  const w = Date.UTC(y, m - 1, d, h, mi, se);
  if (w < c.at + c.before) return w - c.before;
  if (w >= c.at + c.after) return w - c.after;
  return null;
}

/** A DTSTART/DTEND/EXDATE/RECURRENCE-ID value: UTC (…Z), a time in a zone (TZID) or floating (Bay Area time), or a date. */
type When = { date: Date; allDay: boolean; y: number; m: number; d: number; h: number; mi: number; se: number; tz: string };
function toDate(p: Prop, value: string = p.value): When | null {
  const v = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!v) return null;
  const [, y, mo, d, h, mi, sec, z] = v;
  if (h === undefined || p.params.VALUE === 'DATE') return { date: atPacific(+y, +mo, +d, 0), allDay: true, y: +y, m: +mo, d: +d, h: 0, mi: 0, se: 0, tz: TZ };
  const tz = z ? 'UTC' : zoneOf(p.params.TZID);
  const se = Math.min(59, +sec);
  // as for the repeats, a time that comes twice (the clocks go back) is its first one; a time the clocks skip is read
  // with the offset before the change, as RFC 5545 says (2:30 AM that day is 3:30 AM summer time)
  const t = wallTime(tz, +y, +mo, +d, +h, +mi, se);
  return { date: t === null ? atZone(tz, +y, +mo, +d, +h, +mi, se) : new Date(t), allDay: false, y: +y, m: +mo, d: +d, h: +h, mi: +mi, se, tz };
}
/** DURATION (P1D, PT1H30M, P1W) in ms. */
function duration(v: string): number | null {
  const m = v.match(/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  return m ? ((+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * 24 * 3600 + +(m[3] ?? 0) * 3600 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0)) * 1000 : null;
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
// Calendar days as whole numbers (days since 1970-01-01), so repeats are counted without time zones.
const dayNo = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / 864e5);
const ymdOf = (n: number) => { const x = new Date(n * 864e5); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
const weekdayOf = (n: number) => (((n + 4) % 7) + 7) % 7;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The days of one month a MONTHLY or YEARLY rule picks (BYMONTHDAY, BYDAY with or without 1st/2nd/last); BYSETPOS
 *  is applied by the caller, over the whole period at each time of day. */
const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
function monthDays(y: number, m: number, r: Record<string, string>, startDay: number): number[] {
  const len = daysIn(y, m); const first = dayNo(y, m, 1);
  let days: number[] = [];
  const md = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number).filter((v) => v && Math.abs(v) <= 31).map((v) => (v > 0 ? v : len + v + 1)).filter((v) => v >= 1 && v <= len) : null;
  const bd = r.BYDAY ? r.BYDAY.split(',').map((t) => t.match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/)).filter(Boolean).map((t) => ({ n: t![1] ? +t![1] : 0, wd: DAYS.indexOf(t![2]) })) : null;
  if (bd?.length) {
    for (const { n, wd } of bd) {
      const all: number[] = [];
      for (let d = 1; d <= len; d++) if (weekdayOf(first + d - 1) === wd) all.push(d);
      if (!n) days.push(...all); else { const pick = n > 0 ? all[n - 1] : all[all.length + n]; if (pick) days.push(pick); }
    }
    if (md) days = days.filter((d) => md.includes(d));
  } else days = md ?? (startDay <= len ? [startDay] : []);
  days = [...new Set(days)].sort((a, b) => a - b);
  return days.map((d) => first + d - 1);
}

/** Busy ranges between `from` and `to`. Single events and repeats (DAILY, WEEKLY, MONTHLY, YEARLY with INTERVAL, COUNT,
 *  UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST, BYHOUR/BYMINUTE/BYSECOND), however long ago they started; EXDATE, RDATE, and changed or
 *  cancelled single times of a repeat (RECURRENCE-ID); times in any time zone. Free (TRANSPARENT) and cancelled
 *  events are left out. */
export function busyRanges(ics: string, from: Date, to: Date): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  const events: Record<string, Prop[]>[] = [];
  let ev: Record<string, Prop[]> | null = null; let depth = 0;
  for (const line of unfold(ics)) {
    if (line === 'BEGIN:VEVENT') { ev = {}; depth = 0; continue; }
    if (!ev) continue;
    if (line === 'END:VEVENT') { events.push(ev); ev = null; continue; }
    // alarms and other parts inside the event are not the event's own times
    if (line.startsWith('BEGIN:')) { depth++; continue; }
    if (line.startsWith('END:')) { depth = Math.max(0, depth - 1); continue; }
    if (!depth && line.includes(':')) { const [n, p] = prop(line); (ev[n] ??= []).push(p); }
  }
  // A changed or cancelled single time of a repeat comes as its own event (RECURRENCE-ID): the repeat leaves it out.
  const moved = new Map<string, Set<number>>();
  for (const e of events) {
    const uid = e.UID?.[0]?.value; const rid = e['RECURRENCE-ID']?.[0];
    const t = rid ? toDate(rid)?.date.getTime() : undefined;
    if (uid && t !== undefined) { if (!moved.has(uid)) moved.set(uid, new Set()); moved.get(uid)!.add(t); }
  }
  const F = from.getTime(), T = to.getTime();
  for (const e of events) {
    if ((e.STATUS?.[0]?.value ?? '').toUpperCase() === 'CANCELLED') continue;
    if ((e.TRANSP?.[0]?.value ?? '').toUpperCase() === 'TRANSPARENT') continue; // marked "free"
    // a NovaFides visit the pro added to this calendar takes its time on NovaFides itself, and gives it back when it is
    // cancelled or moved: the copy in the calendar must not go on holding it
    if (/@novafides$/i.test((e.UID?.[0]?.value ?? '').trim())) continue;
    const s = e.DTSTART?.[0] && toDate(e.DTSTART[0]); if (!s) continue;
    const en = e.DTEND?.[0] && toDate(e.DTEND[0]);
    const dur = e.DURATION?.[0] ? duration(e.DURATION[0].value) : null;
    const len = en ? en.date.getTime() - s.date.getTime() : dur ?? (s.allDay ? 864e5 : 36e5);
    // any length: a three-week vacation as one event is busy too (the sync clips it to its window, busyBlocks cuts it
    // into the 14-day pieces the database takes; Codex Part 7 review 4)
    if (len <= 0) continue;
    const skip = new Set<number>(moved.get(e.UID?.[0]?.value ?? '') && !e['RECURRENCE-ID'] ? moved.get(e.UID![0].value)! : []);
    const skipDays = new Set<number>(); // a date-only EXDATE on a repeat with a time leaves out that whole day
    for (const p of e.EXDATE ?? []) for (const v of p.value.split(',')) {
      const w = toDate(p, v); if (!w) continue;
      if (w.allDay && !s.allDay) skipDays.add(dayNo(w.y, w.m, w.d)); else skip.add(w.date.getTime());
    }
    const push = (t: number, day?: number) => {
      if (skip.has(t) || (day !== undefined && skipDays.has(day)) || t + len <= F || t >= T) return;
      // a list cut short would show the last days free: a calendar this full is refused instead (the old busy times stay)
      if (out.length >= 20000) throw new Error('too many busy times');
      out.push({ start: new Date(t), end: new Date(t + len) });
    };
    for (const p of e.RDATE ?? []) for (const v of p.value.split(',')) { const w = toDate(p, v); if (w) push(w.date.getTime()); }
    const rule = e.RRULE?.[0]?.value;
    if (!rule || e['RECURRENCE-ID']) { push(s.date.getTime()); continue; }
    const r: Record<string, string> = Object.fromEntries(rule.toUpperCase().split(';').map((kv) => kv.split('=')).filter((kv) => kv.length === 2));
    // other repeats (hourly, by week number or day of the year): the first time only
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ) || r.BYWEEKNO || r.BYYEARDAY) { push(s.date.getTime()); continue; }
    // the times of day each repeat day gives: BYHOUR / BYMINUTE / BYSECOND, else the start's own time ("every day at 5 PM"
    // often comes as DAILY;BYHOUR=17); a list in one of them is several times a day, each one counted on its own
    const list = (v: string | undefined, hi: number) => (v ? [...new Set(v.split(',').map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= hi))].sort((a, b) => a - b) : null);
    const hs = s.allDay ? [0] : list(r.BYHOUR, 23) ?? [s.h], mis = s.allDay ? [0] : list(r.BYMINUTE, 59) ?? [s.mi], ses = s.allDay ? [0] : list(r.BYSECOND, 59) ?? [s.se];
    // more than 48 times a day (or none): the first time only, checked before the list is made
    if (!hs.length || !mis.length || !ses.length || hs.length * mis.length * ses.length > 48) { push(s.date.getTime()); continue; }
    type Time = [number, number, number];
    const times: Time[] = [];
    for (const h of hs) for (const mi of mis) for (const se of ses) times.push([h, mi, se]);
    const startSec = s.h * 3600 + s.mi * 60 + s.se;
    const interval = Math.max(1, Math.min(1000, Number(r.INTERVAL) || 1));
    const count = Number(r.COUNT) > 0 ? Number(r.COUNT) : Infinity;
    let until = Infinity;
    if (r.UNTIL) { const u = toDate({ value: r.UNTIL, params: {} }); if (u) until = u.allDay ? atZone(s.tz, u.y, u.m, u.d, 23, 59, 59).getTime() : r.UNTIL.endsWith('Z') ? u.date.getTime() : atZone(s.tz, u.y, u.m, u.d, u.h, u.mi, u.se).getTime(); }
    const months = r.BYMONTH ? [...new Set(r.BYMONTH.split(',').map(Number).filter((m) => m >= 1 && m <= 12))].sort((a, b) => a - b) : null;
    const wds = r.BYDAY ? r.BYDAY.split(',').map((t) => DAYS.indexOf(t.slice(-2))).filter((d) => d >= 0) : null;
    const mdays = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number).filter((v) => Number.isInteger(v) && v !== 0 && Math.abs(v) <= 31) : null;
    const start = dayNo(s.y, s.m, s.d);
    // The last day whose time could still fall in the window (a day ahead for time zones), in the event's own days.
    const lastDay = Math.floor(T / 864e5) + 2;
    const untilDay = until === Infinity ? Infinity : Math.floor(until / 864e5) + 2;
    const firstUseful = Math.floor((F - len) / 864e5) - 2; // days before this cannot reach the window
    const at = (n: number, h: number, mi: number, se: number): number | null => {
      // the start itself is always the first time, as written
      if (n === start && h === s.h && mi === s.mi && se === s.se) return s.date.getTime();
      const q = ymdOf(n); return s.allDay ? atPacific(q.y, q.m, q.d, 0).getTime() : wallTime(s.tz, q.y, q.m, q.d, h, mi, se);
    };
    // The times of a day that are there: on a day the clocks change in the event's zone, a time they skip is none.
    const real = (day: number, ts: Time[]): Time[] => {
      if (s.allDay || s.tz === 'UTC') return ts;
      const q = ymdOf(day);
      return clocksChange(s.tz, q.y, q.m, q.d) ? ts.filter(([h, mi, se]) => at(day, h, mi, se) !== null) : ts;
    };
    // BYSETPOS picks from all the times a period has (its days, each at each time of day there is), in order
    const pos = r.BYSETPOS ? r.BYSETPOS.split(',').map(Number).filter((p) => Number.isInteger(p) && p !== 0) : [];
    const setPos = <X,>(xs: X[]): X[] => (!pos.length ? xs : [...new Set(pos.map((p) => (p > 0 ? p - 1 : xs.length + p)).filter((i) => i >= 0 && i < xs.length))].sort((a, b) => a - b).map((i) => xs[i]));
    const pairs = (days: number[]) => setPos(days.flatMap((day) => real(day, times).map((tm): [number, Time] => [day, tm])));
    let n = 0; let done = false;
    // Each time the rule gives, in order. A day long before the window is only counted (COUNT), all its times at once,
    // without moments; with no COUNT the periods before the window are passed over. So a repeat started years ago costs
    // little.
    const take = (day: number, ts: Time[] = times) => {
      if (day < start || done) return;
      if (day > lastDay) { done = true; return; }
      const old = day < firstUseful;
      if (old && day !== start) { if (count !== Infinity) { n += real(day, ts).length; if (n >= count) done = true; } return; }
      for (const [h, mi, se] of ts) {
        if (n >= count) { done = true; return; }
        // on the first day, times before the start are not repeats
        if (day === start && h * 3600 + mi * 60 + se < startSec) continue;
        const t = at(day, h, mi, se);
        if (t === null) continue; // the clocks skip it that day: no repeat, not counted
        n++;
        if (old) continue;
        if (t > until) { done = true; return; }
        push(t, day);
      }
    };
    const ahead = count === Infinity; // nothing to count: start at the first period that can reach the window
    if (r.FREQ === 'DAILY') {
      for (let i = 0, day = start + (ahead ? Math.max(0, Math.floor((firstUseful - start) / interval)) : 0) * interval; i < 60000 && !done; i++, day += interval) {
        if (day > lastDay || day > untilDay) break;
        const q = ymdOf(day);
        if (months && !months.includes(q.m)) continue;
        if (wds && !wds.includes(weekdayOf(day))) continue;
        if (mdays) { const ml = daysIn(q.y, q.m); if (!mdays.some((v) => (v > 0 ? v : ml + v + 1) === q.d)) continue; }
        take(day, pos.length ? setPos(real(day, times)) : times);
      }
    } else if (r.FREQ === 'WEEKLY') {
      const wkst = Math.max(0, DAYS.indexOf(r.WKST ?? 'MO'));
      const week0 = start - ((weekdayOf(start) - wkst + 7) % 7);
      const picks = (wds?.length ? wds : [weekdayOf(start)]).map((wd) => (wd - wkst + 7) % 7).sort((a, b) => a - b);
      const w0 = ahead ? Math.max(0, Math.floor((firstUseful - week0) / (7 * interval))) * interval : 0;
      for (let w = w0; w < w0 + 10000 && !done; w += interval) {
        const wk = week0 + w * 7;
        if (wk > lastDay || wk > untilDay) break;
        const days = picks.map((off) => wk + off).filter((day) => !months || months.includes(ymdOf(day).m));
        if (pos.length) { for (const [day, tm] of pairs(days)) { take(day, [tm]); if (done) break; } }
        else for (const day of days) { take(day); if (done) break; }
      }
    } else {
      const yearly = r.FREQ === 'YEARLY';
      // a yearly rule without months or days repeats the start's date. With BYDAY and no BYMONTH it is read only together
      // with BYMONTHDAY and plain weekdays ("every Friday the 13th": those days of every month on those weekdays, Codex
      // Part 7 review 5); weekdays counted over the year ("the 20th Monday") are not read
      const plainDays = !!r.BYDAY && r.BYDAY.split(',').every((t) => /^(SU|MO|TU|WE|TH|FR|SA)$/.test(t));
      if (yearly && r.BYDAY && !months && !(mdays && plainDays)) { take(start); continue; }
      const fu = ymdOf(Math.max(firstUseful, start));
      const span = yearly ? fu.y - s.y : (fu.y - s.y) * 12 + fu.m - s.m; // periods from the start to the window
      const k0 = ahead ? Math.max(0, Math.floor(span / interval)) * interval : 0;
      for (let k = k0; k < k0 + (yearly ? 400 : 2400) && !done; k += interval) {
        const y = yearly ? s.y + k : s.y + Math.floor((s.m - 1 + k) / 12);
        const pm = ((s.m - 1 + k) % 12) + 1; // a monthly rule's month
        const first = yearly ? dayNo(y, 1, 1) : dayNo(y, pm, 1);
        if (first > lastDay || first > untilDay) break;
        if (!yearly && months && !months.includes(pm)) continue;
        // the days of the period (of every chosen month, for a yearly rule): BYSETPOS picks among all of them. A yearly
        // rule with BYMONTHDAY and no BYMONTH takes those days of every month (RFC 5545); with neither, the start's date.
        const days = (yearly ? months ?? (mdays ? ALL_MONTHS : [s.m]) : [pm]).flatMap((m) => monthDays(y, m, r, s.d));
        if (pos.length) { for (const [day, tm] of pairs(days)) { take(day, [tm]); if (done) break; } }
        else for (const day of days) { take(day); if (done) break; }
      }
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Busy ranges as the blocks to save: overlapping and touching ones joined (a day of back-to-back events is one block),
 *  and a block longer than `max` (the database takes one of 14 days at most) cut into pieces no longer than that, so two
 *  events of 10 days in a row are saved, not refused (Codex Part 7 review 3). */
export function busyBlocks(rs: { start: Date; end: Date }[], max = 14 * 864e5): { start: Date; end: Date }[] {
  const joined: { s: number; e: number }[] = [];
  for (const r of [...rs].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    const last = joined[joined.length - 1]; const s = r.start.getTime(), e = r.end.getTime();
    if (last && s <= last.e) { if (e > last.e) last.e = e; } else joined.push({ s, e });
  }
  const out: { start: Date; end: Date }[] = [];
  for (const b of joined) for (let s = b.s; s < b.e; s += max) out.push({ start: new Date(s), end: new Date(Math.min(b.e, s + max)) });
  return out;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n?|\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Folds long lines at 75 octets as RFC 5545 requires: counted in bytes (a Russian letter takes two) and never inside a sign. */
const fold = (line: string) => {
  const rows: string[] = []; let row = '', size = 0;
  for (const c of line) {
    const n = new TextEncoder().encode(c).length;
    if (size + n > 74) { rows.push(row); row = ''; size = 0; }
    row += c; size += n;
  }
  return [...rows, row].join('\r\n ');
};

export function buildFeed(name: string, events: { uid: string; start: Date; end: Date; summary: string; location?: string; description?: string; status?: 'CONFIRMED' | 'TENTATIVE' }[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NovaFides//Marketplace//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`, 'X-PUBLISHED-TTL:PT15M', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M'];
  const now = stamp(new Date());
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@novafides`, `DTSTAMP:${now}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`, `SUMMARY:${esc(e.summary)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    lines.push(`STATUS:${e.status ?? 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
