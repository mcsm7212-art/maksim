// A pro with a trade of their own (roofing, chimneys, water softeners …): which words mean them (lib/find-own.ts), and which job of
// the site's list the name of the trade means (lib/trade-job.ts).
// Run from web/: npx tsx --conditions=react-server tests/unit/find-own.test.ts
import { justTrade, ownDoes, ownFit } from '../../lib/find-own';
import { tradeJob } from '../../lib/trade-job';
const mia = { trade: 'Roofing', jobs: ['Shingle repair', 'Gutter cleaning'] }, owen = { trade: 'Chimney sweep', jobs: ['Chimney cleaning', 'Cap replacement', 'Damper repair'] }, max = { trade: null, jobs: ['Water softener service'] }, cleo = { trade: 'House cleaning', jobs: [] }, hv = { trade: 'HVAC', jobs: ['AC tune-up'] }, win = { trade: 'Window cleaning', jobs: [] };
const lou = { trade: 'Locksmith', jobs: [] }, dry = { trade: 'Drywall', jobs: [] }, carl = { trade: 'Carpenter', jobs: [] }, sol = { trade: 'Solar', jobs: [] };
const show = (r: string | null | undefined) => (r === undefined ? '-' : r === null ? 'TRADE' : r);
const t: [string, any, string][] = [['roofing', mia, 'TRADE'], ['roofer', mia, 'TRADE'], ['shingle repair', mia, 'Shingle repair'], ['shingles', mia, 'Shingle repair'], ['I need a roofer in San Jose', mia, 'TRADE'], ['roof leak', mia, 'TRADE'], ['кровельщик', mia, 'TRADE'], ['починить крышу', mia, 'TRADE'], ['сборка кровати', mia, '-'], ['techador', mia, 'TRADE'], ['gutter cleaning', mia, 'Gutter cleaning'], ['clogged gutter', mia, '-'], ['gutters', mia, 'Gutter cleaning'],
  ['chimney sweep', owen, 'Chimney cleaning'], ['chimney cleaning', owen, 'Chimney cleaning'], ['Chimney', owen, 'Chimney cleaning'], ['damper', owen, 'Damper repair'], ['repair', owen, '-'], ['чистка дымохода', owen, 'Chimney cleaning'], ['трубочист', owen, 'Chimney cleaning'], ['limpiar la chimenea', owen, 'Chimney cleaning'], ['cleaning', owen, '-'], ['cap', owen, 'Cap replacement'],
  ['water softener', max, 'Water softener service'], ['water heater', max, '-'], ['water', max, 'Water softener service'], ['house cleaning', cleo, 'TRADE'], ['cleaning', cleo, '-'], ['cleaning company', cleo, '-'], ['air conditioning', hv, 'TRADE'], ['ремонт кондиционера', hv, 'TRADE'], ['ac repair', hv, '-'], ['window replacement', win, 'TRADE'], ['plumber', owen, '-'], ['fix my sink', owen, '-'], ['', owen, '-'], ['a b', owen, '-'],
  ['ventilador de techo', mia, '-'], ['lámpara de techo', mia, '-'], ['pintar el techo', mia, '-'], ['gotera en el techo', mia, 'TRADE'], ['reparar el techo', mia, 'TRADE'], ['techo nuevo', mia, 'TRADE'], ['Techos', mia, 'TRADE'], ['techador', mia, 'TRADE'], ['luces del techo', mia, '-'], ['se mete el agua por el techo', mia, 'TRADE'],
  ['locksmith', lou, 'TRADE'], ['cerrajero', lou, 'TRADE'], ['cerrajería', lou, 'TRADE'], ['замочник', lou, 'TRADE'], ['слесарь', lou, '-'], ['гипсокартон', dry, 'TRADE'], ['tablaroca', dry, 'TRADE'], ['плотник', carl, 'TRADE'], ['carpintero', carl, 'TRADE'], ['солнечные панели', sol, 'TRADE'], ['paneles solares', sol, 'TRADE'], ['бассейн', { trade: 'Pool service', jobs: [] }, 'TRADE'], ['сварщик', { trade: 'Welding', jobs: [] }, 'TRADE']];
