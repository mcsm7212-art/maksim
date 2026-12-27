// Read model for public pages. Uses Supabase when keys are set, otherwise the demo data.
import 'server-only';
import { claimsLicense, cslbNo, lookAlikeLetters, textClaimsLicense } from './claims';
import { nonLatin } from './clean-words';
import { cache } from 'react';
import { showDemo } from './demo-view';
import { catalogNo, serviceById, type Tier, type Trade } from './catalog';
import { atPacific, pacificParts, visitStarts, clockText, dayMonth } from './time';
import { restsIn, startsWell } from './office-free';
import { accentFromUniform, baseFor } from './colors';
import { DEMO_COMPANIES, DEMO_PROS } from './demo';
import { byUpload } from './photo-info';
import { read } from './read';
import { reviewIsPublic, reviewStars } from './reviews';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { LICENSE_COLS, licenseOf, ownTrade, type LicenseInfo } from './license-of';
import type { Base, Company, InsuranceKind, Pro, Review } from './types';
import { takesVisits } from './pro-price';
import { ourFile, ourShots } from './photos';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

function mapCompany(c: Row): Company {
  return {
    id: c.id, slug: c.slug, name: c.name, trade: c.trade, accent: c.accent, base: c.base_theme as Base,
    city: c.city ?? '', license: cslbNo(c.license_no), since: c.since_year, warrantyMonths: c.warranty_months ?? 0,
    about: c.about ?? '', logoUrl: ourFile(c.logo_url), rating: null, reviewCount: 0, licenseState: cslbNo(c.license_no) ? 'verified' : 'none',
  };
}

/** A company's rating is its checked technicians' (each technician's average weighs as many reviews as count in it, so a
 *  review with weight 0 adds nothing). The same numbers on the companies list, on the company page and in a search. */
export type Score = { rating: number | null; reviewCount: number; counted: number };
function sumScore(team: { rating: number | null; reviewCount: number; counted?: number }[]): Score {
  const rated = team.filter((t) => t.rating != null); const counted = rated.reduce((n, t) => n + (t.counted ?? t.reviewCount), 0);
  return { reviewCount: team.reduce((n, t) => n + t.reviewCount, 0), counted,
    rating: counted ? Math.round((rated.reduce((n, t) => n + (t.rating ?? 0) * (t.counted ?? t.reviewCount), 0) / counted) * 100) / 100 : null };
}
const teamScore = (c: Company, team: Pro[]): Company => Object.assign(c, sumScore(team));

const PRO_SELECT = `*, company:companies(*), pro_photos(id, url, caption, kind, created_at, public, title, price, city, done_month, duration, warranty, permit, materials, service_id), pro_services(service_id, price, jobs_count, active), pro_custom_services(id, name, price, category, needs_approval), availability_rules(weekday, start_time, end_time),
  reviews(id, author_name, created_at, service_id, tier, overall, punctuality, workmanship, cleanliness, communication, pricing, body, resolved, weight, weight_reason, helpful_count, publish_at, hidden, review_replies(body, created_at, publish_at))`;
// The page of one pro also asks which office wrote a reply (the database works it out reply by reply, so the lists do not ask).
const ONE_PRO = PRO_SELECT.replace('review_replies(body', 'review_replies(office_name, body').replace('reviews(id,', 'reviews(id, review_job,') as typeof PRO_SELECT;

/** The area a client sees in a short list of pros (as mapPro): text that claims a license shows only with a license
 *  NovaFides checked (the pro's own, or a checked company's). Select license_status, license_no and
 *  company:companies(status, license_no) with the area. */
export function clientArea(p: Row | null | undefined): string {
  if (!p?.area) return '';
  const lic = (p.company?.status === 'verified' && cslbNo(p.company.license_no)) || (p.license_status === 'verified' && cslbNo(p.license_no));
  return lic || !textClaimsLicense(p.area) ? p.area : '';
}

/** Whether a pro takes new jobs now: no demo, not paused. Paused until a date: from that day (Pacific) again, also before
 *  anyone flips the switch back. */
export const takesJobs = (p: Row): boolean => !p.is_demo && ((p.accepting !== false) || Boolean(p.paused_until && p.paused_until <= new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })));

