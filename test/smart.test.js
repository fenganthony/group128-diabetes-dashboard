import './webcrypto.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeChallenge, buildAuthorize, completeAuthorize, redact } from '../src/smart/smart.js';

const ISS = 'https://launch.example/fhir';
const cfg = { authorization_endpoint: 'https://launch.example/auth/authorize', token_endpoint: 'https://launch.example/auth/token', code_challenge_methods_supported: ['S256'] };
const jsonRes = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('PKCE S256 matches RFC 7636 appendix B vector', async () => {
  assert.equal(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('authorize URL: read-only scopes, aud, PKCE, state; EHR launch adds launch param', async () => {
  const f = async () => jsonRes(cfg);
  const s = await buildAuthorize({ iss: ISS, clientId: 'g128', redirectUri: 'https://app/smart.html', fetch: f });
  const q = new URL(s.url).searchParams;
  assert.equal(q.get('aud'), ISS);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('state'), s.pending.state);
  assert.ok(!/write|\*/.test(q.get('scope')));
  assert.ok(q.get('scope').includes('launch/patient'));
  const e = await buildAuthorize({ iss: ISS, clientId: 'g128', redirectUri: 'https://app/smart.html', launch: 'L1', fetch: f });
  const eq = new URL(e.url).searchParams;
  assert.equal(eq.get('launch'), 'L1');
  assert.ok(eq.get('scope').startsWith('launch ') && !eq.get('scope').includes('launch/patient'));
});

test('discovery without S256 is refused', async () => {
  await assert.rejects(buildAuthorize({ iss: ISS, clientId: 'x', redirectUri: 'https://a', fetch: async () => jsonRes({ ...cfg, code_challenge_methods_supported: [] }) }), /S256/);
});

test('callback: state mismatch, error, write scope are rejected; success returns patient', async () => {
  const pending = { state: 'S', verifier: 'V', iss: ISS, clientId: 'g128', redirectUri: 'https://app/smart.html', tokenEndpoint: cfg.token_endpoint };
  await assert.rejects(completeAuthorize({ callbackUrl: 'https://app/smart.html?code=c&state=X', pending }), /State mismatch/);
  await assert.rejects(completeAuthorize({ callbackUrl: 'https://app/smart.html?error=access_denied&state=S', pending }), /denied/);
  const tok = (scope) => async (_u, init) => { assert.equal(init.method, 'POST'); assert.ok(String(init.body).includes('code_verifier=V')); return jsonRes({ access_token: 'AT', patient: 'p1', scope }); };
  await assert.rejects(completeAuthorize({ callbackUrl: 'https://app/smart.html?code=c&state=S', pending, fetch: tok('patient/*.*') }), /write/);
  const ok = await completeAuthorize({ callbackUrl: 'https://app/smart.html?code=c&state=S', pending, fetch: tok('patient/Observation.read openid') });
  assert.equal(ok.patientId, 'p1');
  assert.equal(redact(ok).accessToken, '[redacted]');
});