let bad = 0; for (const [q, o, want] of t) { const got = show(ownFit(q, o)); if (got !== want) { bad++; console.log('BAD', q, o.trade, 'got', got, 'want', want); } }
const d: [string, any, string][] = [['Roof repair', mia, 'TRADE'], ['Gutter cleaning', mia, 'Gutter cleaning'], ['Faucet replacement', mia, '-'], ['Window replacement', win, '-'], ['Window cleaning', win, 'TRADE'], ['Water heater repair', max, '-'], ['Main sewer line clearing', owen, '-']];
for (const [q, o, want] of d) { const got = show(ownDoes(q, o)); if (got !== want) { bad++; console.log('BAD does', q, o.trade, 'got', got, 'want', want); } }
// The name of a trade read as the search reads a client's words: one job for sure, or none.
const j: [string | null, string | null][] = [['Locksmith', 'door-lock-and-hardware-replacement'], ['Mobile locksmith 24/7', 'door-lock-and-hardware-replacement'], ['House painter', 'paint-touch-up-one-wall-or-room'], ['Tile setter', 'tile-replacement-a-few-tiles'], ['Baby proofing', 'childproofing'], ['Christmas lights', 'holiday-lights-installation'],
  ['Stucco', 'siding-repair'], ['Skylights', 'roof-repair'], ['Earthquake retrofit', 'foundation-repair'], ['Paver', 'concrete-patio-or-driveway'], ['Roofing', 'roof-repair'],
  ['Pest control', null], ['Garage doors', null], ['Solar', null], ['Landscaping', null], ['House cleaning', null], ['Handyman', null], ['Plumber', null], ['HVAC', null], ['', null], [null, null]];
for (const [q, want] of j) { const got = tradeJob(q); if (got !== want) { bad++; console.log('BAD job of', q, 'got', got, 'want', want); } }
// The words name the trade and nothing else: "plaster repair" is a plasterer's work, a "floor lamp" none for a flooring pro.
const only: [string, string, boolean][] = [
  // What is wrong and where says no other thing …
  ...['plaster crack repair', 'repair cracked plaster', 'patch the plaster in the bedroom', 'old lath and plaster wall repair', 'hole in the plaster', 'plaster is falling off the wall', 'water damaged plaster ceiling', 'трещина в штукатурке', 'заделать дыру в штукатурке', 'отвалилась штукатурка на кухне', 'grieta en el estuco', 'hoyo en el yeso de la pared', 'yesero'].map((q): [string, string, boolean] => [q, 'Plastering', true]),
  ['hole in the carpet', 'Carpet', true], ['дыра в ковролине', 'Carpet', true], ['quemadura en la alfombra', 'Carpet', false],
  // … another thing does
  ...['mount a tv on a plaster wall', 'drill a hole in the plaster wall for a cable', 'hang a picture on plaster', 'hole in the wall', 'panel de yeso', 'полка на штукатурку'].map((q): [string, string, boolean] => [q, 'Plastering', false]),
  ['wall crack repair', 'Crack repair', true], ['cracks in the wall', 'Crack repair', true], ['hole in the wall', 'Crack repair', false], ['wall crack repair', 'Wall murals', false],
  ['hole in the carpet', 'Carpenter', false], ['carpet repair', 'Carpenter', false], ['water on the floor', 'Flooring', false], ['hoyo en el techo', 'Roofing', false],
  ['plaster repair', 'Plastering', true], ['plaster wall repair', 'Plastering', true], ['repair plaster wall', 'Plastering', true], ['штукатурка стен', 'Plastering', true], ['roof repair', 'Roofing', true], ['floor lamp', 'Flooring', false], ['ventilador de techo', 'Roofing', false], ['ceiling fan', 'Roofing', false], ['repair', 'Roofing', false], ['garden light', 'Landscaping', false]];
for (const [q, trade, want] of only) if (justTrade(q, trade) !== want) { bad++; console.log('BAD only', q, trade, 'want', want); }
const all = t.length + d.length + j.length + only.length;
console.log(`${all - bad} of ${all} right`);
process.exit(bad ? 1 : 0);
