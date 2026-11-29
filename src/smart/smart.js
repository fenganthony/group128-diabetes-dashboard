// @ts-check
/**
 * Minimal SMART App Launch v2 client (public client, authorization code +
 * PKCE S256). Read-only scopes only. Supports EHR launch (`iss` + `launch`)
 * and standalone launch. No client secret; tokens live only in
 * sessionStorage of the tab and are never logged.
 */

export const DEFAULT_SCOPE = 'launch/patient openid fhirUser patient/Patient.read patient/Observation.read patient/MedicationRequest.read patient/Medication.read patient/Encounter.read';

const b64url = (/** @type {Uint8Array} */ bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** @param {Crypto} c */
export function randomString(c = globalThis.crypto, n = 32) {
  return b64url(c.getRandomValues(new Uint8Array(n)));
}

/** RFC 7636 S256 code challenge. @param {string} verifier @param {Crypto} c */
export async function codeChallenge(verifier, c = globalThis.crypto) {
  const digest = await c.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/**
 * Reads /.well-known/smart-configuration and checks PKCE S256 support.
 * @param {string} iss @param {typeof fetch} f
 */
export async function discover(iss, f = globalThis.fetch) {
  const res = await f(`${iss.replace(/\/+$/, '')}/.well-known/smart-configuration`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`SMART discovery failed (${res.status})`);
  const cfg = await res.json();
  if (!cfg.authorization_endpoint || !cfg.token_endpoint) throw new Error('SMART configuration missing endpoints');
  if (!(cfg.code_challenge_methods_supported ?? []).includes('S256')) throw new Error('Server does not advertise PKCE S256');
  return cfg;
}

/**
 * Builds the authorize URL and the state that must be persisted until the
 * redirect comes back.
 * @param {{ iss: string, clientId: string, redirectUri: string, launch?: string|null, scope?: string, fetch?: typeof fetch, crypto?: Crypto }} o
 */
export async function buildAuthorize({ iss, clientId, redirectUri, launch = null, scope = DEFAULT_SCOPE, fetch: f = globalThis.fetch, crypto: c = globalThis.crypto }) {
  const cfg = await discover(iss, f);
  const state = randomString(c);
  const verifier = randomString(c, 48);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: launch ? `launch ${scope.replace(/\blaunch\/patient\b ?/, '')}`.trim() : scope,
    state,
    aud: iss,
    code_challenge: await codeChallenge(verifier, c),
    code_challenge_method: 'S256',
  });
  if (launch) params.set('launch', launch);
  return {
    url: `${cfg.authorization_endpoint}?${params}`,
    pending: { state, verifier, iss, clientId, redirectUri, tokenEndpoint: cfg.token_endpoint },
  };
}

/**
 * Exchanges the authorization code. Validates `state` first.
 * @param {{ callbackUrl: string, pending: {state:string, verifier:string, iss:string, clientId:string, redirectUri:string, tokenEndpoint:string}, fetch?: typeof fetch }} o
 * @returns {Promise<{accessToken:string, patientId:string, scope:string, expiresIn:number|null, iss:string}>}
 */
export async function completeAuthorize({ callbackUrl, pending, fetch: f = globalThis.fetch }) {
  const q = new URL(callbackUrl).searchParams;
  if (q.get('error')) throw new Error(`Authorization denied: ${q.get('error')}`);
  if (!pending || q.get('state') !== pending.state) throw new Error('State mismatch — possible CSRF or stale tab; restart the launch');
  const authCode = q.get('code');
  if (!authCode) throw new Error('No authorization code in callback');

  const res = await f(pending.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: authCode,
      redirect_uri: pending.redirectUri,
      client_id: pending.clientId,
      code_verifier: pending.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed (${res.status})`);
  const t = await res.json();
  if (!t.access_token) throw new Error('Token response missing access_token');
  if (!t.patient) throw new Error('Token response missing patient context (launch/patient not granted)');
  const granted = String(t.scope ?? '');
  if (/\b(patient|user)\/[^ ]*\.(write|\*)|\/[^ ]*\.[cud]/.test(granted)) {
    // We never request write; refuse to proceed if the server grants it anyway.
    throw new Error('Server granted write scope; refusing (read-only app)');
  }
  return { accessToken: t.access_token, patientId: t.patient, scope: granted, expiresIn: t.expires_in ?? null, iss: pending.iss };
}

/** Returns a copy of a token response/log object with secrets masked. @param {Record<string, any>} o */
export function redact(o) {
  const out = { ...o };
  for (const k of ['access_token', 'accessToken', 'id_token', 'refresh_token', 'code', 'code_verifier', 'verifier']) {
    if (k in out) out[k] = '[redacted]';
  }
  return out;
}
