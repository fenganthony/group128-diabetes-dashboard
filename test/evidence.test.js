import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glucoseSeriesEvidence, latestDelta, GLUCOSE_SERIES_RULE } from '../src/ui/evidence.js';
import { chartGeometry, BOX } from '../src/ui/chart.js';
import { loadDashboard, createFhirClient } from '../src/fhir/client.js';
import { replayFetch, BASE, PATIENT } from './helpers.js';

const g = (value, effective, id = effective) => ({ measure: 'glucose', value, rawValue: value, unit: 'mg/dL', effective, loinc: '2339-0', provenance: { resourceType: 'Observation', id, source: 'x' } });

test('glucose evidence lists every supported point, newest first, with provenance', async () => {
  const d = await loadDashboard(createFhirClient({ baseUrl: BASE, fetch: replayFetch() }), PATIENT);
  const pts = d.series.glucose.points;
  assert.ok(pts.length > 1, 'demo patient has glucose results');
  const ev = glucoseSeriesEvidence(pts);
  assert.equal(ev.evidence.length, pts.length);
  assert.equal(ev.evidence[0].provenance.id, pts.at(-1).provenance.id, 'newest first');
  for (const p of ev.evidence) { assert.equal(p.loinc, '2339-0'); assert.equal(p.unit, 'mg/dL'); assert.ok(p.provenance.id); }
  assert.deepEqual(pts.map((p) => p.provenance.id), glucoseSeriesEvidence(pts).evidence.map((p) => p.provenance.id).reverse(), 'input not mutated');
});

test('glucose evidence: empty series says unavailable; no clinical language', () => {
  const ev = glucoseSeriesEvidence([]);
  assert.equal(ev.title, 'Glucose unavailable');
  assert.equal(ev.evidence.length, 0);
  for (const t of [ev.title, ev.detail, GLUCOSE_SERIES_RULE, glucoseSeriesEvidence([g(90, '2020-01-01')]).title])
    assert.doesNotMatch(t, /diabet|control|poor|risk|severe|recommend|should|treat|dose|uncontrolled|high|low|normal/i);
});

test('latest delta: direction and boundaries', () => {
  assert.equal(latestDelta([], 0), null);
  assert.equal(latestDelta([g(90, '2020-01-01')], 0), null);
  assert.deepEqual(latestDelta([g(83, '2020-01-01'), g(83, '2021-01-01')], 0), { arrow: '→', delta: 0 });
  assert.deepEqual(latestDelta([g(80, '2020-01-01'), g(95, '2021-01-01')], 0), { arrow: '↑', delta: 15 });
  assert.deepEqual(latestDelta([g(95, '2020-01-01'), g(80, '2021-01-01')], 0), { arrow: '↓', delta: -15 });
});

test('glucose chart geometry (step 10): points inside box, axis covers range', () => {
  const pts = [g(72, '2015-01-01'), g(110, '2018-01-01'), g(83, '2021-01-11')];
  const geo = chartGeometry(pts, { step: 10 });
  for (const d of geo.dots) { assert.ok(d.x >= BOX.x0 && d.x <= BOX.x1); assert.ok(d.y >= BOX.y0 && d.y <= BOX.y1); }
  assert.ok(geo.lo <= 72 && geo.hi >= 110);
  assert.equal(geo.lo % 10, 0);
  assert.ok(geo.dots[1].y < geo.dots[0].y, '110 drawn above 72');
});
