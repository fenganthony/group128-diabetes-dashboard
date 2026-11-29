// @ts-check
/**
 * Constrained terminology dictionary (MVP subset). Anything outside this
 * dictionary is reported as unsupported rather than guessed at.
 */

export const LOINC = 'http://loinc.org';

/** @type {Record<import('./contract').MeasureKey, {label:string, codes:string[], units:string[], decimals:number}>} */
export const MEASURES = {
  hba1c: { label: 'HbA1c', codes: ['4548-4'], units: ['%'], decimals: 1 },
  glucose: { label: 'Glucose', codes: ['2339-0'], units: ['mg/dL'], decimals: 0 },
  bmi: { label: 'BMI', codes: ['39156-5'], units: ['kg/m2'], decimals: 1 },
  systolic: { label: 'Systolic BP', codes: ['8480-6'], units: ['mm[Hg]'], decimals: 0 },
  diastolic: { label: 'Diastolic BP', codes: ['8462-4'], units: ['mm[Hg]'], decimals: 0 },
};

/**
 * Blood pressure arrives as a panel with systolic/diastolic components.
 * 85354-9 is the current LOINC panel; the SMART R4 sandbox (Synthea) only
 * uses the older 55284-4, so both are queried.
 */
export const BP_PANEL_CODES = ['85354-9', '55284-4'];

/** @param {number} v @param {number} decimals */
export function round(v, decimals) {
  const f = 10 ** decimals;
  return Math.round((v + Number.EPSILON) * f) / f;
}
