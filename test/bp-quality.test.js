import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bpSeriesEvidence, BP_SERIES_RULE } from '../src/ui/evidence.js';
import { multiChartGeometry, BOX } from '../src/ui/chart.js';
import { dataQuality } from '../src/ui/quality.js';
import { loadDashboard, createFhirClient } from '../src/fhir/client.js';
import { replayFetch, BASE, PATIENT } from './helpers.js';

const pt = (measure, value, effective, id, loinc) => ({ measure, value, rawValue: value, unit: 'mm[Hg]', effective, loinc, provenance: { resourceType: 'Observation', id, source: 'x' } });
const sys = (v, e, id) => pt('systolic', v, e, id, '8480-6');
const dia = (v, e, id) => pt('diastolic', v, e, id, '8462-4');
const load = () => loadDashboard(createFhirClient({ baseUrl: BASE, fetch: replayFetch() }), PATIENT);

test('BP evidence pairs systolic and diastolic from the same Observation, newest first', async () => {
  const d = await load();
  const ev = bpSeriesEvidence(d.series.systolic.points, d.series.diastolic.points);
  assert.equal(ev.evidence.length, d.series.systolic.points.length);
  assert.ok(ev.evidence.length > 1, 'demo patient has blood-pressure readings');
  const newest = ev.evidence[0];
  assert.equal(newest.value, `${d.series.systolic.points.at(-1).value}/${d.series.diastolic.points.at(-1).value}`);
  assert.equal(newest.loinc, '8480-6 / 8462-4');
  assert.ok(Date.parse(ev.evidence[0].effective) >= Date.parse(ev.evidence.at(-1).effective));
});

test('BP evidence: unmatched diastolic shows a dash; empty says unavailable; no clinical words', () => {
  const ev = bpSeriesEvidence([sys(130, '2020-01-01', 'a')], [dia(80, '2020-01-01', 'other')]);
  assert.equal(ev.evidence[0].value, '130/—');
  const none = bpSeriesEvidence([], []);
  assert.equal(none.title, 'Blood pressure unavailable');
  for (const t of [ev.title, ev.detail, none.detail, BP_SERIES_RULE])
    assert.doesNotMatch(t, /hypertens|control|poor|risk|severe|recommend|should|treat|dose|high|low|normal|elevated/i);
});

test('multi-series geometry: one shared scale, both lines inside the box, systolic above diastolic', () => {
  const s = [sys(150, '2019-01-01', 'a'), sys(120, '2021-01-01', 'b')];
  const d = [dia(100, '2019-01-01', 'a'), dia(80, '2021-01-01', 'b')];
  const g = multiChartGeometry([s, d], { step: 20 });
  assert.equal(g.lines.length, 2);
  for (const line of g.lines) for (const p of line) { assert.ok(p.x >= BOX.x0 && p.x <= BOX.x1); assert.ok(p.y >= BOX.y0 && p.y <= BOX.y1); }
  assert.ok(g.lo <= 80 && g.hi >= 150);
  assert.equal(g.lines[0][0].x, g.lines[1][0].x, 'same date → same x');
  assert.ok(g.lines[0][0].y < g.lines[1][0].y, 'systolic drawn above diastolic');
  assert.equal(multiChartGeometry([[], []]), null);
});

test('data quality: counts match the series, sources present, nothing excluded for the demo patient', async () => {
  const d = await load();
  const q = dataQuality(d);
  assert.deepEqual(q.rows.map((r) => r.key), ['hba1c', 'glucose', 'bmi', 'systolic', 'diastolic']);
  for (const r of q.rows) assert.equal(r.shown, d.series[r.key].points.length);
  assert.equal(q.rows[0].loinc, '4548-4');
  assert.equal(q.shownTotal, d.series.hba1c.points.length + d.series.glucose.points.length + d.series.bmi.points.length + d.series.systolic.points.length);
  assert.equal(q.allHaveSource, true);
  assert.equal(q.excludedTotal, d.unsupported.length);
  assert.equal(q.truncated, false);
});

test('data quality: groups excluded records by reason and flags truncation', () => {
  const empty = { points: [] };
  const d = {
    patient: { provenance: { source: 'x' } }, activeMedications: [], recentEncounters: [],
    series: { hba1c: empty, glucose: empty, bmi: empty, systolic: empty, diastolic: empty },
    unsupported: [
      { provenance: { id: '1' }, reason: 'unsupported unit "mmol/mol" for HbA1c' },
      { provenance: { id: '2' }, reason: 'unsupported unit "mmol/mol" for HbA1c' },
      { provenance: { id: '(hba1c search)' }, reason: 'result set truncated at page limit' },
    ],
  };
  const q = dataQuality(d);
  assert.equal(q.excludedTotal, 3);
  assert.deepEqual(q.excluded[0], { reason: 'unsupported unit "mmol/mol" for HbA1c', count: 2 });
  assert.equal(q.truncated, true);
  assert.equal(q.rows.every((r) => r.shown === 0 && r.first === null), true);
});
