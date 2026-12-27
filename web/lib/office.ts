import { visitPassed, visitUnclosed } from './orders';
import 'server-only';
import { atPacific, inlineSlot, pacificParts, pacificToday, prefLabel, shortDay } from './time';
import { FORMS, nForm, type Lang, type T } from './i18n-base';
import { acceptingNow } from './data';
import { miles, placeOf } from './geo';
import { LICENSE_COLS, licenseOf } from './license-of';
import { dayOfVisit, freeAt, underWay, visitsOn, type FreeState, type Taken } from './office-free';
import { minBars } from './pro-price';
import { extra, read } from './read';
import type { supabaseServer } from './supabase/server';
import { lengthChoices, lengthWords, visitDays, visitEndMs } from './visit-length';
import { phoneOfNotes } from '@/lib/today-offline';

/* eslint-disable @typescript-eslint/no-explicit-any */
type SB = Awaited<ReturnType<typeof supabaseServer>>;
const MIN = 6e4, DAY = 864e5;
/** The longest visit is 14 days (322 hours, 0104): a visit that starts so long before a day can still stand on it. */
const LONGEST_MS = 14 * DAY;
/** How far ahead the busy times of the team are read (pros_busy_ranges): what a technician does outside the company is not known later. */
const BUSY_DAYS = 30, BUSY_MS = BUSY_DAYS * DAY;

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
  /** the phone they show on their page (null: they show none) */
  phone: string | null;
  /** their working hours, their visits (any of the company's, not cancelled), the busy times of their own calendar and how far they were read */
} & Taken;