function mapPro(p: Row, stats?: Row): Pro {
  const insuranceKind = p.insured && ['liability', 'workers_comp', 'both'].includes(p.insurance_kind) ? p.insurance_kind as InsuranceKind : null;
  const company = p.company ? mapCompany(p.company) : null;
  if (company && p.company.status !== 'verified') company.license = null; // a company license counts only after NovaFides checked the company
  const accent = company ? company.accent : p.accent || accentFromUniform(p.uniform_color);
  // The public page shows public reviews only, the same for everyone: the database also lets the author (and admins) read
  // a review before it goes public, and the pro a review a moderator hid.
  const reviews: Review[] = (p.reviews ?? []).filter((r: Row) => reviewIsPublic(r)).map((r: Row) => {
    const rp = (Array.isArray(r.review_replies) ? r.review_replies[0] : r.review_replies) ?? null;
    const reply = rp && (!rp.publish_at || new Date(rp.publish_at).getTime() <= Date.now()) ? rp : null;
    return {
      // `service`: the catalog's name or the pro's own words, in English; '' when the job was only agreed in a quote (its title is the two people's own): the page says so.
      id: r.id, who: r.author_name, date: r.created_at, service: r.review_job ?? serviceById(r.service_id)?.name ?? '', tier: r.tier as Tier,
      scores: { punctuality: r.punctuality, workmanship: r.workmanship, cleanliness: r.cleanliness, communication: r.communication, pricing: r.pricing },
      stars: reviewStars(r), text: r.body ?? '', reply: reply?.body ?? null, replyDate: reply?.created_at ?? null, replyOffice: reply?.office_name ?? null, resolved: r.resolved,
      weight: r.weight != null ? Number(r.weight) : 1, why: r.weight_reason ?? null, helpful: Number(r.helpful_count ?? 0),
    };
  }).sort((a: Review, b: Review) => b.date.localeCompare(a.date));
  const s = stats;
  // A typed number counts only after NovaFides checked it with CSLB, and only with 5 to 8 digits (as in the database).
  const license: string | null = company?.license ?? (p.license_status === 'verified' ? cslbNo(p.license_no) : null);
  // Where the license shown comes from: the pro's own, or the checked company's (a technician works under it).
  const licenseFrom: 'own' | 'company' | null = company?.license ? 'company' : license ? 'own' : null;
  const accepting = takesJobs(p);
  // "Online now" tells a client that this pro can come: a pro who is online but paused, or with no job they may take, is not
  // shown as such anywhere.
  const onlineNow = Boolean(takesVisits({ accepting, trade: p.trade, license, minJob: p.min_job != null ? Number(p.min_job) : null }) && p.online_until && new Date(p.online_until) > new Date());
  // Text written while the pro had a checked license (or a company's) that claims one: clients do not see it once there is
  // none (the license expired, or the pro left the company). The pro sees a note under the field in the profile form.
  const shown = (x: string | null | undefined) => (x && (license || !textClaimsLicense(x)) ? x : '');
  // Lists saved through the API may hold a list inside a list or other values: only text items are shown.
  const texts = (a: unknown): string[] => (Array.isArray(a) ? a.flat(9) : []).filter((x): x is string => typeof x === 'string');
  return {
    memberSince: p.created_at ?? null,
    id: p.id, slug: p.slug, name: p.display_name, company,
    // A technician works under the company's name, also while a client cannot see that company (it is being checked).
    businessName: !p.company_id && p.business_name && (license || !claimsLicense(p.business_name)) ? p.business_name : null, trade: p.trade as Trade,
    customTrade: ownTrade(p.custom_trade, license), tiers: texts(p.tiers) as Tier[], years: p.years_exp ?? 0,
    area: shown(p.area), bio: shown(p.bio), experience: shown(p.experience), skillTags: texts(p.skills).filter((x) => shown(x)),
    photos: ourShots((p.pro_photos ?? []) as (Row & { id: string; url: string; created_at: string })[]).filter((x: Row) => x.kind === 'portfolio' || x.public).sort(byUpload).map((x: Row) => ({ id: x.id, url: x.url, caption: x.caption, kind: x.kind, title: x.title ?? null, price: Number(x.price) > 0 ? Number(x.price) : null, city: x.city ?? null,
      doneMonth: x.done_month ?? null, duration: x.duration ?? null, warranty: x.warranty ?? null, permit: x.permit ?? null, materials: x.materials ?? null, serviceId: x.service_id ?? null })),
    // Languages list only languages: an item with a license word or letters that only look Latin is never shown.
    languages: texts(p.languages).filter((x) => x.trim() && !claimsLicense(x) && !lookAlikeLetters(x)), license,
    // "License checked" is the license the pro works under (filters, Compare and the card say the same), the own one or
    // a checked company's; the check date belongs to the pro's own license only (a company has no date of its own here).
    // An insurance check is said only with its kind (California: "insured" names the kind of insurance): without a kind
    // recorded, the page claims no insurance at all.
    verified: { license: Boolean(license), id: p.id_verified, insured: Boolean(insuranceKind) }, licenseFrom, inCompany: Boolean(p.company_id),
    licenseState: company?.license ? 'verified' : (['verified', 'pending', 'expired'].includes(p.license_status) ? p.license_status : 'none'),
    checkedAt: { license: licenseFrom === 'own' ? p.license_checked_at ?? null : null, id: p.id_checked_at ?? null, insured: p.insurance_checked_at ?? null },
    insuranceKind,
    unchecked: p.status === 'pending' && !p.is_demo, closed: p.status === 'suspended',
    photoUrl: ourFile(p.photo_url), figureUrl: ourFile(p.figure_url), uniform: p.uniform_color, accent, base: company ? company.base : baseFor(accent),
    online: onlineNow,
    // The online area is set when going online (not checked like the area): letters of another alphabet hide it too
    // (the Cyrillic letter U+0441 looks like a Latin "c", so "Licensed" spelled with it escapes the claim check).
    // Only while online: a pro who went offline is placed (and sorted) by their usual area, not by where they were last.
    onlineArea: (onlineNow && typeof p.online_area === 'string' && !lookAlikeLetters(p.online_area) && !nonLatin(p.online_area) && shown(p.online_area)) || null,
    onlineSpot: onlineNow && p.online_lat != null && p.online_lng != null ? { lat: Number(p.online_lat), lng: Number(p.online_lng), radius: Number(p.online_radius_mi ?? 10) } : null,
    isDemo: Boolean(p.is_demo),
    accepting, pausedUntil: p.paused_until ?? null,
    urgent: Boolean(p.urgent_ok && onlineNow), urgentFee: p.urgent_fee != null ? Number(p.urgent_fee) : null, founding: p.founding_pro !== false, responseMin: p.response_minutes, tripFee: p.trip_fee != null ? Number(p.trip_fee) : null, publicPhone: p.public_phone ?? null, callFrom: (p.call_from ?? 'all') as 'all' | 'clients', callDays: (p.call_days ?? null) as Record<string, { start: string; end: string }> | null, callPause: p.call_pause !== false, hidePaused: Boolean(p.hide_paused), minJob: p.min_job != null ? Number(p.min_job) : null, extLinks: p.ext_links ?? {}, extCheckedAt: p.ext_checked_at ?? null, callHours: p.call_hours ?? null,
    serviceArea: p.base_lat != null && p.base_lng != null ? { lat: Number(p.base_lat), lng: Number(p.base_lng), radius: Number(p.service_radius_mi ?? 15), polygon: Array.isArray(p.service_polygon) ? p.service_polygon : null } : null,
    rating: s?.rating != null ? Number(s.rating) : null, reviewCount: Number(s?.reviews ?? 0), rankScore: s?.rank_score != null ? Number(s.rank_score) : null, jobs: Number(s?.jobs ?? 0),
    // An older database view has no "counted": then every review counts, as before.
    counted: s?.counted != null ? Number(s.counted) : undefined,
    starCounts: s?.stars5 != null ? [s.stars5, s.stars4, s.stars3, s.stars2, s.stars1].map(Number) : undefined,
    // A skill no review rated (all skills are optional) has no average.
    skills: s?.rating != null ? {
      punctuality: sk20(s.punctuality), workmanship: sk20(s.workmanship), cleanliness: sk20(s.cleanliness), communication: sk20(s.communication), pricing: sk20(s.pricing),
    } : null,
    services: (p.pro_services ?? []).filter((x: Row) => x.active !== false).map((x: Row) => ({ id: x.service_id, jobs: x.jobs_count, price: x.price != null ? Number(x.price) : null }))
      .sort((a: { id: string; jobs: number }, b: { id: string; jobs: number }) => b.jobs - a.jobs || catalogNo(a.id) - catalogNo(b.id)),
    servicesOff: (p.pro_services ?? []).filter((x: Row) => x.active === false).map((x: Row) => String(x.service_id)),
    // A job that waits for a license check is shown to nobody (the database gives it to its pro and to the administrator only).
    ownJobs: (p.pro_custom_services ?? []).filter((x: Row) => !x.needs_approval).sort((a: Row, b: Row) => a.id - b.id).map((x: Row) => ({ id: x.id, name: x.name, price: x.price != null ? Number(x.price) : null, category: x.category ?? null })),
    reviews,
    availability: (p.availability_rules ?? []).map((a: Row) => ({ weekday: a.weekday, start: a.start_time.slice(0, 5), end: a.end_time.slice(0, 5) })),
    busy: [],
  };
}

