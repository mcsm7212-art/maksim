import 'server-only';
import { CITIES, fold, locCity } from './areas';
import { TRADE_KEYS, type Trade } from './catalog';
import { nameFit, plainName } from './find-name';
import { ownFit } from './find-own';
import { ofTrade } from './find-typing';
import { covers, miles, placeOf, proPoint, type Place } from './geo';
import type { T } from './i18n-base';
import { licenseOf, ownTrade as tradeSaid } from './license-of';
import { read } from './read';
import { asFriend, FRIEND_COLS, proHints, type Friend, type Hint } from './social';
import { supabaseServer } from './supabase/server';
import { placeIn, whoAsked } from './who-asked';

/** What was asked: one box (a name, a trade or a town, in any of the three languages) and two lists to pick from.
 *  `trade`: one of the four, or an own trade as "own:Roofing". */
export type ProQuery = { text: string; trade: string; city: string };
export type FoundPro = { f: Friend; mi: number | null } & Hint;
export type ProSearch = {
  /** null: nothing was asked */ found: FoundPro[] | null; /** more fit than the list shows */ more: boolean;
  /** the town asked for: miles are counted from it, else from me */ city: string | null; /** nobody works in that town: these are the closest to it */ closest: boolean;
  near: FoundPro[]; /** my own town is not known, so nothing can be "near me" */ noPlace: boolean;
  /** own trades of the pros on the site (not the four), for the list to pick from */ own: string[];
};
export const OWN = 'own:';

/* eslint-disable @typescript-eslint/no-explicit-any */
const COLS = 'id, display_name, business_name, trade, custom_trade, area, base_lat, base_lng, service_radius_mi, service_polygon, online_area, online_lat, online_lng, online_radius_mi, online_until, license_no, license_status, company:companies(name, license_no, status), own:pro_custom_services(name, needs_approval)';
const placeOfRow = (p: any) => {
  const on = Boolean(p.online_until && new Date(p.online_until) > new Date());
  return { area: p.area ?? '', onlineArea: on ? p.online_area : null,
    onlineSpot: on && p.online_lat != null && p.online_lng != null ? { lat: Number(p.online_lat), lng: Number(p.online_lng), radius: Number(p.online_radius_mi ?? 10) } : null,
    serviceArea: p.base_lat != null && p.base_lng != null ? { lat: Number(p.base_lat), lng: Number(p.base_lng), radius: Number(p.service_radius_mi ?? 15), polygon: Array.isArray(p.service_polygon) ? p.service_polygon : null } : null };
};
const firm = (p: any) => { const c = Array.isArray(p.company) ? p.company[0] : p.company; return c?.status === 'verified' ? c.name : p.business_name; };
/** "roofer" and "Roofing", "кровельщик" and «Кровля»: the same first letters of a word (four at least). */
const sameTrade = (typed: string, names: string[]) => {
  const w = fold(typed).split(/[^\p{L}]+/u).filter((x) => x.length >= 4).map((x) => x.slice(0, Math.max(4, Math.min(5, x.length - 3))));
  return w.length > 0 && names.some((n) => fold(n).split(/[^\p{L}]+/u).some((x) => w.some((a) => x.startsWith(a))));
};
/** Every checked pro but me: the database gives 1000 rows at a time. */
const everyone = async (sb: Awaited<ReturnType<typeof supabaseServer>>, uid: string) => {
  const out: any[] = [];
  for (let i = 0; i < 20; i++) {
    const data = read(await sb.from('pros').select(COLS).eq('status', 'verified').eq('is_demo', false).neq('id', uid).order('display_name').order('id').range(i * 1000, i * 1000 + 999)) ?? [];
    out.push(...data); if (data.length < 1000) break;
  }
  return out;
};
const point = (name: string | null): Place | null => { const c = name ? CITIES.find((x) => x.name === name) : null; return c ? { lat: c.lat, lng: c.lon, name: c.name } : placeOf(name); };

/**
 * Colleagues for the friends page: the ones asked for (by name, trade, town, or several of them together), the nearest first,
 * and the nearest pros I have in none of my lists. `skip`: who is in my lists already; `others`: only trades that are not mine
 * ("Pros I need"). A pro with a block between us is in neither list.
 */