const toMin = (hm: string) => { const [h, m] = String(hm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/** What `techBars` reads of a technician. */
export const BARS_COLS = 'trade, min_job, ' + LICENSE_COLS;
/** Whether a technician may take no job at all: their smallest job is $1,000 or more, and no license counts for them (minBars). */
export const techBars = (p: any): boolean => minBars({ trade: p.trade, minJob: p.min_job != null ? Number(p.min_job) : null, license: licenseOf(p).license });
/** Whether clients can ask this company for a visit now: NovaFides checked the company, and a checked technician of its team takes
 *  new jobs and may take them. The company page, the booking form and the chats with the office follow the same rule; with nobody
 *  bookable a client can still write to the office. */
export async function officeBookable(sb: SB, companyId: string): Promise<boolean> {
  const open = read(await sb.from('pros').select(BARS_COLS).eq('company_id', companyId).eq('status', 'verified').eq('is_demo', false).or(acceptingNow())) as any[] | null;
  return (open ?? []).some((p) => p.company?.status === 'verified' && !techBars(p));
}

/** Whether a pro stopped taking new jobs, and the day they come back when they named one (the rule of acceptingNow, for a row
 *  that is read already). */
export const pauseOf = (p: { accepting?: boolean | null; paused_until?: string | null }): { paused: boolean; pausedUntil: string | null } =>
  p.accepting !== false || Boolean(p.paused_until && p.paused_until <= pacificToday()) ? { paused: false, pausedUntil: null } : { paused: true, pausedUntil: p.paused_until ?? null };
/** Whether the pause still lasts on that day ("2026-12-30"): from the day they named on, they are back. */
export const pausedOn = (p: { paused: boolean; pausedUntil: string | null }, day: string): boolean => p.paused && (!p.pausedUntil || day < p.pausedUntil);
/** The same in words for the office: "not taking new jobs", "not taking new jobs until Dec 30". */
export const pauseWords = (p: { pausedUntil: string | null }, tr: T): string => (p.pausedUntil ? tr('not taking new jobs until {date}', { date: shortDay(p.pausedUntil, tr.lang) }) : tr('not taking new jobs'));

/** All rows of a read, page by page: the API gives at most 1000 rows a call, so a long read would be cut without a word
 *  (a busy team's visits over a few weeks). At most 10 pages. A page that fails stops with an error, the first one too: a
 *  database that does not answer never looks like "nothing unpaid", nor a sum of only the first pages like the whole. */
export async function allRows<R>(page: (a: number, b: number) => PromiseLike<{ data: R[] | null; error?: unknown }>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await page(i * 1000, i * 1000 + 999);
    if (error) throw new Error('Could not read every row. Reload the page.', { cause: error });
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** The company's technicians (and anyone else on the given visits, such as a technician who left during a visit) with
 *  what the office needs to plan from `from` to `to`. Read with the office's own rights, plus the busy times every
 *  page of the site already shows for a pro (pros_busy_ranges: times only, here for the next 30 days): a technician's own
 *  visits from outside the company count as busy too. `until` says how far all of it goes. */
export async function teamPlan(sb: SB, coId: string, from: Date, to: Date, extraIds: string[] = []): Promise<PlanTech[]> {
  const extra = [...new Set(extraIds.filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  const list = (read(await sb.from('pros')
    .select('id, display_name, slug, status, company_id, accepting, paused_until, online_until, online_area, online_live, online_lat, online_lng, base_lat, base_lng, area, public_phone, pro_services(service_id, active), availability_rules(weekday, start_time, end_time)')
    .or(`company_id.eq.${coId}${extra.length ? `,id.in.(${extra.join(',')})` : ''}`).order('display_name')) ?? []) as any[];
  const ids = list.map((p) => p.id);
  if (!ids.length) return [];
  const span0 = new Date(from.getTime() - LONGEST_MS).toISOString(), span1 = to.toISOString();
  const [vs, bz, other] = await Promise.all([
    // (a job of several days can have started up to two weeks before `from`: those that ended before it are left out)
    allRows<any>((a, b) => sb.from('bookings').select('id, pro_id, starts_at, hours, status, done_at').in('pro_id', ids).not('status', 'in', '(cancelled)')
      .gte('starts_at', span0).lt('starts_at', span1).order('starts_at').order('id').range(a, b)).then((all) => all.filter((b) => visitEndMs(b.starts_at, b.hours) > from.getTime())),
    allRows<any>((a, b) => sb.from('pro_busy').select('pro_id, starts_at, ends_at').in('pro_id', ids).lt('starts_at', span1).gt('ends_at', from.toISOString())
      .order('starts_at').order('pro_id').range(a, b)),
    sb.rpc('pros_busy_ranges', { p_ids: ids, days: BUSY_DAYS }).then(read),
  ]);
  // busy times the office cannot read itself (the technician's own visits outside the company): any range that is not
  // one of the visits or calendar times read above
  const otherOf = new Map<string, [number, number][]>(((other ?? []) as { pro_id: string; ranges: [string, string][] }[]).map((r) => [r.pro_id,
    (r.ranges ?? []).map(([a, b]) => [new Date(a).getTime(), new Date(b).getTime()] as [number, number])]));
  const now = Date.now(), until = Math.min(to.getTime(), now + BUSY_MS);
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
      services: ((p.pro_services ?? []) as any[]).filter((x) => x.active !== false).map((x) => x.service_id), phone: p.public_phone || null,
      hours: ((p.availability_rules ?? []) as any[]).map((a) => ({ wd: a.weekday, s: toMin(a.start_time), e: toMin(a.end_time) })),
      visits: own.map((b) => ({ id: b.id, at: new Date(b.starts_at).getTime(), hours: b.hours ?? null, status: b.status, ...(b.done_at ? { done: new Date(b.done_at).getTime() } : {}) })),
      busy: [...cal, ...(otherOf.get(p.id) ?? []).filter(([a, b]) => !own.some((v) => new Date(v.starts_at).getTime() === a)
        && !cal.some(([x, y]) => x === a && y === b))],
      until,
    };
  });
}

/** Which day of a visit this Pacific day is on the office's pages: 1 is the day it starts, 2 the second day of a longer job;
 *  0: it is not on that day. A job of several days that was finished sooner leaves the days after that free. */
export function dayNo(b: { starts_at: string | null; hours?: number | null; status: string; done_at?: string | null }, y: number, m: number, d: number): number {
  if (!b.starts_at) return 0;
  const n = dayOfVisit(b.starts_at, b.hours, y, m, d);
  return n > 1 && b.status === 'done' && b.done_at && new Date(b.done_at).getTime() < atPacific(y, m, d, 0).getTime() ? 0 : n;
}
/** The filter for the visits that stand on the days from `from`: those that start then, and the jobs of several days that began
 *  up to two weeks before (dayNo says which of them still last). Together with `starts_at` before the end of those days. */
export const standsFrom = (from: Date): string => `starts_at.gte."${from.toISOString()}",and(hours.gt.12,starts_at.gte."${new Date(from.getTime() - LONGEST_MS).toISOString()}")`;

/** A technician's day: 'off' (no hours that weekday), 'unknown' (no hours set at all), or the free windows of an hour
 *  or more between visits (each with its whole length) and calendar blocks within their hours, from now on (today's past hours
 *  are not free time). A visit that is done holds nothing any more, also when it ended sooner than planned. */
export function dayWindows(tech: PlanTech, y: number, m: number, d: number, now: number = Date.now()): { state: 'off' | 'unknown' | 'open'; free: [number, number][]; blocked: boolean } {
  const wd = pacificParts(atPacific(y, m, d, 12)).weekday;
  const dayA = atPacific(y, m, d, 0).getTime(), dayB = atPacific(y, m, d + 1, 0).getTime();
  const blocked = tech.busy.some(([a, b]) => a < dayB && dayA < b);
  if (!tech.hours.length) return { state: 'unknown', free: [], blocked };
  const rules = tech.hours.filter((h) => h.wd === wd).sort((a, b) => a.s - b.s);
  if (!rules.length) return { state: 'off', free: [], blocked };
  const taken: [number, number][] = [
    ...tech.visits.filter((v) => !['done', 'cancelled'].includes(v.status)).map((v) => [underWay(v.status) ? Math.min(v.at, now) : v.at, visitEndMs(v.at, v.hours)] as [number, number]),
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
 *  than the visit time (that day: setting off on a later day of a longer job is no delay of its first one), or that arrival time
 *  passed 10 minutes ago with the work not started. */
export function lateness(b: { status: string; starts_at: string | null; hours: number | null | undefined; eta_at?: string | null }, now = Date.now()): 'not_set_off' | 'eta_late' | 'overdue' | null {
  // (a visit of a past day is not late any more: nobody closed it, and the pages ask how it went)
  if (!b.starts_at || visitUnclosed(b)) return null;
  const at = new Date(b.starts_at).getTime(), eta = b.eta_at ? new Date(b.eta_at).getTime() : null;
  if (b.status === 'confirmed' && at <= now - 10 * MIN) return 'not_set_off';
  if (b.status === 'on_the_way' && eta != null && eta < now - 10 * MIN) return 'overdue';
  if (b.status === 'on_the_way' && eta != null && eta > at + 10 * MIN && eta < at + DAY / 2) return 'eta_late';
  return null;
}

/** Whom of the team the office cannot send to which visit: the client and they have blocked one another, or it is their own order (office_cannot_send, 0109).
 *  The office reads only that it cannot. The page stands without the answer: the database refuses such a choice in any case. */
export async function cannotSend(sb: SB, visits: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>(), ids = [...new Set(visits)]; if (!ids.length) return out;
  for (const r of (extra(await sb.rpc('office_cannot_send', { b_ids: ids.slice(0, 500) })) ?? []) as { booking_id: string; pro_id: string }[]) out.set(r.booking_id, (out.get(r.booking_id) ?? new Set()).add(r.pro_id));
  return out;
}

/** The technicians the office can give a visit to, each as one line ("Theo · free then · 1 visit that day · does this
 *  job · 4 mi · online"): the form puts it together, because "free then" and the visits of that day change with the time and the
 *  length the office picks (lib/office-free.ts); for a time later than the plan was read the line says that "Save" checks it. Free
 *  and suitable ones first, those who stopped taking new jobs after them (the office may still choose them). The technician on the
 *  visit stays on the list only when a new time can be set (`keep`), also one whom NovaFides has not checked: the client chose
 *  them, so the database lets the office move that visit. `barred`: those who cannot be sent to this client (cannotSend). */
export function assignOptions(techs: PlanTech[], b: { id: string; starts_at: string | null; hours?: number | null; service_id: string | null; address: string | null; pro_id: string | null },
  tr: T, keep: boolean, barred?: Set<string>) {
  const at = b.starts_at ? new Date(b.starts_at).getTime() : null;
  const rows = techs.filter((t) => t.onTeam && (t.id === b.pro_id ? keep && t.status !== 'suspended' : t.status === 'verified' && !barred?.has(t.id))).map((t) => {
    const st = at != null ? freeAt(t, at, b.hours, b.id) : null;
    const n = at != null ? visitsOn(t, at, b.id) : null;
    const fits = Boolean(b.service_id) && t.services.includes(b.service_id as string);
    const mi = milesTo(t, b.address);
    return { t, st, n, fits, mi, opt: {
      id: t.id, name: t.name, paused: t.paused,
      before: [t.id === b.pro_id ? tr('on this visit now') : '', t.paused ? pauseWords(t, tr) : ''].filter(Boolean),
      after: [fits ? tr('does this job') : '', mi != null ? nForm(mi, tr.lang ?? 'en', FORMS.miles) : '', t.online ? tr('online') : ''].filter(Boolean),
      // (the same lists for every card of the page, so they go to the browser once)
      visits: t.visits, busy: t.busy, hours: t.hours, until: t.until } };
  });
  const open = (st: FreeState | null) => Number(st === 'free' || st === 'later');
  rows.sort((x, y) => open(y.st) - open(x.st) || Number(x.t.paused) - Number(y.t.paused) || Number(y.fits) - Number(x.fits)
    || (x.n ?? 0) - (y.n ?? 0) || (x.mi ?? 999) - (y.mi ?? 999) || x.t.name.localeCompare(y.t.name));
  return rows.map((r) => r.opt);
}

/** Beside that list: who of the team is not in it and why, and what an empty list means. A person missing from the list without
 *  a word looks like a mistake of the site. */
export function assignNotes(techs: PlanTech[], b: { pro_id: string | null }, tr: T, barred?: Set<string>): { out: string[]; none: string } {
  const others = techs.filter((t) => t.onTeam && t.id !== b.pro_id), names = (status: string, only = (_: PlanTech) => true) => others.filter((t) => t.status === status && only(t)).map((t) => t.name).join(', ');
  const wait = names('pending'), no = names('suspended'), not = names('verified', (t) => Boolean(barred?.has(t.id)));
  return {
    out: [wait && tr('Not in the list: {names}. The office can give them visits after NovaFides has checked their ID.', { names: wait }),
      no && tr('Not in the list: {names}. NovaFides closed their page, so they take no visits.', { names: no }),
      not && tr('Not in the list: {names}. They cannot be sent to this client.', { names: not })].filter(Boolean),
    none: tr(not ? 'Your team has no other technician for this client.' : techs.some((t) => t.onTeam && t.status === 'verified') ? 'Your team has no other checked technician.' : 'Your team has no checked technician yet.'),
  };
}

/** The words of the assign form: what stands beside each name (`is`: free or not at the time and for the length picked; `day`:
 *  no, one or {n} other visits that day), the warnings for the technician picked ({name}), the ready times and the length. */
export const assignWords = (tr: T) => ({
  is: { free: tr('free then'), later: tr('time checked when you save'), visit: tr('has a visit then'), calendar: tr('busy in their calendar then'), off: tr('day off'), offin: tr('a day off on one of those days'), hours: tr('outside their hours') } satisfies Record<FreeState, string>,
  day: [tr('no other visits that day'), tr('1 other visit that day'), tr('{n} other visits that day')],
  warn: { later: tr('Busy times show here for the next 30 days. A later time is checked when you save: if {name} is busy then, nothing changes and you read why.'), visit: tr('{name} already has a visit at that time.'), calendar: tr('{name} is busy at that time in their own calendar.'), off: tr('{name} does not work that day.'),
    offin: tr('{name} does not work on one of those days.'), hours: tr('That time is outside the hours of {name}.') } satisfies Record<Exclude<FreeState, 'free'>, string>,
  paused: tr('{name} is not taking new jobs now. You can still give them this visit: ask them first.'), pick: tr('Ready times'), team: tr('Open Team'),
  long: tr('How long will it take?'), keeps: tr('The calendar keeps this time. Count the road too.') });
/** The lengths the office can choose from, in words, with the one the visit has now. */
export const lengthList = (hours: number | null | undefined, lang: Lang): [number, string][] => lengthChoices(hours).map((h) => [h, lengthWords(h, lang)]);

/** Why clients can book nobody of a checked company (officeBookable said no), for its office: nobody joined, nobody is checked,
 *  everybody stopped taking new jobs, or those who take them may take none (techBars). */
export const whyNobody = (techs: Pick<PlanTech, 'onTeam' | 'status' | 'paused'>[]): string => { const team = techs.filter((t) => t.onTeam && t.status !== 'suspended'), checked = team.filter((t) => t.status === 'verified');
  return !team.length ? 'Nobody can book you yet: invite a technician' : !checked.length ? 'Nobody can book you yet: NovaFides has not checked your technicians'
    : checked.some((t) => !t.paused) ? 'Nobody can book you now: your technicians’ smallest job is $1,000 or more, but they may take only jobs under $1,000' : 'Nobody can book you now: your technicians are not taking new jobs'; };

type Wish = { day_pref?: string | null; created_at: string; starts_at?: string | null };
/** When the day the client would like is over ("this week": the last of its seven days). */
const wishEnds = (b: Wish): number => { const c = pacificParts(new Date(b.created_at)); return atPacific(c.y, c.m, c.d + (b.day_pref === 'today' ? 1 : b.day_pref === 'tomorrow' ? 2 : 7), 0).getTime(); };
/** The day the client would like, counted from the day they asked (yesterday's "today" is a date by now), with the time they
 *  asked; a day that is over says so: the office agrees on another one. */
export function wishedDay(b: Wish, tr: T, lang: Lang): string {
  const day = prefLabel(b.day_pref, b.created_at, tr);
  if (!b.day_pref) return day;
  return tr(Date.now() >= wishEnds(b) ? '{day} (asked at {t}): that day is over' : '{day} (asked at {t})', { day, t: inlineSlot(b.created_at, tr, lang) });
}
/** The order of the requests nobody has yet: the nearest time or wished day first, then the days that are over, then any day. */
export const soonFirst = (now: number) => { const at = (b: Wish) => { const t = b.starts_at ? new Date(b.starts_at).getTime() : b.day_pref ? wishEnds(b) : 9e15; return t > now ? t : t + 4e15; }; return (a: Wish, b: Wish) => at(a) - at(b); };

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
// client's time; a job from a quote waits for the client's own time and address. A confirmed job of several days that has begun
// and is not over (`begun`) keeps its time: the office may still say how long it takes. A new time is needed only to give the rest
// to somebody else: when the technician or the client asked for that (`asked`), and when nobody is on the job.
export function timing(b: any, now: number = Date.now(), asked = false) {
  const at = b.starts_at ? new Date(b.starts_at).getTime() : 0;
  const begun = !asked && b.status === 'confirmed' && Boolean(b.pro ?? b.pro_id) && Boolean(b.starts_at) && at <= now && visitDays(b.hours) > 1 && !visitPassed(b, 0, now);
  const passed = Boolean(b.starts_at) && at <= now && !begun;
  // A request is closed for a confirmation from an hour before its time on, also once the time has passed (the
  // database closes it every 15 minutes; until then it must not offer a confirmation the database refuses).
  const closed = b.status === 'requested' && Boolean(b.starts_at) && at <= now + 36e5;
  const late = closed && !passed;
  const byClient = Boolean(b.pro ?? b.pro_id) && b.chosen_by === 'client';
  const clientPicks = !b.starts_at && Boolean(b.quote_id) && !String(b.address ?? '').trim();
  return { passed, late, closed, begun, byClient, clientPicks, askTime: !clientPicks && !byClient && (!b.starts_at || passed || late) };
}

/** The client's phone for a visit: the one they gave with the booking (the booking form adds it as the last line of the
 *  notes, "📞 (650) 555-0123"), else the one on their profile. The notes come back without that line. A visit that is not confirmed
 *  yet has none: the client reads that the phone comes with the yes, also when an earlier job of theirs has shown it. */
export function clientPhone(b: { status: string; notes?: string | null; client?: { phone?: string | null } | null }): { notes: string; tel: string; text: string } {
  const p = phoneOfNotes(b?.notes);
  if (['assigning', 'needs_time', 'requested'].includes(b.status)) return { notes: p.text, tel: '', text: '' };
  if (p.tel) return { notes: p.text, tel: p.tel, text: p.telText };
  const raw = String(b?.client?.phone ?? '').trim();
  const d = raw.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  return /^\+?\d{7,15}$/.test(d) ? { notes: p.text, tel: d, text: raw } : { notes: p.text, tel: '', text: '' };
}