const sk20 = (x: unknown) => (x == null ? null : Number(x) / 20);

/** The reviews and jobs of these pros in numbers. Numbers that were not read are an error, never "New" with no reviews. A hundred
 *  pros at a time: their ids stand in the address of the question, and a longer address gets no answer. */
async function statsFor(ids: string[]) {
  if (!ids.length) return new Map<string, Row>();
  const sb = await supabaseServer();
  const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => sb.from('pro_stats').select('*').in('pro_id', ids.slice(i * 100, (i + 1) * 100))));
  return new Map(parts.flatMap((r) => (read(r) ?? []) as Row[]).map((r) => [r.pro_id as string, r]));
}

/** What stands beside a pro's name in a short list (an answer to a question, a neighbor's recommendation): what they do and
 *  where, the license they work under and the reviews. `checked`: NovaFides checked the profile. */
export type BriefPro = LicenseInfo & Score & { id: string; slug: string; name: string; trade: Trade; customTrade: string | null; photoUrl: string | null; accent: string; area: string; checked: boolean; /** a client can ask them for a visit now (takesVisits) */ open: boolean };
/** These pros, by id. One whose page is closed (stopped by the owner of the site) is not among them: no link, no mark. */
export async function briefPros(ids: (string | null | undefined)[]): Promise<Map<string, BriefPro>> {
  const list = [...new Set(ids.filter((x): x is string => Boolean(x)))]; if (!isLive() || !list.length) return new Map();
  const [rows, stats] = await Promise.all([(await supabaseServer()).from('pros').select('id, slug, status, display_name, trade, custom_trade, photo_url, accent, area, accepting, paused_until, is_demo, min_job, ' + LICENSE_COLS).in('id', list), statsFor(list)]);
  return new Map(((read<unknown>(rows) ?? []) as Row[]).map((p) => { const s = stats.get(p.id);
    return [p.id as string, { id: p.id, slug: p.slug, name: p.display_name, trade: p.trade, customTrade: ownTrade(p.custom_trade, licenseOf(p).license), photoUrl: ourFile(p.photo_url), accent: p.accent ?? '#B57A50', area: clientArea(p), checked: p.status === 'verified',
      open: takesVisits({ accepting: takesJobs(p), trade: p.trade, license: licenseOf(p).license, minJob: p.min_job != null ? Number(p.min_job) : null }),
      rating: s?.rating != null ? Number(s.rating) : null, reviewCount: Number(s?.reviews ?? 0), counted: Number(s?.counted ?? s?.reviews ?? 0), ...licenseOf(p) }]; }));
}

