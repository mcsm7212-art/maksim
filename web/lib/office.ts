import { visitUnclosed } from './orders';
import 'server-only';
import { atPacific, inlineSlot, pacificParts, pacificToday, prefLabel, shortDay } from './time';
import { FORMS, nForm, type Lang, type T } from './i18n-base';
import { acceptingNow } from './data';
import { miles, placeOf } from './geo';
import type { supabaseServer } from './supabase/server';
import { phoneOfNotes } from '@/lib/today-offline';

/* eslint-disable @typescript-eslint/no-explicit-any */
type SB = Awaited<ReturnType<typeof supabaseServer>>;
/** A visit holds two hours (the database's visit_range). */
export const VISIT_MS = 2 * 36e5;
const MIN = 6e4;

/** A technician as the office plans with them: hours, booked visits, calendar blocks and where they work from. */
export type PlanTech = {
  id: string; name: string; slug: string; status: string;
  /** on the company's team now (a technician who left keeps the visits that were under way) */
  onTeam: boolean;
  /** they stopped taking new jobs and have not come back yet (the day they come back, when they named one): clients cannot
   *  book them, the office still may give them a visit */
  paused: boolean; pausedUntil: string | null;
  online: boolean; onlineArea: string | null; onlineLive: boolean;
  point: { lat: number; lng: number } | null;
  /** where the point comes from: the phone's live place now, the area they went online in, their base, or their typed area */
  pointKind: 'live' | 'online' | 'base' | 'area' | null;
  services: string[];
  /** working hours: Pacific weekday (0 Sunday) and minutes from midnight */
  hours: { wd: number; s: number; e: number }[];
  /** the technician's visits (any of the company's, not cancelled) and the busy times of their own calendar, in ms */
  visits: { id: string; at: number; status: string }[];
  busy: [number, number][];
};

