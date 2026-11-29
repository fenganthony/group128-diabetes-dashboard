// @ts-check
/**
 * Pure FHIR R4 → contract normalization. No network, no DOM.
 * @typedef {import('./contract').PatientSummary} PatientSummary
 * @typedef {import('./contract').MeasurePoint} MeasurePoint
 * @typedef {import('./contract').MeasureKey} MeasureKey
 * @typedef {import('./contract').MedicationSummary} MedicationSummary
 * @typedef {import('./contract').EncounterSummary} EncounterSummary
 * @typedef {import('./contract').UnsupportedRecord} UnsupportedRecord
 * @typedef {import('./contract').ResourceType} ResourceType
 */
import { LOINC, MEASURES, BP_PANEL_CODES, round } from './terminology.js';

/** @param {ResourceType} resourceType @param {string} id @param {string} source */
const prov = (resourceType, id, source) => ({ resourceType, id, source });

/** @param {any} cc */
function loincCodes(cc) {
  return (cc?.coding ?? []).filter((c) => c.system === LOINC).map((c) => c.code);
}

/** @param {any} cc */
function conceptText(cc) {
  return cc?.text ?? cc?.coding?.find((c) => c.display)?.display ?? null;
}

/**
 * Picks use="official", then "usual", then the first name. Maiden and other
 * names are dropped (data minimization).
 * @param {any[]} names
 */
export function pickName(names = []) {
  const n =
    names.find((x) => x.use === 'official') ?? names.find((x) => x.use === 'usual') ?? names[0];
  if (!n) return 'Unknown patient';
  if (n.text) return n.text;
  return [...(n.given ?? []), n.family].filter(Boolean).join(' ') || 'Unknown patient';
}

/** @param {string|null|undefined} birthDate @param {Date} asOf */
export function ageAt(birthDate, asOf) {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  let age = asOf.getUTCFullYear() - y;
  const beforeBirthday =
    asOf.getUTCMonth() + 1 < m || (asOf.getUTCMonth() + 1 === m && asOf.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

/**
 * @param {any} r FHIR Patient
 * @param {string} source
 * @param {Date} [asOf]
 * @returns {PatientSummary}
 */
export function normalizePatient(r, source, asOf = new Date()) {
  if (r?.resourceType !== 'Patient' || !r.id) throw new TypeError('Expected a Patient resource');
  const g = r.gender;
  return {
    displayName: pickName(r.name),
    birthDate: r.birthDate ?? null,
    ageYears: ageAt(r.birthDate, asOf),
    gender: g === 'male' || g === 'female' || g === 'other' ? g : 'unknown',
    provenance: prov('Patient', r.id, source),
  };
}

/** @param {MeasureKey} measure @param {any} qty */
function checkQuantity(measure, qty) {
  const def = MEASURES[measure];
  if (!qty || typeof qty.value !== 'number' || !Number.isFinite(qty.value)) return 'missing numeric value';
  const unit = qty.code ?? qty.unit;
  if (!def.units.includes(unit)) return `unsupported unit "${unit}" for ${def.label}`;
  return null;
}

/**
 * @param {MeasureKey} measure @param {any} qty @param {string} effective
 * @param {string} loinc @param {any} r @param {string} source
 * @returns {MeasurePoint}
 */
function point(measure, qty, effective, loinc, r, source) {
  return {
    measure,
    value: round(qty.value, MEASURES[measure].decimals),
    rawValue: qty.value,
    unit: MEASURES[measure].units[0],
    effective,
    loinc,
    provenance: prov('Observation', r.id, source),
  };
}

const EXCLUDED_STATUS = new Set(['entered-in-error', 'cancelled', 'preliminary', 'registered']);

/**
 * Normalizes any Observation into zero or more measure points. A blood
 * pressure panel yields a systolic and a diastolic point.
 * @param {any} r FHIR Observation
 * @param {string} source
 * @returns {{points: MeasurePoint[], unsupported: UnsupportedRecord[]}}
 */
export function normalizeObservation(r, source) {
  /** @type {MeasurePoint[]} */ const points = [];
  /** @type {UnsupportedRecord[]} */ const unsupported = [];
  const p = prov('Observation', r?.id ?? '(no id)', source);
  const skip = (/** @type {string} */ reason) => ({ points, unsupported: [{ provenance: p, reason }] });

  if (r?.resourceType !== 'Observation' || !r.id) return skip('not an Observation');
  if (EXCLUDED_STATUS.has(r.status)) return skip(`status "${r.status}" excluded`);
  const effective = r.effectiveDateTime ?? r.effectivePeriod?.start;
  if (!effective) return skip('missing effective date');

  const codes = loincCodes(r.code);

  if (codes.some((c) => BP_PANEL_CODES.includes(c))) {
    for (const comp of r.component ?? []) {
      const cc = loincCodes(comp.code);
      for (const measure of /** @type {MeasureKey[]} */ (['systolic', 'diastolic'])) {
        const loinc = cc.find((c) => MEASURES[measure].codes.includes(c));
        if (!loinc) continue;
        const bad = checkQuantity(measure, comp.valueQuantity);
        if (bad) unsupported.push({ provenance: p, reason: bad });
        else points.push(point(measure, comp.valueQuantity, effective, loinc, r, source));
      }
    }
    if (!points.length && !unsupported.length) unsupported.push({ provenance: p, reason: 'BP panel without systolic/diastolic components' });
    return { points, unsupported };
  }

  for (const [measure, def] of Object.entries(MEASURES)) {
    const loinc = codes.find((c) => def.codes.includes(c));
    if (!loinc) continue;
    const m = /** @type {MeasureKey} */ (measure);
    const bad = checkQuantity(m, r.valueQuantity);
    if (bad) return skip(bad);
    points.push(point(m, r.valueQuantity, effective, loinc, r, source));
    return { points, unsupported };
  }
  return skip(`LOINC ${codes.join(',') || '(none)'} not in dictionary`);
}

/**
 * Sorts ascending by effective date, then by id so ties are deterministic.
 * Repeated identical values on different dates are KEPT (they are real
 * repeat tests); exact duplicates of the same resource id are removed.
 * @param {MeasurePoint[]} pts
 */
export function sortAndDedupe(pts) {
  const seen = new Set();
  return pts
    .filter((x) => (seen.has(x.provenance.id + x.measure) ? false : seen.add(x.provenance.id + x.measure)))
    .sort((a, b) => Date.parse(a.effective) - Date.parse(b.effective) || a.provenance.id.localeCompare(b.provenance.id));
}

const MED_STATUS = new Set(['active', 'on-hold', 'stopped', 'completed', 'cancelled']);

/** @param {any} r FHIR MedicationRequest @param {string} source @param {Map<string, any>} [included] @returns {MedicationSummary} */
export function normalizeMedication(r, source, included = new Map()) {
  let name = conceptText(r.medicationCodeableConcept);
  const ref = r.medicationReference?.reference;
  if (!name && ref) name = conceptText(included.get(ref)?.code);
  return {
    name: name ?? 'Unnamed medication',
    status: MED_STATUS.has(r.status) ? r.status : 'other',
    authoredOn: r.authoredOn ?? null,
    provenance: prov('MedicationRequest', r.id, source),
  };
}

/** @param {any} r FHIR Encounter @param {string} source @returns {EncounterSummary} */
export function normalizeEncounter(r, source) {
  return {
    type: conceptText(r.type?.[0]) ?? 'Encounter',
    classCode: r.class?.code ?? null,
    start: r.period?.start ?? null,
    end: r.period?.end ?? null,
    status: r.status ?? 'unknown',
    provenance: prov('Encounter', r.id, source),
  };
}