/** The query form of `accepting` in mapPro: not paused, or paused until a day that has come (Pacific). */
export const acceptingNow = () => `accepting.is.null,accepting.eq.true,paused_until.lte.${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })}`;

/** `online`: only pros online right now, picked in the query itself (the list stops at 200, and the pros online may be past that).
 *  `urgent`: only pros online now who take urgent calls, picked the same way. */
/** `ids`: these pros only (found by name). */
export const listPros = cache(async (opts: { trade?: Trade | null; serviceId?: string | null; tier?: Tier | null; companySlug?: string; inCompany?: boolean; online?: boolean; urgent?: boolean; ids?: string[] } = {}): Promise<Pro[]> => {
  let pros: Pro[];
  if (!isLive()) pros = opts.urgent ? [] : DEMO_PROS; // like anyUrgentPro(): without the database nobody is on call
  else {
    const sb = await supabaseServer();
    // New pros are shown right away with a "not checked yet" label; profiles that were not approved stay hidden.
    // The job is picked in the query itself: the list stops at 200, and the pros who do this job may be past that.
    let q = sb.from('pros').select((opts.serviceId ? `${PRO_SELECT}, job:pro_services!inner(service_id)` : PRO_SELECT) as typeof PRO_SELECT).in('status', ['verified', 'pending']);
    if (opts.serviceId) q = q.eq('job.service_id', opts.serviceId).not('job.active', 'is', false);
    if (opts.ids) q = q.in('id', opts.ids);
    if (opts.trade) q = q.eq('trade', opts.trade);
    if (opts.online || opts.urgent) q = q.eq('is_demo', false).gt('online_until', new Date().toISOString()).or(acceptingNow()); // the same test as `online` in mapPro: online and not paused
    if (opts.urgent) q = q.eq('urgent_ok', true); // and as `urgent`: takes urgent calls
    // A company's team is asked for by the company, so the list of 200 never leaves a technician out.
    if (opts.companySlug) {
      const co = read(await sb.from('companies').select('id').eq('slug', opts.companySlug).maybeSingle());
      if (!co) return [];
      q = q.eq('company_id', co.id);
    }
    if (opts.inCompany) q = q.not('company_id', 'is', null);
    // (company teams are counted whole: their ratings add up every technician of every company on the list)
    // A fixed order (real pros first), so the same 200 come every time; the page puts them in the client's order.
    const { data, error } = await q.order('is_demo').order('created_at').order('id').limit(opts.inCompany || opts.companySlug ? 2000 : 200);
    if (error) throw error;
    const stats = await statsFor((data ?? []).map((p) => p.id));
    pros = (data ?? []).map((p) => mapPro(p, stats.get(p.id)));
    if (!(await showDemo())) pros = pros.filter((p) => !p.isDemo);
  }
  return pros.filter((p) =>
    (!opts.trade || p.trade === opts.trade) &&
    (!opts.serviceId || p.services.some((s) => s.id === opts.serviceId)) &&
    (!opts.tier || p.tiers.includes(opts.tier)) && (!opts.ids || opts.ids.includes(p.id)) &&
    // A company page shows (and rates by) only the technicians NovaFides checked, like the office board.
    (!opts.companySlug || (p.company?.slug === opts.companySlug && !p.unchecked)) &&
    (!opts.inCompany || (Boolean(p.company) && !p.unchecked)) && // every company's checked technicians (companies list)
    (Boolean(opts.companySlug || opts.inCompany) || p.accepting || !p.hidePaused)); // paused pros who asked for it are not shown to new clients
});

