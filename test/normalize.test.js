import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, BASE } from './helpers.js';
import { normalizePatient, normalizeObservation, pickName, ageAt, sortAndDedupe, normalizeMedication } from '../src/fhir/normalize.js';
import { round } from '../src/fhir/terminology.js';

const obs = (over = {}) => ({
  resourceType: 'Observation', id: 'o1', status: 'final', effectiveDateTime: '2020-01-01T00:00:00Z',
  code: { coding: [{ system: 'http://loinc.org', code: '4548-4' }] },
  valueQuantity: { value: 6.016353639263023, unit: '%', code: '%' }, ...over,
});

test('patient: official name, age, and NO identifiers/address leak into the contract', () => {
  const p = normalizePatient(fixture('patient.json'), BASE, new Date('2026-11-29T00:00:00Z'));
  assert.equal(p.displayName, 'Margery Gibson');
  assert.equal(p.ageYears, 78);
  assert.deepEqual(Object.keys(p).sort(), ['ageYears', 'birthDate', 'displayName', 'gender', 'provenance']);
  const s = JSON.stringify(p);
  for (const leak of ['Schamberger', 'Social Security', '999-', 'Passport', 'address', 'telecom']) assert.ok(!s.includes(leak), leak);
});

test('pickName falls back official → usual → first', () => {
  assert.equal(pickName([{ use: 'maiden', given: ['A'], family: 'B' }, { use: 'usual', given: ['C'], family: 'D' }]), 'C D');
  assert.equal(pickName([{ given: ['E'], family: 'F' }]), 'E F');
  assert.equal(pickName([]), 'Unknown patient');
});

test('ageAt boundary: day before / on birthday', () => {
  assert.equal(ageAt('1948-11-08', new Date('2026-11-07T00:00:00Z')), 77);
  assert.equal(ageAt('1948-11-08', new Date('2026-11-08T00:00:00Z')), 78);
  assert.equal(ageAt('1948', new Date()), null);
});

test('HbA1c raw 6.016… rounds to 6.0 and keeps raw value + provenance', () => {
  const { points, unsupported } = normalizeObservation(obs(), BASE);
  assert.equal(unsupported.length, 0);
  assert.equal(points[0].value, 6.0);
  assert.equal(points[0].rawValue, 6.016353639263023);
  assert.deepEqual(points[0].provenance, { resourceType: 'Observation', id: 'o1', source: BASE });
  assert.equal(round(5.25, 1), 5.3);
});

test('unsupported: wrong unit, missing value, unknown code, entered-in-error, no date', () => {
  const cases = [
    obs({ valueQuantity: { value: 42, unit: 'mmol/mol', code: 'mmol/mol' } }),
    obs({ valueQuantity: undefined }),
    obs({ code: { coding: [{ system: 'http://loinc.org', code: '0000-0' }] } }),
    obs({ status: 'entered-in-error' }),
    obs({ effectiveDateTime: undefined }),
  ];
  for (const c of cases) {
    const r = normalizeObservation(c, BASE);
    assert.equal(r.points.length, 0);
    assert.equal(r.unsupported.length, 1);
    assert.equal(r.unsupported[0].provenance.id, 'o1');
  }
});

test('BP panel (Synthea 55284-4) yields systolic + diastolic', () => {
  const r = fixture('bp-page1.json').entry.at(-1).resource;
  const { points } = normalizeObservation(r, BASE);
  assert.deepEqual(points.map((p) => [p.measure, p.value]).sort(), [['diastolic', 111], ['systolic', 150]]);
});

test('sortAndDedupe keeps repeated identical values but drops duplicate ids', () => {
  const a = normalizeObservation(obs({ id: 'a', effectiveDateTime: '2012-01-01' }), BASE).points[0];
  const b = normalizeObservation(obs({ id: 'b', effectiveDateTime: '2011-01-01' }), BASE).points[0];
  const out = sortAndDedupe([a, b, a]);
  assert.deepEqual(out.map((p) => p.provenance.id), ['b', 'a']);
});

test('medication name resolves from medicationReference via _include', () => {
  const inc = new Map([['Medication/m1', { code: { text: 'Metformin 500 MG' } }]]);
  const m = normalizeMedication({ id: 'r1', status: 'active', medicationReference: { reference: 'Medication/m1' } }, BASE, inc);
  assert.equal(m.name, 'Metformin 500 MG');
  assert.equal(normalizeMedication({ id: 'r2', status: 'weird' }, BASE).status, 'other');
});
