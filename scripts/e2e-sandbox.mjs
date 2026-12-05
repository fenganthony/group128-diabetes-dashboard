/**
 * Live end-to-end check against the public SMART Health IT launcher (R4).
 * 1. SMART discovery + authorize (PKCE S256) with the launcher's simulated
 *    patient-standalone launch (patient pre-selected, login/consent skipped).
 * 2. Token exchange -> patient context.
 * 3. Authenticated, read-only retrieval + normalization via loadDashboard.
 * Prints only synthetic, non-identifying summaries; tokens are never printed.
 */
import '../test/webcrypto.js';
import { buildAuthorize, completeAuthorize, redact } from '../src/smart/smart.js';
import { createFhirClient, loadDashboard } from '../src/fhir/client.js';

const PATIENT = '9bf59715-246f-4ce2-85a6-58c1757f8d21';
const REDIRECT = 'https://fenganthony.github.io/group128-diabetes-dashboard/smart.html';
// Launcher sim params: [launch_type=patient-standalone(3), patient, provider, encounter, skip_login, skip_auth]
const sim = Buffer.from(JSON.stringify([3, PATIENT, '', '', 1, 1])).toString('base64url');
const ISS = `https://launch.smarthealthit.org/v/r4/sim/${sim}/fhir`;

const fail = (m) => { console.error('FAIL:', m); process.exit(1); };

const { url, pending } = await buildAuthorize({ iss: ISS, clientId: 'group128-dashboard', redirectUri: REDIRECT });
console.log('1. discovery ok; authorize with PKCE S256, scope =', new URL(url).searchParams.get('scope'));

const r = await fetch(url, { redirect: 'manual' });
const loc = r.headers.get('location');
if (!loc?.startsWith(REDIRECT)) fail(`unexpected authorize response ${r.status}`);

const session = await completeAuthorize({ callbackUrl: loc, pending });
console.log('2. token exchange ok:', JSON.stringify(redact(session)));
if (session.patientId !== PATIENT) fail('patient context mismatch');

const client = createFhirClient({ baseUrl: session.iss, accessToken: session.accessToken });
const d = await loadDashboard(client, session.patientId);
const h = d.series.hba1c.points;
console.log('3. authenticated retrieval ok:');
console.log('   patient      :', d.patient.displayName, `(synthetic, ${d.patient.gender}, age ${d.patient.ageYears})`);
console.log('   HbA1c        :', h.length, 'points', h[0]?.effective.slice(0, 10), `${h[0]?.value}%`, '→', h.at(-1)?.effective.slice(0, 10), `${h.at(-1)?.value}%`);
for (const k of ['glucose', 'bmi', 'systolic', 'diastolic']) console.log(`   ${k.padEnd(13)}:`, d.series[k].points.length, 'points');
console.log('   active meds  :', d.activeMedications.length, '| recent encounters:', d.recentEncounters.length, '| unsupported:', d.unsupported.length);

// Unauthenticated request must be refused by the protected endpoint.
const anon = await fetch(`${ISS}/Patient/${PATIENT}`, { headers: { Accept: 'application/fhir+json' } });
console.log('4. same request without token ->', anon.status, anon.status === 200 ? '(public sandbox does not enforce tokens; informational only)' : '');

if (h.length !== 13 || h[0].value !== 6.0 || h.at(-1).value !== 5.3) fail('HbA1c series does not match expected 13 values 6.0 → 5.3');
console.log('PASS');