const toMin = (hm: string) => { const [h, m] = String(hm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/** Whether clients can ask this company for a visit now: a checked technician of its team takes new jobs. The company page, the
 *  booking form and the chats with the office follow the same rule; with nobody bookable a client can still write to the office. */
export async function officeBookable(sb: SB, companyId: string): Promise<boolean> {
  const { data } = await sb.from('pros').select('id').eq('company_id', companyId).eq('status', 'verified').eq('is_demo', false).or(acceptingNow()).limit(1);
  return Boolean(data?.length);
}

/** Whether a pro stopped taking new jobs, and the day they come back when they named one (the rule of acceptingNow, for a row
 *  that is read already). */
export const pauseOf = (p: { accepting?: boolean | null; paused_until?: string | null }): { paused: boolean; pausedUntil: string | null } =>
  p.accepting !== false || Boolean(p.paused_until && p.paused_until <= pacificToday()) ? { paused: false, pausedUntil: null } : { paused: true, pausedUntil: p.paused_until ?? null };
/** The same in words for the office: "not taking new jobs", "not taking new jobs until Dec 30". */
export const pauseWords = (p: { pausedUntil: string | null }, tr: T): string => (p.pausedUntil ? tr('not taking new jobs until {date}', { date: shortDay(p.pausedUntil, tr.lang) }) : tr('not taking new jobs'));

/** All rows of a read, page by page: the API gives at most 1000 rows a call, so a long read would be cut without a word
 *  (a busy team's visits over a few weeks). At most 10 pages. A first page that fails gives nothing, as a single read
 *  would; a later page that fails stops with an error, so a sum of only the first pages never shows as the whole. */
export async function allRows<R>(page: (a: number, b: number) => PromiseLike<{ data: R[] | null; error?: unknown }>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await page(i * 1000, i * 1000 + 999);
    if (error && i > 0) throw new Error('Could not read every row. Reload the page.');
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** The company's technicians (and anyone else on the given visits, such as a technician who left during a visit) with
 *  what the office needs to plan from `from` to `to`. Read with the office's own rights, plus the busy times every
 *  page of the site already shows for a pro (pros_busy_ranges: times only, for the next 15 days): a technician's own
 *  visits from outside the company count as busy too. */
export async function teamPlan(sb: SB, coId: string, from: Date, to: Date, extraIds: string[] = []): Promise<PlanTech[]> {
  const extra = [...new Set(extraIds.filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  const { data: pros } = await sb.from('pros')
    .select('id, display_name, slug, status, company_id, accepting, paused_until, online_until, online_area, online_live, online_lat, online_lng, base_lat, base_lng, area, pro_services(service_id, active), availability_rules(weekday, start_time, end_time)')
    .or(`company_id.eq.${coId}${extra.length ? `,id.in.(${extra.join(',')})` : ''}`).order('display_name');
  const list = (pros ?? []) as any[];
  const ids = list.map((p) => p.id);
  if (!ids.length) return [];
  const span0 = new Date(from.getTime() - VISIT_MS).toISOString(), span1 = to.toISOString();
  const [vs, bz, { data: other }] = await Promise.all([
    allRows<any>((a, b) => sb.from('bookings').select('id, pro_id, starts_at, status').in('pro_id', ids).not('status', 'in', '(cancelled)')
      .gte('starts_at', span0).lt('starts_at', span1).order('starts_at').order('id').range(a, b)),
    allRows<any>((a, b) => sb.from('pro_busy').select('pro_id, starts_at, ends_at').in('pro_id', ids).lt('starts_at', span1).gt('ends_at', from.toISOString())
      .order('starts_at').order('pro_id').range(a, b)),
    sb.rpc('pros_busy_ranges', { p_ids: ids }),
  ]);
  // busy times the office cannot read itself (the technician's own visits outside the company): any range that is not
  // one of the visits or calendar times read above
  const otherOf = new Map<string, [number, number][]>(((other ?? []) as { pro_id: string; ranges: [string, string][] }[]).map((r) => [r.pro_id,
    (r.ranges ?? []).map(([a, b]) => [new Date(a).getTime(), new Date(b).getTime()] as [number, number])]));
  const now = Date.now();
  return list.map((p): PlanTech => {
    const online = Boolean(p.online_until && new Date(p.online_until).getTime() > now);
    const spot = online && p.online_lat != null && p.online_lng != null ? { lat: Number(p.online_lat), lng: Number(p.online_lng) } : null;
    const base = p.base_lat != null && p.base_lng != null ? { lat: Number(p.base_lat), lng: Number(p.base_lng) } : null;
    const typed = placeOf(online ? p.online_area : null) ?? placeOf(p.area);
    const own = vs.filter((b) => b.pro_id === p.id && b.starts_at);
    const cal = bz.filter((b) => b.pro_id === p.id).map((b) => [new Date(b.starts_at).getTime(), new Date(b.ends_at).getTime()] as [number, number]);
    return {
      id: p.id, name: p.display_name, slug: p.slug, status: p.status, onTeam: p.company_id === coId, ...pauseOf(p),
      online, onlineArea: online ? p.online_area ?? null : null, onlineLive: Boolean(p.online_live),
      point: spot ?? base ?? (typed ? { lat: typed.lat, lng: typed.lng } : null),
      pointKind: spot ? (p.online_live ? 'live' : 'online') : base ? 'base' : typed ? 'area' : null,
      // only the services they do now (one turned off keeps its row and job count)
      services: ((p.pro_services ?? []) as any[]).filter((x) => x.active !== false).map((x) => x.service_id),
      hours: ((p.availability_rules ?? []) as any[]).map((a) => ({ wd: a.weekday, s: toMin(a.start_time), e: toMin(a.end_time) })),
      visits: own.map((b) => ({ id: b.id, at: new Date(b.starts_at).getTime(), status: b.status })),
      busy: [...cal, ...(otherOf.get(p.id) ?? []).filter(([a, b]) => !own.some((v) => new Date(v.starts_at).getTime() === a)
        && !cal.some(([x, y]) => x === a && y === b))],
    };
  });
}

/** Can this technician take a two-hour visit at `t`? 'free', or why not: another visit, their own calendar, a day off
 *  or outside their hours ('free' also when they set no hours at all: then only visits and the calendar count). */
export type FreeState = 'free' | 'visit' | 'calendar' | 'off' | 'hours';
export function freeAt(tech: PlanTech, t: number, except?: string): FreeState {
  if (tech.visits.some((v) => v.id !== except && !['done', 'cancelled'].includes(v.status) && v.at < t + VISIT_MS && t < v.at + VISIT_MS)) return 'visit';
  if (tech.busy.some(([a, b]) => a < t + VISIT_MS && t < b)) return 'calendar';
  if (!tech.hours.length) return 'free';
  const p = pacificParts(new Date(t));
  const day = tech.hours.filter((h) => h.wd === p.weekday);
  if (!day.length) return 'off';
  const m = p.h * 60 + p.min;
  return day.some((h) => h.s <= m && m + 120 <= h.e) ? 'free' : 'hours';
}

/** The visits a technician has on one Pacific day (not cancelled), leaving out the visit `except`. */
export function visitsOn(tech: PlanTech, y: number, m: number, d: number, except?: string): number {
  const a = atPacific(y, m, d, 0).getTime(), b = atPacific(y, m, d + 1, 0).getTime();
  return tech.visits.filter((v) => v.id !== except && v.at >= a && v.at < b && v.status !== 'cancelled').length;
}

/** A technician's day: 'off' (no hours that weekday), 'unknown' (no hours set at all), or the free windows of an hour
 *  or more between visits and calendar blocks within their hours, from now on (today's past hours are not free time). */
export function dayWindows(tech: PlanTech, y: number, m: number, d: number, now: number = Date.now()): { state: 'off' | 'unknown' | 'open'; free: [number, number][]; blocked: boolean } {
  const wd = pacificParts(atPacific(y, m, d, 12)).weekday;
  const dayA = atPacific(y, m, d, 0).getTime(), dayB = atPacific(y, m, d + 1, 0).getTime();
  const blocked = tech.busy.some(([a, b]) => a < dayB && dayA < b);
  if (!tech.hours.length) return { state: 'unknown', free: [], blocked };
  const rules = tech.hours.filter((h) => h.wd === wd).sort((a, b) => a.s - b.s);
  if (!rules.length) return { state: 'off', free: [], blocked };
  const taken: [number, number][] = [
    ...tech.visits.filter((v) => v.status !== 'cancelled').map((v) => [v.at, v.at + VISIT_MS] as [number, number]),
    ...tech.busy,
  ].filter(([a, b]) => a < dayB && dayA < b).sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  for (const r of rules) {
    let cur = Math.max(atPacific(y, m, d, 0, r.s).getTime(), Math.ceil(now / (15 * MIN)) * 15 * MIN);
    const end = atPacific(y, m, d, 0, r.e).getTime();
    for (const [a, b] of taken) {
      if (b <= cur || a >= end) continue;
      if (a - cur >= 60 * MIN) free.push([cur, a]);
      cur = Math.max(cur, b);
    }
    if (end - cur >= 60 * MIN) free.push([cur, end]);
  }
  return { state: 'open', free, blocked };
}

/** Miles from where the technician works (where they are online now, else their base or area) to the job's area, by
 *  the ZIP code or city in its address. Free: no map service. */
export function milesTo(tech: PlanTech, address: string | null | undefined): number | null {
  const job = placeOf(address ?? '');
  return job && tech.point ? Math.max(1, Math.round(miles(tech.point, job))) : null;
}

/** Is the visit late? Its time passed 10 minutes ago and nobody set off, or the arrival time the technician gave is later
 *  than the visit time, or that arrival time passed 10 minutes ago with the work not started. */
export function lateness(b: { status: string; starts_at: string | null; eta_at?: string | null }, now = Date.now()): 'not_set_off' | 'eta_late' | 'overdue' | null {
  // (a visit of a past day is not late any more: nobody closed it, and the pages ask how it went)
  if (!b.starts_at || visitUnclosed(b)) return null;
  const at = new Date(b.starts_at).getTime(), eta = b.eta_at ? new Date(b.eta_at).getTime() : null;
  if (b.status === 'confirmed' && at <= now - 10 * MIN) return 'not_set_off';
  if (b.status === 'on_the_way' && eta != null && eta < now - 10 * MIN) return 'overdue';
  if (b.status === 'on_the_way' && eta != null && eta > at + 10 * MIN) return 'eta_late';
  return null;
}

/** The technicians the office can give a visit to, each as one line ("Theo · free then · 1 visit that day · does this
 *  job · 4 mi · online") with what the form's warning needs; free and suitable ones first, those who stopped taking new jobs
 *  after them (the office may still choose them). The technician on the visit stays on the list only when a new time can be set
 *  (`keep`), also one whom NovaFides has not checked: the client chose them, so the database lets the office move that visit. */
export function assignOptions(techs: PlanTech[], b: { id: string; starts_at: string | null; service_id: string | null; address: string | null; pro_id: string | null },
  tr: T, keep: boolean) {
  const at = b.starts_at ? new Date(b.starts_at).getTime() : null;
  const p = at != null ? pacificParts(new Date(at)) : null;
  const STATE: Record<FreeState, string> = { free: 'free then', visit: 'has a visit then', calendar: 'busy in their calendar then', off: 'day off', hours: 'outside their hours' };
  const rows = techs.filter((t) => t.onTeam && (t.id === b.pro_id ? keep && t.status !== 'suspended' : t.status === 'verified')).map((t) => {
    const st = at != null ? freeAt(t, at, b.id) : null;
    const n = p ? visitsOn(t, p.y, p.m, p.d, b.id) : null;
    const fits = Boolean(b.service_id) && t.services.includes(b.service_id as string);
    const mi = milesTo(t, b.address);
    const bits = [t.name, t.id === b.pro_id ? tr('on this visit now') : '', t.paused ? pauseWords(t, tr) : '', st ? tr(STATE[st]) : '',
      n != null ? (n === 0 ? tr('no other visits that day') : n === 1 ? tr('1 other visit that day') : tr('{n} other visits that day', { n })) : '',
      fits ? tr('does this job') : '', mi != null ? nForm(mi, tr.lang ?? 'en', FORMS.miles) : '', t.online ? tr('online') : ''].filter(Boolean);
    return { t, st, n, fits, mi, opt: {
      id: t.id, label: bits.join(' · '), paused: t.paused,
      visits: t.visits.filter((v) => v.id !== b.id && !['done', 'cancelled'].includes(v.status)).map((v) => [v.at, v.at + VISIT_MS] as [number, number]),
      busy: t.busy, hours: t.hours } };
  });
  rows.sort((x, y) => Number(y.st === 'free') - Number(x.st === 'free') || Number(x.t.paused) - Number(y.t.paused) || Number(y.fits) - Number(x.fits)
    || (x.n ?? 0) - (y.n ?? 0) || (x.mi ?? 999) - (y.mi ?? 999) || x.t.name.localeCompare(y.t.name));
  return rows.map((r) => r.opt);
}

/** Beside that list: who of the team is not in it and why, and what an empty list means. A person missing from the list without
 *  a word looks like a mistake of the site. */
export function assignNotes(techs: PlanTech[], b: { pro_id: string | null }, tr: T): { out: string[]; none: string } {
  const names = (status: string) => techs.filter((t) => t.onTeam && t.id !== b.pro_id && t.status === status).map((t) => t.name).join(', ');
  const wait = names('pending'), no = names('suspended');
  return {
    out: [wait && tr('Not in the list: {names}. The office can give them visits after NovaFides has checked their ID.', { names: wait }),
      no && tr('Not in the list: {names}. NovaFides did not approve their page, so they take no visits.', { names: no })].filter(Boolean),
    none: tr(techs.some((t) => t.onTeam && t.status === 'verified') ? 'Your team has no other checked technician.' : 'Your team has no checked technician yet.'),
  };
}

/** The words of the assign form's warnings and of its ready times ({name}: the technician picked). */
export const assignWords = (tr: T) => ({ visit: tr('{name} already has a visit at that time.'), calendar: tr('{name} is busy at that time in their own calendar.'), off: tr('{name} does not work that day.'),
  hours: tr('That time is outside the hours of {name}.'), paused: tr('{name} is not taking new jobs now. You can still give them this visit: call them first.'), pick: tr('Ready times'), team: tr('Open Team') });

/** Why clients can book nobody of a checked company (officeBookable said no), for its office: nobody joined, nobody is checked, or
 *  everybody stopped taking new jobs. */
export const whyNobody = (techs: PlanTech[]): string => { const team = techs.filter((t) => t.onTeam && t.status !== 'suspended');
  return !team.length ? 'Nobody can book you yet: invite a technician' : team.some((t) => t.status === 'verified') ? 'Nobody can book you now: your technicians are not taking new jobs' : 'Nobody can book you yet: NovaFides has not checked your technicians'; };

/** The day the client would like, counted from the day they asked (yesterday's "today" is a date by now), with the time they
 *  asked; a day that is over says so: the office agrees on another one. */
export function wishedDay(b: { day_pref?: string | null; created_at: string }, tr: T, lang: Lang): string {
  const day = prefLabel(b.day_pref, b.created_at, tr);
  if (!b.day_pref) return day;
  const c = pacificParts(new Date(b.created_at));
  const over = Date.now() >= atPacific(c.y, c.m, c.d + (b.day_pref === 'today' ? 1 : b.day_pref === 'tomorrow' ? 2 : 7), 0).getTime();
  return tr(over ? '{day} (asked at {t}): that day is over' : '{day} (asked at {t})', { day, t: inlineSlot(b.created_at, tr, lang) });
}

/** Ready arrival times for the office's time field: the next round hours today (from an hour ahead) and tomorrow's
 *  usual starts, as datetime-local values in Bay Area time with their words ("Today 3:00 PM"). */
export function quickSlots(tr: (s: string) => string, label: (iso: string) => string): { label: string; value: string }[] {
  const now = Date.now(), n = pacificParts(new Date(now));
  const pad = (x: number) => String(x).padStart(2, '0');
  const out: { label: string; value: string }[] = [];
  const add = (d: number, h: number) => {
    const t = atPacific(n.y, n.m, n.d + d, h);
    if (t.getTime() < now + 36e5) return;
    const q = pacificParts(t);
    out.push({ label: `${tr(d === 0 ? 'Today' : 'Tomorrow')} ${label(t.toISOString())}`, value: `${q.y}-${pad(q.m)}-${pad(q.d)}T${pad(q.h)}:00` });
  };
  for (const h of [9, 11, 13, 15, 17]) add(0, h);
  for (const h of [9, 11, 13, 15]) add(1, h);
  return out.slice(0, 6);
}

// When a job's card asks the office for an arrival time: the job has none, its time has passed (a technician left and
// the old time went by), or it is a request nobody confirmed an hour before its time (closed: the time the client
// asked for can no longer be confirmed, only a new one agreed with the client). A proposal to the client keeps the
// client's time; a job from a quote waits for the client's own time and address.
export function timing(b: any, now: number = Date.now()) {
  const at = b.starts_at ? new Date(b.starts_at).getTime() : 0;
  const passed = Boolean(b.starts_at) && at <= now;
  // A request is closed for a confirmation from an hour before its time on, also once the time has passed (the
  // database closes it every 15 minutes; until then it must not offer a confirmation the database refuses).
  const closed = b.status === 'requested' && Boolean(b.starts_at) && at <= now + 36e5;
  const late = closed && !passed;
  const byClient = Boolean(b.pro ?? b.pro_id) && b.chosen_by === 'client';
  const clientPicks = !b.starts_at && Boolean(b.quote_id) && !String(b.address ?? '').trim();
  return { passed, late, closed, byClient, clientPicks, askTime: !clientPicks && !byClient && (!b.starts_at || passed || late) };
}

/** The client's phone for a visit: the one they gave with the booking (the booking form adds it as the last line of the
 *  notes, "📞 (650) 555-0123"), else the one on their profile. The notes come back without that line. */
export function clientPhone(b: { notes?: string | null; client?: { phone?: string | null } | null }): { notes: string; tel: string; text: string } {
  const p = phoneOfNotes(b?.notes);
  if (p.tel) return { notes: p.text, tel: p.tel, text: p.telText };
  const raw = String(b?.client?.phone ?? '').trim();
  const d = raw.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  return /^\+?\d{7,15}$/.test(d) ? { notes: p.text, tel: d, text: raw } : { notes: p.text, tel: '', text: '' };
}
