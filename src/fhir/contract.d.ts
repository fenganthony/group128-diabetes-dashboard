/**
 * Group 128 — frozen front-end/back-end data contract (v1.0, Sprint 5).
 *
 * The UI consumes ONLY these shapes. Raw FHIR never reaches the components.
 * Every clinical value carries provenance (resource type + id) so the
 * evidence dialog can show exactly which FHIR resources support a statement.
 *
 * Data minimization: identifiers (MRN, SSN, driver's license, passport),
 * address, telecom, and maiden/other names are intentionally NOT part of
 * this contract and are dropped during normalization.
 */

export type ResourceType = 'Patient' | 'Observation' | 'MedicationRequest' | 'Encounter';

export interface Provenance {
  resourceType: ResourceType;
  /** Logical id of the FHIR resource, e.g. "479bd219-…". */
  id: string;
  /** Server the resource was read from (no tokens, no query strings). */
  source: string;
}

/** Patient.name[use=official] (fallback: first usual, then first name). */
export interface PatientSummary {
  displayName: string;
  /** FHIR date (YYYY-MM-DD). */
  birthDate: string | null;
  /** Whole years at `asOf` (UTC). */
  ageYears: number | null;
  gender: 'male' | 'female' | 'other' | 'unknown';
  provenance: Provenance;
}

/** Keys of the terminology dictionary (see terminology.js). */
export type MeasureKey = 'hba1c' | 'glucose' | 'bmi' | 'systolic' | 'diastolic';

export interface MeasurePoint {
  measure: MeasureKey;
  /** Rounded for display per the dictionary (e.g. HbA1c → 1 decimal). */
  value: number;
  /** Unrounded server value, kept for evidence/audit. */
  rawValue: number;
  /** UCUM display unit, e.g. "%", "mg/dL", "kg/m2", "mm[Hg]". */
  unit: string;
  /** Observation.effectiveDateTime (ISO 8601). */
  effective: string;
  loinc: string;
  provenance: Provenance;
}

/** Ascending by `effective`. Empty array = no supported data (not an error). */
export interface MeasureSeries {
  measure: MeasureKey;
  label: string;
  points: MeasurePoint[];
}

export interface MedicationSummary {
  name: string;
  status: 'active' | 'on-hold' | 'stopped' | 'completed' | 'cancelled' | 'other';
  authoredOn: string | null;
  provenance: Provenance;
}

export interface EncounterSummary {
  type: string;
  /** Encounter.class.code, e.g. "AMB". */
  classCode: string | null;
  start: string | null;
  end: string | null;
  status: string;
  provenance: Provenance;
}

/** A resource the adapter saw but could not map (unit/code/shape). */
export interface UnsupportedRecord {
  provenance: Provenance;
  reason: string;
}

export interface DashboardData {
  contractVersion: '1.0';
  patient: PatientSummary;
  series: Record<'hba1c' | 'glucose' | 'bmi' | 'systolic' | 'diastolic', MeasureSeries>;
  /** status === 'active' only, sorted by name. */
  activeMedications: MedicationSummary[];
  /** Most recent first, at most `encounterLimit` (default 5). */
  recentEncounters: EncounterSummary[];
  unsupported: UnsupportedRecord[];
  /** ISO timestamp the bundle was assembled. */
  retrievedAt: string;
}

/** Errors surfaced to the UI — the message never contains tokens or PHI. */
export interface FhirErrorShape {
  name: 'FhirError';
  kind: 'auth' | 'network' | 'http' | 'shape';
  status: number | null;
  message: string;
}
