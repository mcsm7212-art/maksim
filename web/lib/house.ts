import 'server-only';
import raw from './house.json';
import { serviceById, type Trade } from './catalog';
import type { Lang } from './i18n-base';
import type { Danger, Door, Guide, HouseData, Problem, Room, Thing } from '@/components/house/types';

/**
 * The house picture's words and points. lib/house.json holds everything in three languages ([en, es, ru]); this file
 * hands out one language. A problem always leads to a job of the catalog by its id, so its list holds the right trade.
 * No prices and nothing about licenses here (the owner's rules for the home page): the list shows only pros who may
 * take the job.
 */
type W = [string, string, string];
type RawP = Omit<Problem, 'n' | 'h'> & { n: W; h?: W };
type RawZ = Omit<Thing, 'n' | 'p' | 'tr'> & { n: W; p: RawP[] };
type RawG = Omit<Guide, 't' | 's' | 'w'> & { t: W; s: W[]; w?: W };
const H = raw as unknown as { rooms: { id: string; n: W; nav?: Door[]; z: RawZ[] }[]; guides: RawG[] };
const li = (lang: Lang) => (lang === 'es' ? 1 : lang === 'ru' ? 2 : 0);

export const HOUSE_ROOMS = H.rooms.map((r) => r.id);
export const HOUSE_FIRST = 'kitchen';
/** Words on the picture itself: moves between rooms and labels over the photos. */
const LABELS: Record<string, W> = {
  'go-kitchen': ['To the kitchen', 'A la cocina', 'На кухню'], 'go-bathroom': ['To the bathroom', 'Al baño', 'В ванную'],
  'go-living-room': ['To the living room', 'A la sala', 'В гостиную'], 'go-entryway': ['To the entryway', 'A la entrada', 'В прихожую'],
  'go-garage': ['To the garage', 'Al garaje', 'В гараж'],
  'all-kitchen': ['Whole kitchen', 'Toda la cocina', 'Вся кухня'], 'all-bathroom': ['Whole bathroom', 'Todo el baño', 'Вся ванная'],
  'all-living-room': ['Whole living room', 'Toda la sala', 'Вся гостиная'], 'all-entryway': ['Whole entryway', 'Toda la entrada', 'Вся прихожая'],
  'all-garage': ['Whole garage', 'Todo el garaje', 'Весь гараж'],
  hot: ['hot', 'caliente', 'горячая'], cold: ['cold', 'fría', 'холодная'], open: ['open', 'abierta', 'открыто'], closed: ['closed', 'cerrada', 'закрыто'],
  main: ['main valve', 'llave principal', 'главный кран'], regulator: ['pressure regulator', 'regulador de presión', 'регулятор давления'],
  bypass: ['both handles to BYPASS', 'las dos manijas en BYPASS', 'обе ручки в BYPASS'], chain: ['chain', 'cadena', 'цепочка'], flapper: ['flapper', 'flapper', 'флаппер'],
  fill: ['fill valve', 'válvula de llenado', 'наливной клапан'], overflow: ['overflow tube', 'tubo de rebose', 'перелив'], low: ['low water', 'poca agua', 'мало воды'],
};
export const houseLabels = (lang: Lang): Record<string, string> => Object.fromEntries(Object.entries(LABELS).map(([k, w]) => [k, w[li(lang)]]));

/** The trade all jobs of a thing belong to (its "something else" words are searched inside this trade), if it is one. */
const tradeOf = (z: RawZ): Trade | undefined => { const t = new Set(z.p.map((p) => serviceById(p.s)?.trade)); return t.size === 1 ? [...t][0] : undefined; };
const thingIn = (z: RawZ, i: number): Thing => ({ ...z, n: z.n[i], tr: tradeOf(z), p: z.p.map(({ h, ...p }) => ({ ...p, n: p.n[i] })) });
export function houseRoom(id: string, lang: Lang): Room | null {
  const r = H.rooms.find((x) => x.id === id), i = li(lang);
  return r ? { id: r.id, n: r.n[i], ...(r.nav ? { nav: r.nav } : {}), z: r.z.map((z) => thingIn(z, i)) } : null;
}
export const houseRoomNames = (lang: Lang) => H.rooms.map((r) => ({ id: r.id, n: r.n[li(lang)] }));
const guideIn = (g: RawG, i: number): Guide => ({ ...g, t: g.t[i], s: g.s.map((s) => s[i]), w: g.w?.[i] });
/** Only the names of the shut-off guides: the steps come with the other rooms. */
export const houseGuideNames = (lang: Lang): Guide[] => H.guides.map((g) => ({ id: g.id, t: g.t[li(lang)], s: [] }));
export const houseGuide = (id: string | undefined, lang: Lang): Guide | null => { const g = H.guides.find((x) => x.id === id); return g ? guideIn(g, li(lang)) : null; };
export const houseAll = (lang: Lang): HouseData => ({
  rooms: H.rooms.map((r) => houseRoom(r.id, lang)!), guides: H.guides.map((g) => guideIn(g, li(lang))), labels: houseLabels(lang),
});

export type HouseSpot = {
  /** kitchen.sink */ at: string; room: { id: string; n: string }; thing: { id: string; n: string; tr?: Trade; g?: string };
  /** The problem that was tapped, in the client's words. */ p?: { id: string; s: string; n: string; d?: Danger; h?: string };
  /** Other problems of the same thing, for a tap to the next list. */ others: { id: string; s: string; n: string }[];
};
/** What ?h= says: "kitchen.sink" or "kitchen.sink.drip". Anything unknown gives null, and the page works without it. */
export function houseSpot(h: string | string[] | undefined, lang: Lang): HouseSpot | null {
  const [r, z, p] = (typeof h === 'string' ? h : '').split('.'), i = li(lang);
  const room = H.rooms.find((x) => x.id === r), thing = room?.z.find((x) => x.id === z); if (!room || !thing) return null;
  const q = thing.p.find((x) => x.id === p);
  return {
    at: `${room.id}.${thing.id}`, room: { id: room.id, n: room.n[i] }, thing: { id: thing.id, n: thing.n[i], tr: tradeOf(thing), g: thing.g },
    p: q && { id: q.id, s: q.s, n: q.n[i], d: q.d, h: q.h?.[i] },
    others: thing.p.filter((x) => x !== q).map((x) => ({ id: x.id, s: x.s, n: x.n[i] })),
  };
}
