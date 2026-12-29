// The house picture (lib/house.json, lib/house.ts). Run: npx tsx --conditions=react-server tests/unit/house.test.ts
import { SERVICES, serviceById } from '../../lib/catalog';
import { houseAll, houseGuideNames, houseLabels, houseMore, houseRoom, houseSpot, HOUSE_FIRST, HOUSE_ROOMS } from '../../lib/house';
import type { Lang } from '../../lib/i18n-base';
import { existsSync, readdirSync } from 'node:fs';
import { roomPicture, tilePicture } from '../../components/house/pictures';
import { overlay } from '../../components/house/draw';
import { rowsOf } from '../../components/house/rows';

let bad = 0; const ok = (name: string, wrong: string[] | boolean) => { const w = wrong === true ? [] : wrong === false ? ['no'] : wrong; if (w.length) bad++; console.log(`${w.length ? 'FAIL' : 'ok  '} ${name}${w.length ? `: ${w.slice(0, 8).join('; ')}` : ''}`); };
const LANGS: Lang[] = ['en', 'es', 'ru'];
const all = houseAll('en'), things = all.rooms.flatMap((r) => r.z.map((z) => ({ r, z, at: `${r.id}.${z.id}` }))), rows = things.flatMap((t) => t.z.p.map((p, i) => ({ ...t, p, i, id: `${t.at}.${p.id}` })));

ok('five rooms, the kitchen first', HOUSE_ROOMS.length === 5 && HOUSE_FIRST === 'kitchen' && all.rooms.every((r) => r.z.length > 0));
ok('every row leads to a job of the catalog', rows.filter((x) => !serviceById(x.p.s)).map((x) => `${x.id} → ${x.p.s}`));
ok('no two things of a room and no two rows of a thing share an id', [...all.rooms.filter((r) => new Set(r.z.map((z) => z.id)).size !== r.z.length).map((r) => r.id), ...things.filter((t) => new Set(t.z.p.map((p) => p.id)).size !== t.z.p.length).map((t) => t.at)]);
ok('the address of a tap (?h=…) is read back as the same row and job', rows.filter((x) => { const s = houseSpot(x.id, 'en'); return s?.p?.id !== x.p.id || s.p.s !== x.p.s || s.room.id !== x.r.id || s.thing.id !== x.z.id; }).map((x) => x.id));
ok('an unknown address gives nothing', [undefined, '', 'attic', 'kitchen', 'kitchen.piano', 'constructor.sink'].every((h) => houseSpot(h, 'en') === null) && houseSpot('kitchen.sink.nothing', 'en')?.p === undefined);
ok('the preview and search agree about exact and related jobs', rows.filter((x) => x.p.e !== houseSpot(x.id, 'en')?.p?.e).map((x) => x.id));

// Existing issue URLs remain useful when the garage gains new service options.
const garageJobs = [
  ['utilitySink.valves', 'shut-off-valve-replacement'],
  ['washer.new', 'washing-machine-hookup'], ['washer.hose', 'washing-machine-hookup'], ['washer.hoses', 'washing-machine-hookup'],
  ['washer.drain', 'sink-tub-or-shower-drain-clearing'],
  ['softener.new', 'water-filtration-or-softener-installation'], ['softener.service', 'plumbing-diagnostic-visit'],
  ['softener.filter', 'water-filtration-or-softener-installation'], ['softener.cartridge', 'water-filtration-or-softener-installation'],
] as const;
ok('the garage keeps appliance, hose, drain, valve and filter choices distinct in each language', LANGS.flatMap((lang) => garageJobs.flatMap(([id, svc]) => {
  const path = `garage.${id}`, p = houseSpot(path, lang)?.p;
  const pin = houseRoom('garage', lang)?.z.find((z) => z.id === id.split('.')[0])?.p.find((x) => x.id === id.split('.')[1]);
  return p && pin && p.s === svc && pin.s === svc && pin.n === p.n && serviceById(svc)?.trade === 'plumbing' ? [] : [`${lang} ${id}`];
})));
ok('dishwasher symptoms point to related plumbing work with a note for appliance issues', LANGS.flatMap((lang) =>
  ['leak', 'drain'].filter((id) => {
    const p = houseSpot(`kitchen.dishwasher.${id}`, lang)?.p;
    return p?.e !== 2 || !p.h;
  }).map((id) => `${lang} ${id}`)));
const garageRow = (id: string) => rows.find((x) => x.id === `garage.${id}`)?.p;
ok('related garage jobs explain the specific work on the search page', LANGS.flatMap((lang) =>
  ['washer.hoses', 'washer.drain', 'softener.cartridge'].filter((id) => garageRow(id)?.e !== 2 || !houseSpot(`garage.${id}`, lang)?.p?.h).map((id) => `${lang} ${id}`)));
ok('installing a prefilter and changing its cartridge both show the prefilter', ['softener.filter', 'softener.cartridge'].every((id) => garageRow(id)?.cv === 'filter'));
// In the wide garage view the rigid gas inlet and lever sit just beyond the tank itself.
const waterHeater = houseRoom('garage', 'en')?.z.find((z) => z.id === 'heater');
ok('the wall supply, shutoff body, yellow lever and flexible line all select the heater',
  [[1590, 485], [1561, 525], [1561, 507], [1550, 563]].every(([x, y]) =>
    waterHeater?.b.some(([left, top, right, bottom]) => x >= left && x <= right && y >= top && y <= bottom)));
const stops = overlay('stopG', all.labels);
ok('both angle stops have separate arrows and labels', ['600px 665px', '690px 665px', all.labels.hot, all.labels.cold].every((token) => stops.includes(token)));
const v2 = 'public/house/v2';
const v2Paths = ['img', 'hi'].flatMap((dir) => readdirSync(`${v2}/${dir}`).map((file) => {
  const path = `${v2}/${dir}/${file}`, name = file.replace(/\.webp$/, '');
  const size = name.match(/-[psb]$/)?.[0] as '-p' | '-s' | '-b' | undefined;
  const url = dir === 'hi' ? tilePicture(name) : roomPicture(size ? name.slice(0, -2) : name, size);
  return path === 'public' + url && existsSync(path.replace('/v2/', '/v1/')) ? '' : path;
}));
ok('every replacement room picture and zoom tile loads at its new address', v2Paths.filter(Boolean));
ok('cabinets, garage and the phone view never switch back to the old pipes on zoom',
  ['garage', 'garage-open', 'kitchen-open'].flatMap((id) => [roomPicture(id), roomPicture(id, '-p'),
    ...(id === 'kitchen-open' ? ['12', '22'] : ['11', '12', '20', '21', '31', '32']).map((tile) => tilePicture(id + '-' + tile)),
  ]).filter((url) => !url.startsWith('/house/v2/') || !existsSync('public' + url)));
ok('unaffected room pictures keep their immutable URLs', tilePicture('kitchen-open-01') === '/house/v1/hi/kitchen-open-01.webp' && roomPicture('bathroom') === '/house/v1/img/bathroom.webp');
const stopView = all.guides.find((g) => g.id === 'sinkG')?.v;
ok('the garage sink guide and valve replacement show both angle stops', [stopView, garageRow('utilitySink.valves')?.v].every((v) => !!v && v[0] <= 600 && v[2] >= 690 && v[1] <= 665 && v[3] >= 665));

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