/** Is a real pro taking urgent calls right now? Its own small query: the list of pros stops at 200, and the one pro
 *  on call may be past that. The same test as `urgent` in mapPro (not a demo, takes urgent calls, not paused, online). */
export async function anyUrgentPro(): Promise<boolean> {
  if (!isLive()) return false;
  const sb = await supabaseServer();
  const { data, error } = await sb.from('pros').select('id').in('status', ['verified', 'pending']).eq('is_demo', false).eq('urgent_ok', true)
    .or(acceptingNow()).gt('online_until', new Date().toISOString()).limit(1);
  return !error && Boolean(data?.length);
}

/** Short address → current handle of the pro (old handles still resolve), or null. */
export const resolveHandle = cache(async (handle: string): Promise<string | null> => {
  const h = handle.toLowerCase();
  if (!/^[a-z0-9-]{2,80}$/.test(h)) return null; // the database keeps addresses of up to 80 (a long name makes a long one)
  if (!isLive()) return DEMO_PROS.some((p) => p.slug === h) ? h : null;
  const sb = await supabaseServer();
  const cur = read(await sb.from('pros').select('slug').eq('slug', h).maybeSingle());
  if (cur) return cur.slug;
  const old = read(await sb.from('pro_handles').select('pro:pros(slug)').eq('handle', h).maybeSingle());
  return (old as { pro?: { slug?: string } } | null)?.pro?.slug ?? null;
});
/** The same page at the pro's current address, with what the link asked for (?photo=…, ?svc=…), for a page opened by an old
 *  one: `if (pro.slug !== slug) redirect(movedTo(`/pro/${pro.slug}`, sp))`. */
