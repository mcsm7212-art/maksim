// The working week of a pro: as components/WeekHours sends it (day_N, start_N, end_N for a day that is on), as the database
// keeps it (availability_rules), and how a page that was left open meets hours saved meanwhile. No server code here.
import { failed } from './lost';
import type { supabaseServer } from './supabase/server';

/** Working hours by weekday (0 = Sunday); a day that is off is not in it. */
export type Week = Record<number, { start: string; end: string }>;

const CLOCK = /^\d{2}:\d{2}$/;
/** The days that are on in a form with components/WeekHours. null: a time is missing, or a day ends before it starts. */
export function weekOf(f: FormData): Week | null {
  const out: Week = {};
  for (let d = 0; d < 7; d++) {
    if (!f.get(`day_${d}`)) continue;
    const start = String(f.get(`start_${d}`) ?? ''), end = String(f.get(`end_${d}`) ?? '');
    if (!CLOCK.test(start) || !CLOCK.test(end) || end <= start) return null;
    out[d] = { start, end };
  }
  return out;
}
/** The hours as the database keeps them. */
export const weekFromRows = (rows: { weekday: number; start_time: string; end_time: string }[] | null | undefined): Week =>
  Object.fromEntries((rows ?? []).map((r) => [r.weekday, { start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) }]));
export const sameDay = (a?: { start: string; end: string }, b?: { start: string; end: string }) => (a ? `${a.start}-${a.end}` : '') === (b ? `${b.start}-${b.end}` : '');

/** The week to save from a page that knew `was` as saved: a day touched there as it is there, any other day as it is saved now,
 *  so a page left open in another tab or on another device never puts older hours back. `newer`: a day was changed elsewhere
 *  meanwhile, so that page showed older hours than the site has. `mine`: the days touched there (saveWeek writes only them). */
export function mergeWeek(now: Week, was: Week, saved: Week): { week: Week; newer: boolean; mine: number[] } {
  const week: Week = {}, mine: number[] = []; let newer = false;
  for (let d = 0; d < 7; d++) {
    const touched = !sameDay(now[d], was[d]); const x = touched ? now[d] : saved[d];
    if (x) week[d] = x;
    if (touched) mine.push(d);
    else if (!sameDay(saved[d], was[d])) newer = true;
  }
  return { week, newer, mine };
}
/** Writes the week of the signed-in pro in one step (public.replace_week): all of it, or nothing changes, so older hours never
 *  stay beside the new ones. `only`: the days changed on this page (mergeWeek `mine`); any other day stays as it is in the
 *  database at that moment, so two pages saved in the same second keep both changes. Without it the whole week is written.
 *  null: saved; else why not, in words for the form (two pages that each left the other's day on: no day would be left). */
export async function saveWeek(sb: Awaited<ReturnType<typeof supabaseServer>>, _uid: string, week: Week, only?: number[]): Promise<string | null> {
  const days = Object.entries(week).map(([d, h]) => ({ weekday: Number(d), start_time: h.start, end_time: h.end }));
  const { error } = await sb.rpc('replace_week', { days, ...(only ? { only_days: only } : {}) });
  return !error ? null : error.message.includes('no working day left') ? NO_DAY : failed(error, 'Could not save. Check the connection and try again.');
}
/** Refusals of a week, for every form with working hours. */
export const HOURS_WRONG = 'Check the hours: the end must be after the start.';
export const NO_DAY = 'Choose at least one working day, or pause new jobs instead.';
