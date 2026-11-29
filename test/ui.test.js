import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hba1cChangeCue, computeCues } from '../src/ui/cues.js';
import { chartGeometry, BOX } from '../src/ui/chart.js';
import { loadDashboard, createFhirClient } from '../src/fhir/client.js';
import { replayFetch, BASE, PATIENT } from './helpers.js';

const p = (value, effective, id = effective) => ({ measure: 'hba1c', value, rawValue: value, unit: '%', effective, loinc: '4548-4', provenance: { resourceType: 'Observation', id, source: 'x' } });
const empty = { points: [] };
const data = (h, extra = {}) => ({ series: { hba1c: { points: h }, glucose: empty, bmi: empty, systolic: empty, diastolic: empty, ...extra } });

test('cue positive: increase and decrease use direct wording and cite both observations', () => {
  const up = hba1cChangeCue([p(7.4, '2026-05-09', 'a'), p(8.1, '2026-08-14', 'b')]);
  assert.equal(up.title, 'HbA1c increased');
  assert.deepEqual(up.evidence.map((e) => e.provenance.id), ['b', 'a']);
  assert.equal(hba1cChangeCue([p(6.0, '2014-09-01'), p(5.6, '2015-09-07')]).title, 'HbA1c decreased');
});

test('cue boundary: equal values → unchanged; float noise does not flip direction', () => {
  assert.equal(hba1cChangeCue([p(5.3, '2020-10-05'), p(5.3, '2021-01-11')]).title, 'HbA1c unchanged');
  assert.equal(hba1cChangeCue([p(0.1 + 0.2, '2020-01-01'), p(0.3, '2021-01-01')]).title, 'HbA1c unchanged');
});

test('cue negative: 0 or 1 point → no change cue; 1 point says comparison unavailable', () => {
  assert.equal(hba1cChangeCue([]), null);
  assert.equal(hba1cChangeCue([p(6, '2020-01-01')]), null);
  const cues = computeCues(data([p(6, '2020-01-01')]));
  assert.ok(cues.some((c) => c.id === 'hba1c-single'));
  assert.ok(!cues.some((c) => c.kind === 'change'));
});

test('no cue text contains diagnostic or treatment language', async () => {
  const d = await loadDashboard(createFhirClient({ baseUrl: BASE, fetch: replayFetch() }), PATIENT);
  const all = [...computeCues(d), ...computeCues(data([]))];
  for (const c of all) assert.doesNotMatch(`${c.title} ${c.detail} ${c.rule}`, /diabet|control|poor|risk|severe|recommend|should|treat|dose|uncontrolled/i);
  assert.equal(computeCues(d)[0].title, 'HbA1c unchanged', 'demo patient: 5.3% → 5.3%');
  assert.deepEqual(computeCues(data([])).map((c) => c.id), ['hba1c-missing', 'glucose-missing', 'bmi-missing', 'systolic-missing']);
});

test('chart geometry: dots inside box, chronological x, higher value → smaller y, single point centred', () => {
  const g = chartGeometry([p(6.0, '2011-06-06'), p(5.3, '2021-01-11'), p(5.6, '2015-09-07')].sort((a, b) => a.effective.localeCompare(b.effective)));
  for (const d of g.dots) { assert.ok(d.x >= BOX.x0 && d.x <= BOX.x1); assert.ok(d.y >= BOX.y0 && d.y <= BOX.y1); }
  assert.ok(g.dots[0].x < g.dots[1].x && g.dots[1].x < g.dots[2].x);
  assert.ok(g.dots[0].y < g.dots[2].y, '6.0 drawn above 5.3');
  assert.equal(g.yTicks.length, 4);
  assert.ok(g.lo <= 5.3 && g.hi >= 6.0);
  assert.equal(chartGeometry([p(6, '2020-01-01')]).dots[0].x, (BOX.x0 + BOX.x1) / 2);
  assert.equal(chartGeometry([]), null);
});
