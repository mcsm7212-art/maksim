import 'server-only';
import raw from './house.json';
import { serviceById, type Trade } from './catalog';
import { svcName, type Lang } from './i18n-base';
import type { Danger, Door, Guide, HouseData, Problem, Room, Thing } from '@/components/house/types';

/**
 * The house picture's words and points. lib/house.json holds everything in three languages ([en, es, ru]); this file
 * hands out one language. A problem always leads to a job of the catalog by its id, so its list holds the right trade.
 * No prices and nothing about licenses here (the owner's rules for the home page): the list shows only pros who may
 * take the job.
 */
type W = [string, string, string];
type RawP = Omit<Problem, 'n' | 'h'> & { n: W; h?: W };
type RawZ = Omit<Thing, 'n' | 'p' | 'tr' | 'w'> & { n: W; p: RawP[]; w?: [W, number, number, number, number] };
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
  'also-kitchen': ['Also in the kitchen:', 'También en la cocina:', 'Ещё на кухне:'], 'also-bathroom': ['Also in the bathroom:', 'También en el baño:', 'Ещё в ванной:'],
  'also-living-room': ['Also in the living room:', 'También en la sala:', 'Ещё в гостиной:'], 'also-entryway': ['Also in the entryway:', 'También en la entrada:', 'Ещё в прихожей:'],
  'also-garage': ['Also in the garage:', 'También en el garaje:', 'Ещё в гараже:'],
  hot: ['hot', 'caliente', 'горячая'], cold: ['cold', 'fría', 'холодная'], open: ['open', 'abierta', 'открыто'], closed: ['closed', 'cerrada', 'закрыто'],
  main: ['main valve', 'llave principal', 'главный кран'], regulator: ['pressure regulator', 'regulador de presión', 'регулятор давления'],
  bypass: ['both handles to BYPASS', 'las dos manijas en BYPASS', 'обе ручки в BYPASS'], chain: ['chain', 'cadena', 'цепочка'], flapper: ['flapper', 'flapper', 'флаппер'],
  fill: ['fill valve', 'válvula de llenado', 'наливной клапан'], overflow: ['overflow tube', 'tubo de rebose', 'перелив'], low: ['low water', 'poca agua', 'мало воды'],
};
export const houseLabels = (lang: Lang): Record<string, string> => Object.fromEntries(Object.entries(LABELS).map(([k, w]) => [k, w[li(lang)]]));

/** The trade all jobs of a thing belong to (its "something else" words are searched inside this trade), if it is one. */
const tradeOf = (z: RawZ): Trade | undefined => { const t = new Set(z.p.map((p) => serviceById(p.s)?.trade)); return t.size === 1 ? [...t][0] : undefined; };
const thingIn = ({ w, ...z }: RawZ, i: number): Thing => ({ ...z, n: z.n[i], ...(w ? { w: { n: w[0][i], x: w[1], y: w[2], dx: w[3], dy: w[4] } } : {}), tr: tradeOf(z), p: z.p.map(({ h, e, ...p }) => ({ ...p, n: p.n[i] })) });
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

/** What no room shows: two lists in words under the picture. With the rooms they reach every job of the catalog (tests/unit/house.test.ts). */
const MORE: { id: string; n: W; s: string[] }[] = [
  { id: 'outside', n: ['Outside the house', 'Afuera de la casa', 'Снаружи дома'], s: ['gutter-cleaning', 'pressure-washing', 'fence-and-gate-repair', 'new-fence-installation', 'deck-board-replacement-small-area', 'deck-building', 'concrete-patio-or-driveway', 'roof-repair', 'siding-repair', 'handrail-installation',
    'outdoor-and-landscape-lighting', 'outdoor-outlet-weatherproof', 'holiday-lights-installation', 'hot-tub-or-spa-wiring', 'outdoor-furniture-and-grill-assembly', 'kids-playset-assembly', 'outdoor-spigot-hose-bib-replacement', 'main-sewer-line-clearing', 'sewer-camera-inspection', 'hydro-jetting', 'sewer-line-repair-replacement', 'cleanout-installation', 'water-service-line-replacement-meter-to-house', 'backflow-preventer-testing'] },
  { id: 'whole', n: ['The whole house', 'Toda la casa', 'Весь дом'], s: ['leak-detection', 'slab-leak-repair', 'pressure-regulator-prv-replacement', 'whole-house-repipe-pex-copper', 'gas-line-installation-extension', 'sump-pump-installation-repair', 'tankless-flush-and-descaling', 'electrical-safety-inspection', 'breaker-replacement', 'subpanel-installation', 'whole-home-surge-protector', 'generator-transfer-switch-or-interlock', 'home-battery-backup-preparation', 'room-rewiring', 'knob-and-tube-wiring-replacement', 'aluminum-wiring-remediation',
    'interior-door-replacement-pre-hung', 'wallpaper-removal-small-area', 'bed-or-wardrobe-assembly', 'exercise-equipment-assembly', 'childproofing', 'hvac-filter-replacement', 'drywall-installation-whole-room', 'interior-wall-removal', 'room-addition', 'garage-conversion', 'adu-construction', 'foundation-repair', 'structural-framing-repair'] },
];
export const houseMore = (lang: Lang) => MORE.map((m) => ({ id: m.id, n: m.n[li(lang)], l: m.s.map((id) => serviceById(id)).filter((s) => s !== undefined).map((s) => ({ id: s.id, n: svcName(s, lang) })) }));

export type HouseSpot = {
  /** kitchen.sink */ at: string; room: { id: string; n: string }; thing: { id: string; n: string; tr?: Trade; g?: string };
  /** The problem that was tapped, in the client's words; e: its job is only the closest one (types.ts). */ p?: { id: string; s: string; n: string; d?: Danger; h?: string; e?: 1 | 2 };
  /** Other problems of the same thing, for a tap to the next list. */ others: { id: string; s: string; n: string }[];
};
/** What ?h= says: "kitchen.sink" or "kitchen.sink.drip". Anything unknown gives null, and the page works without it. */
export function houseSpot(h: string | string[] | undefined, lang: Lang): HouseSpot | null {
  const [r, z, p] = (typeof h === 'string' ? h : '').split('.'), i = li(lang);
  const room = H.rooms.find((x) => x.id === r), thing = room?.z.find((x) => x.id === z); if (!room || !thing) return null;
  const q = thing.p.find((x) => x.id === p);
  return {
    at: `${room.id}.${thing.id}`, room: { id: room.id, n: room.n[i] }, thing: { id: thing.id, n: thing.n[i], tr: tradeOf(thing), g: thing.g },
    p: q && { id: q.id, s: q.s, n: q.n[i], d: q.d, h: q.h?.[i], e: q.e },
    others: thing.p.filter((x) => x !== q).map((x) => ({ id: x.id, s: x.s, n: x.n[i] })),
  };
}