export function movedTo(path: string, sp: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of [v].flat()) if (typeof x === 'string') q.append(k, x);
  return `${path}${q.size ? `?${q}` : ''}`;
}

/** One pro by their short address. An address the pro had before finds them too ("your old address keeps working"): the
 *  pro's `slug` is then another one than was asked for, and the pages of the pro move to it (`movedTo`). */
export const getPro = cache(async (slug: string): Promise<Pro | null> => {
  if (!isLive()) return DEMO_PROS.find((p) => p.slug === slug) ?? null;
  const sb = await supabaseServer();
  const data = read(await sb.from('pros').select(ONE_PRO).eq('slug', slug).maybeSingle());
  if (!data) { const now = await resolveHandle(slug); return now && now !== slug ? getPro(now) : null; }
  const stats = await statsFor([data.id]);
  const pro = mapPro(data, stats.get(data.id));
  // One row with all the pro's booked and busy times of the next 30 days in a list (0072, 0109; the booking calendar shows 14 days, and a job that starts
  // on the last of them can take 14 more):
  // a row per busy time would be cut without a word at the API's 1,000 rows (Codex Part 7 review 3).
  const { data: busy, error: busyErr } = await sb.rpc('pros_busy_ranges', { p_ids: [data.id], days: 30 });
  pro.busy = ((busy ?? []) as { ranges: [string, string][] | null }[]).flatMap((r) => (r.ranges ?? []).map(([start, end]) => ({ start, end })));
  // Times that could not be read are not offered (as in the search list): no booking on top of a busy time.
  if (busyErr) pro.busyUnknown = true;
  return pro;
});

export const listCompanies = cache(async (): Promise<Company[]> => {
  if (!isLive()) return DEMO_COMPANIES;
  const sb = await supabaseServer();
  const data = read(await sb.from('companies').select('*').eq('status', 'verified'));
  // Each card shows its team's rating, as the company page does (checked technicians only, paused ones included).
  const pros = await listPros({ inCompany: true });
  return (data ?? []).map((row) => teamScore(mapCompany(row), pros.filter((p) => p.company?.slug === row.slug)));
});

/** The rating of whole companies (every checked technician, paused ones too) for a list that holds only some of their
 *  technicians: company id → score. */
export async function companyScores(ids: string[]): Promise<Map<string, Score>> {
  const out = new Map<string, Score>(); if (!ids.length) return out;
  if (!isLive()) { for (const c of DEMO_COMPANIES) if (ids.includes(c.id)) out.set(c.id, { rating: c.rating, reviewCount: c.reviewCount, counted: c.reviewCount }); return out; }
  const demo = await showDemo();
  const data = read(await (await supabaseServer()).from('pros').select('id, company_id, status, is_demo').in('company_id', ids).in('status', ['verified', 'pending']).limit(2000));
  const team = ((data ?? []) as Row[]).filter((p) => (p.is_demo ? demo : p.status === 'verified'));
  const stats = await statsFor(team.map((p) => p.id));
  for (const id of ids) out.set(id, sumScore(team.filter((p) => p.company_id === id).map((p) => { const x = stats.get(p.id); return { rating: x?.rating != null ? Number(x.rating) : null, reviewCount: Number(x?.reviews ?? 0), counted: x?.counted != null ? Number(x.counted) : undefined }; })));
  return out;
}

