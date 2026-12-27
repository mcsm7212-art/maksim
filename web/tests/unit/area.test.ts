// The service area drawn on a map: what the page says before the map is loaded, and what this browser keeps (lib/area.ts, with lib/kept-words.ts).
// Run: npx tsx --conditions=react-server tests/unit/area.test.ts
import { areaText, firstArea, keptArea, type Pt } from '../../lib/area';
import { stillOpen, type Went } from '../../lib/kept-words';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const one: Pt[] = [[37.485, -121.92095], [37.66178, -122.01322], [37.735, -122.236]], two: Pt[] = [...one, [37.5, -122.5]], raw = (pts: Pt[] | null) => JSON.stringify({ pts });

is('a drawn area opens as it is', firstArea(one, 37.5, -122.2, 15), one);
is('a place alone: eight corners around it', [firstArea(null, 37.5, -122.2, 15)?.length, firstArea([], 37.5, -122.2, null)?.length], [8, 8]);
is('no place, no area', [firstArea(null, null, null, 15), areaText(null)], [null, '']);
is('the same circle on the server and in the browser', areaText(firstArea(null, 37.485, -122.236, 15)), areaText(firstArea(undefined, 37.485, -122.236, undefined)));
is('what is kept, as the form would send it', [keptArea(raw(one)), keptArea(raw(null)), keptArea(null), keptArea('{"pts":[[1,2]]}'), keptArea('broken'), keptArea('null'), keptArea('{}')], [areaText(one), '', null, null, null, null, null]);

const open = (kept: string | null, page: Pt[] | null, w: Went | null = null) => { const v = keptArea(kept); return v !== null && '_map' in stillOpen({ _map: v }, () => areaText(page), w); };
const went: Went = { f: { _map: [areaText(one), areaText(two)] } };
is('drawn and not saved: it waits', open(raw(two), one), true);
is('cleared and not saved: it waits too', open(raw(null), one), true);
is('the page has it: nothing waits', [open(raw(two), two), open(raw(null), null)], [false, false]);
is('saved, and the answer lost', open(raw(two), two, went), false);
is('saved, the answer lost, and drawn anew on another device since: the older one does not come back', open(raw(two), null, went), false);
is('sent, and never saved', open(raw(two), one, went), true);
is('saved, then cleared, not saved', open(raw(null), two, went), true);
console.log(`${n} checks, ${bad} wrong`); process.exit(bad ? 1 : 0);
