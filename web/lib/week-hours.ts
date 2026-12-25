// The working week of a pro: as components/WeekHours sends it (day_N, start_N, end_N for a day that is on), as the database
// keeps it (availability_rules), and how a page that was left open meets hours saved meanwhile. No server code here.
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
 *  meanwhile, so that page showed older hours than the site has. */
export function mergeWeek(now: Week, was: Week, saved: Week): { week: Week; newer: boolean } {
  const week: Week = {}; let newer = false;
  for (let d = 0; d < 7; d++) {
    const mine = !sameDay(now[d], was[d]); const x = mine ? now[d] : saved[d];
    if (x) week[d] = x;
    if (!mine && !sameDay(saved[d], was[d])) newer = true;
  }
  return { week, newer };
}
/** Writes the week. The new rows go in before the old ones go out, so a save that breaks off in the middle never leaves a pro
 *  without working hours. false: the database did not take it (press Save again). */
export async function saveWeek(sb: Awaited<ReturnType<typeof supabaseServer>>, uid: string, week: Week): Promise<boolean> {
  const { data: old, error } = await sb.from('availability_rules').select('id').eq('pro_id', uid); if (error) return false;
  const rows = Object.entries(week).map(([d, h]) => ({ pro_id: uid, weekday: Number(d), start_time: h.start, end_time: h.end }));
  if (rows.length && (await sb.from('availability_rules').insert(rows)).error) return false;
  return !old?.length || !(await sb.from('availability_rules').delete().in('id', old.map((r) => r.id))).error;
}
/** Refusals of a week, for every form with working hours. */
export const HOURS_WRONG = 'Check the hours: the end must be after the start.';
export const NO_DAY = 'Choose at least one working day, or pause new jobs instead.';