/** An address with capital letters finds the company too, as for a pro: `slug` of the answer is the address its page moves to. */
export const getCompany = cache(async (typed: string): Promise<Company | null> => {
  const slug = typed.toLowerCase();
  if (!isLive()) return DEMO_COMPANIES.find((c) => c.slug === slug) ?? null;
  const sb = await supabaseServer();
  const data = read(await sb.from('companies').select('*').eq('slug', slug).maybeSingle());
  if (!data) return null;
  const c = mapCompany(data);
  // Only the company's own people (and admins) can open it before NovaFides checks it: even to them its number is not
  // "License verified" yet (the same rule as a technician's card).
  if (data.status !== 'verified') { c.license = null; c.licenseState = cslbNo(data.license_no) ? 'pending' : 'none'; }
  return teamScore(c, await listPros({ companySlug: slug }));
});

/** List cards carry no booked times (busy is empty). Where a count, a filter or a card says "free", the pros it would
 *  show get their booked times first, the same ones their profile uses, so nothing promises a taken slot. One call for
 *  up to 500 pros; a database without that call (older copy) is asked pro by pro, a few at a time. A pro whose times
 *  could not be read shows no free time. */
export async function withBusy(pros: Pro[]): Promise<Pro[]> {
  if (!isLive() || !pros.length) return pros;
  const sb = await supabaseServer();
  const busy = new Map<string, { start: string; end: string }[]>(pros.map((p) => [p.id, []]));
  const unknown = new Set<string>();
  for (let i = 0; i < pros.length; i += 500) {
    const part = pros.slice(i, i + 500);
    // One row per pro with its busy times for the next 15 days (0072): the API's 1000-row cap never cuts a list.
    const { data, error } = await sb.rpc('pros_busy_ranges', { p_ids: part.map((p) => p.id) });
    if (!error) {
      for (const row of (data ?? []) as { pro_id: string; ranges: [string, string][] | null }[]) {
        busy.set(row.pro_id, (row.ranges ?? []).map(([start, end]) => ({ start, end })));
      }
      continue;
    }
    for (let j = 0; j < part.length; j += 8) {
      await Promise.all(part.slice(j, j + 8).map(async (p) => {
        const r = await sb.rpc('pro_busy_ranges', { p_id: p.id });
        if (r.error) unknown.add(p.id); else busy.set(p.id, (r.data ?? []).map((b: Row) => ({ start: b.starts_at, end: b.ends_at })));
      }));
    }
  }
  return pros.map((p) => ({ ...p, busy: busy.get(p.id) ?? [], ...(unknown.has(p.id) ? { busyUnknown: true } : {}) }));
}

/** A client books at least two hours ahead: the pro then has an hour to confirm before the request closes by itself (an
 *  hour before the visit). The database keeps the same rule (0074 visit_time_problem). */
export const LEAD_MS = 2 * 36e5;
/** The times of a job the pro already has (`existing`: a time for an accepted quote, or moving a visit; a pause of new
 *  requests does not close them): how long it takes (0104), and the visit as the calendar keeps it now while it is moved, which is not in its way. */
export type SlotOpts = { existing?: boolean; hours?: number | null; own?: { at: string | null; hours: number | null } };
/** The weekdays the pro works on, by their weekly hours. */
const workDays = (pro: Pro): number[] => pro.availability.filter((a) => toMin(a.end) > toMin(a.start)).map((a) => a.weekday);
/** Whether a day off falls into a job of several days, by where it begins (lib/office-free). */
export const jobGaps = (pro: Pro, hours?: number | null) => restsIn(workDays(pro), hours);
/** Open 2-hour slots for the next 7 days (Pacific time), minus booked times. */
export function openSlots(pro: Pro, days = 7, opts: SlotOpts = {}): string[] {
  const out: string[] = [];
  if (!takesVisits(pro) && !opts.existing) return out; // paused, or no job they may take: no open times for new requests
  if (pro.busyUnknown) return out; // booked times unknown: no time is promised
  const now = Date.now();
  const len = (opts.hours ?? 2) * 36e5; const own = opts.own?.at ? new Date(opts.own.at).getTime() : 0, ownEnd = own + (opts.own?.hours ?? 2) * 36e5;
  const busy = pro.busy.map((b) => [new Date(b.start).getTime(), new Date(b.end).getTime()] as const).filter(([a, z]) => !(a === own && z === ownEnd));
  const taken = (s: number) => s === own || busy.some(([a, z]) => s < z && s + len > a); // the visit overlaps a busy range
  const seed = pro.slug.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const today = pacificParts(new Date()); const on = workDays(pro), skips = jobGaps(pro, opts.hours) === 'some';
  for (let d = 0; d < days; d++) {
    const wd = pacificParts(atPacific(today.y, today.m, today.d + d, 12)).weekday;
    if (skips && !startsWell(on, wd, opts.hours)) continue; // a day off would fall into the job, and it can begin on another day
    for (const { ms, h } of dayStarts(pro, today.y, today.m, today.d + d, wd, opts.hours)) {
      if (ms < now + LEAD_MS || taken(ms)) continue;
      if (!isLive() && (seed + d * 7 + h) % 5 < 2) continue; // demo: make schedules look real
      out.push(new Date(ms).toISOString());
    }
  }
  // Two rules on one day (a split day, or rules saved out of order) still give one list, earliest first, no repeats.
  return [...new Set(out)].sort();
}