export async function findPros({ uid, q, skip, others, tr }: { uid: string; q: ProQuery; skip: Set<string>; others: boolean; tr: T }): Promise<ProSearch> {
  const sb = await supabaseServer();
  const [rows, mine] = await Promise.all([
    everyone(sb, uid),
    sb.from('pros').select(COLS).eq('id', uid).maybeSingle().then((r) => read<any>(r)),
  ]);
  // (a trade in one's own words counts here as their page shows it: not when it claims a license there is none of)
  const all = rows.map((p) => ({ p: { ...p, custom_trade: tradeSaid(p.custom_trade, licenseOf(p).license) }, at: placeOfRow(p) }));
  const own = [...new Set(all.filter((r) => r.p.trade === 'other' && r.p.custom_trade).map((r) => r.p.custom_trade as string))].sort((a, b) => a.localeCompare(b)).slice(0, 40);
  const me = mine ? proPoint(placeOfRow(mine)) : null;

  // what was asked, in words and in the lists; a choice in a list is stronger than the words
  // ("plumber Martinez" is the colleague called Martinez when there is one of that trade, and a plumber in Martinez when there is none)
  const text = q.text.trim().slice(0, 60), said = text ? placeIn(text) : null, person = Boolean(said?.maybe) && all.some(({ p }) => nameFit(said!.maybe!, [p.display_name]) >= 3 && ofTrade(said!.rest, { trade: p.trade, custom: p.custom_trade }));
  const who = text && !person ? whoAsked(text) : null;
  let rest = who ? '' : text, trade: Trade | null = who?.trade ?? null, city = q.city || (who?.loc ? locCity(who.loc) ?? who.loc : ''), ownTrade = q.trade.startsWith(OWN) ? q.trade.slice(OWN.length) : '';
  const at = rest && !person ? placeIn(rest) : null; if (at) { city ||= locCity(at.loc) ?? at.loc; rest = at.rest; }
  if (TRADE_KEYS.includes(q.trade as Trade)) trade = q.trade as Trade;
  const byName = (words: string) => new Map(all.flatMap(({ p }) => {
    const fit = Math.max(nameFit(words, [p.display_name, firm(p)]), plainName(words).length >= 2 && plainName(p.display_name).includes(plainName(words)) ? 1 : 0);
    return fit ? [[p.id as string, fit] as const] : [];
  }));
  let names = rest ? byName(rest) : null; const inTrade = new Set<string>();
  if (rest && !names!.size) { // "plumber Max", "Макс электрик": a trade beside a name
    const w = rest.split(/\s+/), t = w.map((x) => whoAsked(x)?.trade ?? null), left = w.filter((_, i) => !t[i]).join(' ');
    if (left && t.some(Boolean)) { trade ??= t.find(Boolean)!; names = byName(left); }
  }
  // Trades and jobs in the pros' own words: "roofer", "chimney cleaning".
  if (rest) for (const { p } of all) {
    const own = { trade: p.trade === 'other' ? p.custom_trade ?? null : null, jobs: ((p.own ?? []) as any[]).filter((x) => !x.needs_approval).map((x) => x.name as string) };
    if ((own.trade && sameTrade(rest, [own.trade, tr(own.trade)])) || ownFit(rest, own) !== undefined) inTrade.add(p.id);
  }
  // a California town that is not in our list ("Los Gatos"), when it is nobody's name or trade
  if (rest && !names?.size && !inTrade.size && !city) { const x = placeOf(rest); if (x) { city = x.name; rest = ''; names = null; } }
  const from = point(city || null) ?? me; const asked = Boolean(text || trade || ownTrade || city);

  const mi = (at: ReturnType<typeof placeOfRow>, a: { lat: number; lng: number } | null) => { const b = a && proPoint(at); return a && b ? miles(a, b) : null; };
  const up = (a: number | null, b: number | null) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : a - b);
  const fits = !asked ? [] : all.map((r) => ({ ...r, mi: mi(r.at, from), fit: names?.get(r.p.id) ?? 0 }))
    .filter(({ p, fit }) => (!rest || fit > 0 || inTrade.has(p.id)) && (!trade || p.trade === trade) && (!ownTrade || (p.trade === 'other' && p.custom_trade === ownTrade)))
    .sort((a, b) => b.fit - a.fit || up(a.mi, b.mi) || a.p.display_name.localeCompare(b.p.display_name));
  // in a town: works there, or is close to it; when nobody is, the closest ones are better than an empty list
  const there = !city ? fits : fits.filter(({ at, mi: d }) => { const cov = covers(at, from); return cov === true || (d != null && d <= (cov === null ? 25 : 10)); });
  const closest = Boolean(city) && !there.length && fits.length > 0, hits = closest ? fits.filter((r) => r.mi != null).slice(0, 5) : there;

  const sameAsMe = (p: any) => p.trade === mine?.trade && (p.custom_trade ?? '') === (mine?.custom_trade ?? '');
  const close = asked || !me ? [] : all.map((r) => ({ ...r, mi: mi(r.at, me) })).filter((r) => r.mi != null && r.mi <= 40 && !skip.has(r.p.id) && !(others && sameAsMe(r.p)))
    .sort((a, b) => up(a.mi, b.mi)).slice(0, 40);

  const list = async (rows: { p: any; mi: number | null }[], n: number, order?: (a: FoundPro, b: FoundPro) => number) => {
    const hints = await proHints(rows.map((r) => r.p.id)); const some = rows.filter((r) => hints.has(r.p.id)); if (!some.length) return [];
    const full = read(await sb.from('pros').select(FRIEND_COLS).in('id', some.map((r) => r.p.id)));
    const out = some.flatMap((r) => { const p = ((full ?? []) as any[]).find((x) => x.id === r.p.id); return p ? [{ f: asFriend(p, 'outgoing'), mi: r.mi == null ? null : Math.round(r.mi), ...hints.get(r.p.id)! }] : []; });
    return (order ? out.sort(order) : out).slice(0, n);
  };
  const [found, near] = await Promise.all([asked ? list(hits.slice(0, 60), 20) : null, list(close, 5, (a, b) => up(a.mi, b.mi) || b.common - a.common)]);
  return { found, more: Boolean(found && hits.length > 20 && found.length === 20), city: city ? (point(city)?.name ?? city) : null, closest, near, noPlace: !me, own };
}
/** The address of a search, to come back to it after a button. */
export const findHref = (tab: 'friends' | 'helpers', q: ProQuery) => `/friends?${new URLSearchParams({ tab, ...(q.text ? { find: q.text } : {}), ...(q.trade ? { trade: q.trade } : {}), ...(q.city ? { city: q.city } : {}) })}`;
