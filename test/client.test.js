import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replayFetch, BASE, PATIENT } from './helpers.js';
import { createFhirClient, loadDashboard, FhirError, safeUrl } from '../src/fhir/client.js';

const EXPECTED_HBA1C = [
  ['2011-06-06', 6.0], ['2011-08-08', 6.0], ['2011-08-15', 6.0], ['2012-08-20', 6.0], ['2013-08-26', 6.0],
  ['2014-09-01', 6.0], ['2015-09-07', 5.6], ['2016-09-12', 5.3], ['2017-09-18', 5.3], ['2018-09-24', 5.3],
  ['2019-09-30', 5.3], ['2020-10-05', 5.3], ['2021-01-11', 5.3],
];

const load = (fetch) => loadDashboard(createFhirClient({ baseUrl: BASE, fetch }), PATIENT, { asOf: new Date('2026-11-29T00:00:00Z') });

test('demo patient: 13 HbA1c values, dates and resource ids reproduced across 3 pages', async () => {
  const f = replayFetch();
  const d = await load(f);
  const h = d.series.hba1c.points;
  assert.equal(h.length, 13);
  assert.deepEqual(h.map((p) => [p.effective.slice(0, 10), p.value]), EXPECTED_HBA1C);
  assert.equal(h[0].provenance.id, '479bd219-a327-4e99-b822-3666e7d05ab3');
  assert.ok(h.every((p) => p.loinc === '4548-4' && p.unit === '%'));
  assert.equal(new Set(h.map((p) => p.provenance.id)).size, 13);
  const pages = f.calls.filter((c) => c.url.includes('_getpages'));
  assert.equal(pages.length, 2, 'followed two next links');
});

test('demo patient: other series, meds, encounters, contract shape', async () => {
  const d = await load(replayFetch());
  assert.equal(d.contractVersion, '1.0');
  assert.equal(d.patient.displayName, 'Margery Gibson');
  assert.equal(d.series.glucose.points.length, 23);
  assert.equal(d.series.bmi.points.length, 13);
  assert.deepEqual([d.series.systolic.points.at(-1).value, d.series.diastolic.points.at(-1).value], [150, 111]);
  assert.equal(d.activeMedications.length, 7);
  assert.ok(d.activeMedications.some((m) => m.name.includes('Metformin')));
  assert.ok(d.activeMedications.every((m) => m.status === 'active'));
  assert.equal(d.recentEncounters.length, 5);
  assert.equal(d.recentEncounters[0].start.slice(0, 10), '2021-01-11');
  assert.deepEqual(d.unsupported, []);
});

test('read-only: only GET requests, FHIR Accept header, bearer only when token given', async () => {
  const f = replayFetch();
  await loadDashboard(createFhirClient({ baseUrl: BASE, fetch: f, accessToken: 'T0KEN' }), PATIENT);
  assert.ok(f.calls.every((c) => !c.init.method || c.init.method === 'GET'));
  assert.ok(f.calls.every((c) => c.init.headers.Accept === 'application/fhir+json'));
  assert.ok(f.calls.every((c) => c.init.headers.Authorization === 'Bearer T0KEN'));
});

test('errors: 401 → auth, 500 → http, and messages carry no query strings or tokens', async () => {
  await assert.rejects(load(replayFetch({ fail: (u) => (u.includes('/Patient/') ? 401 : 0) })), (e) => e instanceof FhirError && e.kind === 'auth' && !e.message.includes('?'));
  await assert.rejects(load(replayFetch({ fail: (u) => (u.includes('Encounter') ? 500 : 0) })), (e) => e.kind === 'http' && e.status === 500 && !e.message.includes('patient='));
  await assert.rejects(load(async () => { throw new Error('offline'); }), (e) => e.kind === 'network');
  assert.equal(safeUrl('https://x/Observation?patient=1&access_token=abc'), 'https://x/Observation');
});

test('rejects malformed patient ids before any request', async () => {
  const f = replayFetch();
  await assert.rejects(loadDashboard(createFhirClient({ baseUrl: BASE, fetch: f }), '../Patient?x'), /Invalid patient id/);
  assert.equal(f.calls.length, 0);
});

test('page limit marks truncated searches as unsupported instead of silently dropping', async () => {
  const d = await loadDashboard(createFhirClient({ baseUrl: BASE, fetch: replayFetch(), maxPages: 1 }), PATIENT);
  assert.equal(d.series.hba1c.points.length, 5);
  assert.ok(d.unsupported.some((u) => u.reason.includes('truncated')));
});
