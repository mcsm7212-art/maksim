// Who of the team is free for a visit. One count for the list the server draws (lib/office.ts) and for the form in the browser
// (components/AssignForm), which counts again when the office picks another time or another length: the list and the warning under
// it never say two different things. Nothing here talks to the database, which checks the visits and the calendar again on "Save".
import { atPacific, pacificParts } from './time';
import { visitDays, visitEndMs } from './visit-length';
export { visitDays };

/** What is taken of a technician's time: their visits, each with its length (null: nobody said, two hours) and when it was finished,
 *  the busy times of their own calendar in ms, their working hours (Pacific weekday, 0 Sunday, and minutes from midnight; empty:
 *  none set), and how far all this was read: whatever ends after `until` may meet something that is not here. */
export type Taken = {
  visits: { id: string; at: number; hours: number | null; status: string; done?: number | null }[];
  busy: [number, number][];
  hours: { wd: number; s: number; e: number }[];
  until: number;
};

/** Which day of the visit this Pacific day is: 1 is the day it starts, 0 means that the visit is not on that day. */
export function dayOfVisit(start: string | number, h: number | null | undefined, y: number, m: number, d: number): number {
  const p = pacificParts(new Date(start));
  const n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(p.y, p.m - 1, p.d)) / 864e5) + 1;
  return n >= 1 && n <= visitDays(h) ? n : 0;
}

/** A visit under way takes their time from now on, also when it was booked for later that day (they went sooner). */
export const underWay = (status: string) => status === 'on_the_way' || status === 'in_progress';

/** Can they take a visit of `len` hours at `t`? 'free', or why not: another visit, their own calendar, a day off (that day, or one
 *  of the next days of a job of several days) or outside their hours. 'free' also when they set no hours at all: then only the
 *  visits and the calendar count. 'later': nothing stands in the way as far as their time was read, and the visit ends after that,
 *  so the database says it on "Save". `except`: the visit that is being given. */
export type FreeState = 'free' | 'later' | 'visit' | 'calendar' | 'off' | 'offin' | 'hours';
export function freeAt(tech: Taken, t: number, len: number | null | undefined, except?: string): FreeState {
  const end = visitEndMs(t, len), ok = end <= tech.until ? 'free' : 'later';
  if (tech.visits.some((v) => v.id !== except && !['done', 'cancelled'].includes(v.status) && (v.at < end || underWay(v.status)) && t < visitEndMs(v.at, v.hours))) return 'visit';
  if (tech.busy.some(([a, b]) => a < end && t < b)) return 'calendar';
  if (!tech.hours.length) return ok;
  const p = pacificParts(new Date(t)), m = p.h * 60 + p.min, need = (end - t) / 6e4, days = visitDays(len);
  const on = (i: number) => tech.hours.filter((h) => h.wd === (p.weekday + i) % 7);
  const day = on(0);
  if (!day.length) return 'off';
  for (let i = 1; i < days; i++) if (!on(i).length) return 'offin';
  // as the calendar counts it for a client (0104): the visit starts within their hours and ends by the end of that day; one
  // longer than the day starts with it
  const starts = day.some((h) => h.s <= m && m + Math.min(need, 120) <= h.e);
  const ends = days > 1 || m <= Math.min(...day.map((h) => h.s)) || m + need <= Math.max(...day.map((h) => h.e));
  return starts && ends ? ok : 'hours';
}

/** How many visits a technician has on the Pacific day of `t` (not cancelled), leaving out the visit `except`; a job of several
 *  days counts on each of its days, and one that was finished sooner leaves the days after that free (as lib/office dayNo). */
export function visitsOn(tech: Pick<Taken, 'visits'>, t: number, except?: string): number {
  const p = pacificParts(new Date(t));
  const a = atPacific(p.y, p.m, p.d, 0).getTime(), b = atPacific(p.y, p.m, p.d + 1, 0).getTime();
  return tech.visits.filter((v) => v.id !== except && v.status !== 'cancelled'
    && (v.at >= a ? v.at < b : visitDays(v.hours) > 1 && dayOfVisit(v.at, v.hours, p.y, p.m, p.d) > 0 && !(v.status === 'done' && v.done && v.done < a))).length;
}