/** A day's working hours as minutes from midnight: 8:30–12:00 gives visits from 8:30, never one before the pro starts. */
const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const dayRules = (pro: Pro, wd: number): [number, number][] =>
  pro.availability.filter((a) => a.weekday === wd).map((a) => [toMin(a.start), toMin(a.end)] as [number, number]).sort((a, b) => a[0] - b[0]);
/** The visit starts of one day (Pacific) by the pro's hours, for the open times and the calendar alike. */
const dayStarts = (pro: Pro, y: number, m: number, d: number, wd: number, hours?: number | null) => visitStarts(y, m, d, dayRules(pro, wd), hours);

export type DayCell = { key: string; iso: string; state: 'free' | 'part' | 'full' | 'off' | 'gap' | 'over' | 'unknown'; slots: string[] };
/** The next days for the booking calendar: free, partly booked, fully booked or a day off, with the open times of each day;
 *  'gap': a working day, but a job as long as this one would run over a day off from there;
 *  "unknown" when the pro's booked times could not be read (no day is called full that may be free). */
export function dayGrid(pro: Pro, days = 14, opts: SlotOpts = {}): DayCell[] {
  const open = new Set(openSlots(pro, days, opts)); const closed = !takesVisits(pro) && !opts.existing; const now = Date.now(); const today = pacificParts(new Date()); const out: DayCell[] = [];
  const on = workDays(pro), skips = jobGaps(pro, opts.hours) === 'some';
  for (let d = 0; d < days; d++) {
    const noon = atPacific(today.y, today.m, today.d + d, 12); const p = pacificParts(noon);
    const day = dayStarts(pro, today.y, today.m, today.d + d, p.weekday, opts.hours); const all = day.filter((x) => x.ms >= now + LEAD_MS).map((x) => new Date(x.ms).toISOString());
    const slots = all.filter((x) => open.has(x));
    out.push({ key: `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`, iso: noon.toISOString(), slots,
      // a working day whose last start has passed (or is less than two hours away) is over for new visits, not a day off
      state: closed || !day.length ? 'off' : skips && !startsWell(on, p.weekday, opts.hours) ? 'gap' : !all.length ? 'over' : pro.busyUnknown ? 'unknown' : !slots.length ? 'full' : slots.length < all.length ? 'part' : 'free' });
  }
  return out;
}

const WDN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The day grid with labels in the reader's language, ready for the SlotPicker. */
export function dayViews(pro: Pro, tr: ((s: string) => string) & { lang?: string }, days = 14, opts: SlotOpts = {}) {
  const L = tr.lang ?? 'en'; // 24-hour clock and "21.12" in Russian
  return dayGrid(pro, days, opts).map((d, i) => { const p = pacificParts(new Date(d.iso)); return { key: d.key, top: i === 0 ? tr('Today') : i === 1 ? tr('Tomorrow') : tr(WDN[p.weekday]), date: dayMonth(p.m, p.d, L), state: d.state,
    slots: d.slots.map((x) => { const q = pacificParts(new Date(x)); return { iso: x, label: clockText(q.h, q.min, L) }; }) }; });
}
