// The house picture (lib/house.json, lib/house.ts). Run: npx tsx --conditions=react-server tests/unit/house.test.ts
import { SERVICES, serviceById } from '../../lib/catalog';
import { houseAll, houseGuideNames, houseLabels, houseMore, houseRoom, houseSpot, HOUSE_FIRST, HOUSE_ROOMS } from '../../lib/house';
import type { Lang } from '../../lib/i18n-base';
import { rowsOf } from '../../components/house/rows';

let bad = 0; const ok = (name: string, wrong: string[] | boolean) => { const w = wrong === true ? [] : wrong === false ? ['no'] : wrong; if (w.length) bad++; console.log(`${w.length ? 'FAIL' : 'ok  '} ${name}${w.length ? `: ${w.slice(0, 8).join('; ')}` : ''}`); };
const LANGS: Lang[] = ['en', 'es', 'ru'];
const all = houseAll('en'), things = all.rooms.flatMap((r) => r.z.map((z) => ({ r, z, at: `${r.id}.${z.id}` }))), rows = things.flatMap((t) => t.z.p.map((p, i) => ({ ...t, p, i, id: `${t.at}.${p.id}` })));

ok('five rooms, the kitchen first', HOUSE_ROOMS.length === 5 && HOUSE_FIRST === 'kitchen' && all.rooms.every((r) => r.z.length > 0));
ok('every row leads to a job of the catalog', rows.filter((x) => !serviceById(x.p.s)).map((x) => `${x.id} → ${x.p.s}`));
ok('no two things of a room and no two rows of a thing share an id', [...all.rooms.filter((r) => new Set(r.z.map((z) => z.id)).size !== r.z.length).map((r) => r.id), ...things.filter((t) => new Set(t.z.p.map((p) => p.id)).size !== t.z.p.length).map((t) => t.at)]);
ok('the address of a tap (?h=…) is read back as the same row and job', rows.filter((x) => { const s = houseSpot(x.id, 'en'); return s?.p?.id !== x.p.id || s.p.s !== x.p.s || s.room.id !== x.r.id || s.thing.id !== x.z.id; }).map((x) => x.id));
ok('an unknown address gives nothing', [undefined, '', 'attic', 'kitchen', 'kitchen.piano', 'constructor.sink'].every((h) => houseSpot(h, 'en') === null) && houseSpot('kitchen.sink.nothing', 'en')?.p === undefined);

// The rooms and the two lists of words under the picture reach the whole catalog.
const reached = new Set([...rows.map((x) => x.p.s), ...houseMore('en').flatMap((m) => m.l.map((s) => s.id))]);
ok(`all ${SERVICES.length} jobs of the catalog are reached`, SERVICES.filter((s) => !reached.has(s.id)).map((s) => s.id));
ok('the word lists name only jobs of the catalog, none twice', houseMore('en').flatMap((m) => { const n = m.l.map((s) => s.id); return n.filter((x, i) => n.indexOf(x) !== i || !serviceById(x)); }));

// An opened thing: what replaces or installs it, then what is broken (a danger first), then other work; a row's number is its place.
ok('the row that replaces a thing stands first, the broken ones next, other work last', things.filter(({ z }) => { const k = z.p.map((p) => (p.k === 1 ? 0 : p.k === 2 ? 2 : 1)); return k.some((x, i) => i > 0 && x < k[i - 1]); }).map((t) => t.at));
ok('the groups keep every row once, in the order of the numbers', things.filter(({ z }) => rowsOf(z).flatMap((g) => g.l.map((x) => x.i)).join() !== z.p.map((_, i) => i).join()).map((t) => t.at));
ok('a danger (gas, sparks) stands first among the broken rows', things.filter(({ z }) => { const b = z.p.filter((p) => !p.k); const d = b.map((p) => p.d === 'gas' || p.d === 'elec'); return d.some((x, i) => x && d.slice(0, i).includes(false)); }).map((t) => t.at));
ok('a heading stands only over a group with rows', things.filter(({ z }) => rowsOf(z).some((g) => !g.l.length) || (rowsOf(z).length === 1 && rowsOf(z)[0].h === 'more')).map((t) => t.at));
const first = (at: string) => { const [r, z] = at.split('.'); return all.rooms.find((x) => x.id === r)!.z.find((x) => x.id === z)!.p[0]; };
ok('faucet, toilet, water heater, outlet, switch: "replace" is the first row', [['kitchen.sink', 'faucet-replacement'], ['bathroom.toilet', 'toilet-installation-replacement'], ['garage.heater', 'tank-water-heater-replacement'], ['kitchen.outlet', 'outlet-replacement'], ['kitchen.switch', 'light-switch-or-dimmer-replacement']]
  .filter(([at, s]) => first(at).s !== s || first(at).k !== 1).map(([at]) => at));
ok('gas and sparks lead to a job that is made for them', rows.filter((x) => (x.p.d === 'gas' && x.p.s !== 'gas-leak-detection-and-repair') || (x.p.d === 'elec' && serviceById(x.p.s)?.trade !== 'electrical')).map((x) => `${x.id} → ${x.p.s}`));

// The owner's rules for the home page: no prices, no license words, all three languages complete.
const words = (lang: Lang) => { const a = houseAll(lang); return [...a.rooms.flatMap((r) => [r.n, ...r.z.flatMap((z) => [z.n, z.w?.n ?? '', ...z.p.flatMap((p) => [p.n, (houseSpot(`${r.id}.${z.id}.${p.id}`, lang)?.p?.h) ?? ''])])]), ...a.guides.flatMap((g) => [g.t, ...g.s, g.w ?? '']), ...Object.values(houseLabels(lang)), ...houseMore(lang).map((m) => m.n)]; };
for (const lang of LANGS) {
  const w = words(lang);
  ok(`${lang}: no price and nothing about licenses in the picture`, w.filter((x) => /\$|licen[cs]|лиценз|cslb/i.test(x)));
  ok(`${lang}: every word is there`, w.filter((x) => typeof x !== 'string' || x !== x.trim()));
  ok(`${lang}: every room, thing and row has a name`, houseAll(lang).rooms.flatMap((r) => [r.n ? '' : r.id, ...r.z.flatMap((z) => [z.n ? '' : `${r.id}.${z.id}`, ...z.p.map((p) => (p.n ? '' : `${r.id}.${z.id}.${p.id}`))])]).filter(Boolean));
}
ok('Russian words are Russian, Spanish ones are not English', rows.filter((x) => { const ru = houseSpot(x.id, 'ru')!.p!.n, es = houseSpot(x.id, 'es')!.p!.n; return !/[а-яё]/i.test(ru) || es === x.p.n; }).map((x) => x.id).filter((id) => !/\.tankless$/.test(id)));
ok('two rows of one thing never read the same', LANGS.flatMap((lang) => houseAll(lang).rooms.flatMap((r) => r.z.flatMap((z) => { const n = z.p.map((p) => p.n); return n.filter((x, i) => n.indexOf(x) !== i).map((x) => `${lang} ${r.id}.${z.id}: ${x}`); }))));

// The shut-off guides that things point to exist, with steps in every language.
ok('every guide a thing points to exists and has steps', LANGS.flatMap((lang) => things.filter((t) => t.z.g && !houseAll(lang).guides.some((g) => g.id === t.z.g && g.s.length > 1)).map((t) => `${lang} ${t.at}`)));
ok('guides have names on the home page', houseGuideNames('ru').every((g) => g.t.length > 3));
ok('a room by its address', houseRoom('garage', 'es')?.n === 'Garaje' && houseRoom('nowhere', 'en') === null);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
