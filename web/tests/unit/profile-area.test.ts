// Compare the map displayed by the profile with the baseline used by updatePro.
// Run from web: npx tsx tests/unit/profile-area.test.ts
import assert from 'node:assert/strict';
import { areaText, firstArea, type Pt } from '../../lib/area';
import { knownFromForm, knownFromRows } from '../../lib/profile-known';

const row = { trade: 'plumbing', base_lat: '37.5', base_lng: '-122.2', service_radius_mi: 20, service_polygon: null };
const opened = knownFromRows(row, [], []);
const circle = areaText(firstArea(null, 37.5, -122.2, 20));
const drawn: Pt[] = [[37.47, -122.1], [37.61, -122.3], [37.53, -122.4]];
const saved = knownFromRows({ ...row, service_polygon: drawn }, [], []);
const change = (value?: string) => {
  const form = new FormData();
  form.set('was', JSON.stringify(opened));
  form.set('bio', 'New description');
  if (value !== undefined) form.set('service_polygon', value);
  const now = knownFromForm(form).text;
  return 'service_polygon' in now && now.service_polygon !== opened.text.service_polygon;
};
assert.equal(opened.text.service_polygon, circle, 'a saved center and radius show the same area as the page');
assert.equal(change(circle), false, 'changing only the bio must leave a newer map alone');
assert.equal(change(''), true, 'removing a generated circle counts as a change');
assert.equal(change(), false, 'the map has not loaded');
assert.equal(change(areaText(drawn)), true, 'a new outline counts as a change');
assert.equal(saved.text.service_polygon, areaText(drawn), 'the stored outline takes precedence');
assert.equal(knownFromRows({ ...row, service_radius_mi: null }, [], []).text.service_polygon, areaText(firstArea(null, 37.5, -122.2, 15)));
assert.equal(knownFromRows({ ...row, base_lat: null }, [], []).text.service_polygon, '', 'no complete center');
console.log('Profile area: 8 checks passed');
