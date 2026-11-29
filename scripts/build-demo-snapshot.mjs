// Builds data/demo-snapshot.json from the recorded sandbox fixtures, using
// the exact same retrieval + normalization code as the live path.
import { writeFileSync } from 'node:fs';
import { replayFetch, BASE, PATIENT } from '../test/helpers.js';
import { createFhirClient, loadDashboard } from '../src/fhir/client.js';

const d = await loadDashboard(createFhirClient({ baseUrl: BASE, fetch: replayFetch() }), PATIENT, { asOf: new Date('2026-11-29T00:00:00Z') });
d.retrievedAt = '2026-11-29T11:50:00.000Z'; // when the fixtures were recorded
writeFileSync(new URL('../data/demo-snapshot.json', import.meta.url), JSON.stringify(d, null, 1) + '\n');
console.log('snapshot:', d.series.hba1c.points.length, 'HbA1c,', d.activeMedications.length, 'meds');
