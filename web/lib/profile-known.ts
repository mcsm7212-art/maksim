// What the profile form of a pro knew as saved when it was opened (the hidden field `was`), so a page left open in another tab
// or on another device never puts older prices, hours or texts back over newer ones: only what was changed on that page is
// written. No server code here: the form and the server compare in the same way.
import { areaText, firstArea } from './area';
import { SERVICES, type Trade } from './catalog';
import { parseMoney } from './money';
import { weekFromRows, weekOf, type Week } from './week-hours';

export type Known = {
  /** the fields of the form, each as one text */ text: Record<string, string>;
  /** the chosen catalog jobs with their price ("" = no price) */ svc: Record<string, string>;
  week: Week;
};
/** Skills on a page: the form says how many it takes, and more are refused, never cut off. */
export const MAX_SKILLS = 12;
/** The colour the form shows for the work clothes of a pro who has not picked one. */
export const NO_UNIFORM = '#15151A';

const list = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean).join(', ');
// How a field is compared: "a,b" and "a, b", "5" and "05" are the same answer.
const SAME: Record<string, (v: string) => string> = { years: (v) => String(Number(v) || 0), skills: list, languages: list, uniform: (v) => v.toLowerCase() };
// (a browser sends the line breaks of a text as \r\n)
const same = (k: string, v: string) => (SAME[k] ?? ((x: string) => x))(v.replace(/\r\n?/g, '\n').trim());
const TEXTS = ['name', 'business_name', 'years', 'area', 'languages', 'bio', 'experience', 'skills', 'uniform', 'figure_url', 'service_polygon'];
const price = (v: unknown) => (Number(v) > 0 ? String(Number(v)) : '');
/** A price as the form holds it, read the way people type it ("450,00" is $450): whole dollars, unless it is the very one that was saved
 *  before. One that cannot be read is refused by the server before anything is compared. */
const typed = (v: unknown, was: string | undefined) => { const n = parseMoney(String(v ?? '')), x = n > 0 ? String(n) : ''; return !x || x === was ? x : String(Math.max(1, Math.round(n))); };

/** The form as it is filled in now. A field that is not in the form is not in the answer. */
export function knownFromForm(f: FormData): Known {
  const text: Record<string, string> = { insured: f.get('insured') ? '1' : '' }, was = wasOf(f)?.svc ?? {};
  for (const k of TEXTS) if (f.has(k)) text[k] = same(k, String(f.get(k)));
  // the photo is sent only when another one was chosen here, or when it was taken away
  if (f.get('photo_override') || f.get('photo_removed')) text.photo = String(f.get('photo_override') ?? '');
  return { text, week: weekOf(f) ?? {},
    svc: Object.fromEntries([...f.keys()].filter((k) => k.startsWith('svc_')).map((k) => [k.slice(4), typed(f.get(`price_${k.slice(4)}`), was[k.slice(4)])])) };
}
/* eslint-disable @typescript-eslint/no-explicit-any */
const words = (a: unknown): string => (Array.isArray(a) ? a.flat(9) : []).filter((x): x is string => typeof x === 'string').join(', ');
/** NovaFides has seen the insurance paper: clients read it with its kind (lib/insurance.ts), never without one. */
export const insuranceSeen = (p: any): boolean => Boolean(p.insured && p.insurance_kind);
/** The same from the saved rows (pros, pro_services, availability_rules). */
export function knownFromRows(p: any, svcs: any[] | null | undefined, hours: any[] | null | undefined): Known {
  const mine = new Set(SERVICES.filter((s) => s.trade === (p.trade as Trade)).map((s) => s.id));
  // A profile with only a center and radius opens with a circle. Compare against the shape the form actually shows.
  const map = firstArea(Array.isArray(p.service_polygon) ? p.service_polygon : null,
    p.base_lat == null ? null : Number(p.base_lat), p.base_lng == null ? null : Number(p.base_lng), p.service_radius_mi);
  const raw: Record<string, string> = { name: p.display_name ?? '', business_name: p.business_name ?? '', years: String(p.years_exp ?? 0), area: p.area ?? '', languages: words(p.languages),
    bio: p.bio ?? '', experience: p.experience ?? '', skills: words(p.skills), uniform: p.uniform_color ?? NO_UNIFORM, figure_url: p.figure_url ?? '', service_polygon: areaText(map) };
  // insured: the pro's own word. Once NovaFides has seen the paper (and what kind it is) there is no box for it in the form.
  return { text: { ...Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, same(k, v)])), insured: p.insurance_claimed && !insuranceSeen(p) ? '1' : '', photo: p.photo_url ?? '' },
    svc: Object.fromEntries((svcs ?? []).filter((x) => (x.active || x.needs_approval) && mine.has(x.service_id)).map((x) => [x.service_id, price(x.price)])), week: weekFromRows(hours) };
}
/** The hidden field `was`; null: a page without it (an older one), then the form is compared with what is saved now. */
export function wasOf(f: FormData): Known | null {
  try {
    const w = JSON.parse(String(f.get('was') ?? 'null'));
    return w && typeof w === 'object' ? { text: w.text ?? {}, svc: w.svc ?? {}, week: w.week ?? {} } : null;
  } catch { return null; }
}
/** The jobs to save, as mergeWeek does it for the days: a job touched on this page as it is there, any other as it is saved. */
export function mergeServices(now: Record<string, string>, was: Record<string, string>, saved: Record<string, string>): { svc: Record<string, string>; newer: boolean } {
  const svc: Record<string, string> = {}; let newer = false;
  for (const id of new Set([...Object.keys(now), ...Object.keys(saved), ...Object.keys(was)])) {
    const mine = now[id] !== was[id]; const x = mine ? now[id] : saved[id];
    if (x !== undefined) svc[id] = x;
    if (!mine && saved[id] !== was[id]) newer = true;
  }
  return { svc, newer };
}
