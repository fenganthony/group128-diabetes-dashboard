// @ts-check
/**
 * Read-only FHIR R4 retrieval + assembly into the dashboard contract.
 * Works in the browser and in Node 18+ (inject `fetch` for tests).
 * @typedef {import('./contract').DashboardData} DashboardData
 * @typedef {import('./contract').MeasurePoint} MeasurePoint
 * @typedef {import('./contract').UnsupportedRecord} UnsupportedRecord
 */
import { LOINC, MEASURES, BP_PANEL_CODES } from './terminology.js';
import {
  normalizePatient, normalizeObservation, sortAndDedupe, normalizeMedication, normalizeEncounter,
} from './normalize.js';

export class FhirError extends Error {
  /** @param {'auth'|'network'|'http'|'shape'} kind @param {string} message @param {number|null} [status] */
  constructor(kind, message, status = null) {
    super(message);
    this.name = 'FhirError';
    this.kind = kind;
    this.status = status;
  }
}

/** Strips query string + fragment so logs/evidence never carry tokens or search params. */
export const safeUrl = (/** @type {string} */ u) => u.split(/[?#]/)[0];

/**
 * @param {{ baseUrl: string, accessToken?: string, fetch?: typeof fetch, maxPages?: number }} opts
 */
export function createFhirClient({ baseUrl, accessToken, fetch: f = globalThis.fetch, maxPages = 20 }) {
  const base = baseUrl.replace(/\/+$/, '');
  const source = safeUrl(base);
  /** @type {Record<string,string>} */
  const headers = { Accept: 'application/fhir+json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  /** @param {string} url */
  async function getJson(url) {
    let res;
    try {
      res = await f(url, { headers });
    } catch {
      throw new FhirError('network', `Network error reading ${safeUrl(url)}`);
    }
    if (res.status === 401 || res.status === 403) throw new FhirError('auth', `Not authorized (${res.status}) for ${safeUrl(url)}`, res.status);
    if (!res.ok) throw new FhirError('http', `FHIR server returned ${res.status} for ${safeUrl(url)}`, res.status);
    try {
      return await res.json();
    } catch {
      throw new FhirError('shape', `Response from ${safeUrl(url)} was not JSON`);
    }
  }

  /** @param {string} path */
  const read = (path) => getJson(`${base}/${path}`);

  /**
   * Searches and follows Bundle `next` links up to `maxPages`.
   * @param {string} type @param {Record<string,string>} params @param {{pages?: number}} [o]
   * @returns {Promise<{resources: any[], included: Map<string, any>, total: number|null, truncated: boolean}>}
   */
  async function search(type, params, { pages = maxPages } = {}) {
    let url = `${base}/${type}?${new URLSearchParams(params)}`;
    const resources = [];
    const included = new Map();
    let total = null;
    for (let page = 0; page < pages && url; page++) {
      const b = await getJson(url);
      if (b?.resourceType !== 'Bundle') throw new FhirError('shape', `Expected a Bundle from ${safeUrl(url)}`);
      total ??= typeof b.total === 'number' ? b.total : null;
      for (const e of b.entry ?? []) {
        if (!e.resource) continue;
        if (e.search?.mode === 'include') included.set(`${e.resource.resourceType}/${e.resource.id}`, e.resource);
        else if (e.resource.resourceType === type) resources.push(e.resource);
      }
      url = b.link?.find((/** @type {any} */ l) => l.relation === 'next')?.url ?? '';
    }
    return { resources, included, total, truncated: Boolean(url) };
  }

  return { source, read, search };
}

const code = (/** @type {string[]} */ codes) => codes.map((c) => `${LOINC}|${c}`).join(',');

/**
 * Retrieves and normalizes everything the dashboard needs for one patient.
 * @param {ReturnType<typeof createFhirClient>} client
 * @param {string} patientId
 * @param {{ asOf?: Date, encounterLimit?: number }} [o]
 * @returns {Promise<DashboardData>}
 */
export async function loadDashboard(client, patientId, { asOf = new Date(), encounterLimit = 5 } = {}) {
  if (!/^[A-Za-z0-9\-.]{1,64}$/.test(patientId)) throw new FhirError('shape', 'Invalid patient id');
  const { source } = client;
  const obs = (/** @type {string[]} */ codes, extra = {}, o = {}) =>
    client.search('Observation', { patient: patientId, code: code(codes), _sort: 'date', _count: '50', ...extra }, o);

  const [patientRes, hba1c, glucose, bmi, bp, meds, encs] = await Promise.all([
    client.read(`Patient/${encodeURIComponent(patientId)}`),
    obs(MEASURES.hba1c.codes),
    obs(MEASURES.glucose.codes),
    obs(MEASURES.bmi.codes),
    obs(BP_PANEL_CODES),
    client.search('MedicationRequest', { patient: patientId, status: 'active', _include: 'MedicationRequest:medication', _count: '50' }),
    client.search('Encounter', { patient: patientId, _sort: '-date', _count: String(encounterLimit) }, { pages: 1 }),
  ]);

  /** @type {MeasurePoint[]} */ const points = [];
  /** @type {UnsupportedRecord[]} */ const unsupported = [];
  for (const r of [...hba1c.resources, ...glucose.resources, ...bmi.resources, ...bp.resources]) {
    const n = normalizeObservation(r, source);
    points.push(...n.points);
    unsupported.push(...n.unsupported);
  }
  for (const [label, s] of Object.entries({ hba1c, glucose, bmi, bp })) {
    if (s.truncated) unsupported.push({ provenance: { resourceType: 'Observation', id: `(${label} search)`, source }, reason: 'result set truncated at page limit' });
  }

  const series = /** @type {DashboardData['series']} */ ({});
  for (const [key, def] of Object.entries(MEASURES)) {
    series[/** @type {keyof DashboardData['series']} */ (key)] = {
      measure: /** @type {any} */ (key),
      label: def.label,
      points: sortAndDedupe(points.filter((p) => p.measure === key)),
    };
  }

  return {
    contractVersion: '1.0',
    patient: normalizePatient(patientRes, source, asOf),
    series,
    activeMedications: meds.resources
      .map((r) => normalizeMedication(r, source, meds.included))
      .filter((m) => m.status === 'active')
      .sort((a, b) => a.name.localeCompare(b.name)),
    recentEncounters: encs.resources.map((r) => normalizeEncounter(r, source)).slice(0, encounterLimit),
    unsupported,
    retrievedAt: new Date().toISOString(),
  };
}
