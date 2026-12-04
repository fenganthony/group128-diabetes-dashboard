// @ts-check
/**
 * Evidence views for whole series (no review rule). Used by the glucose
 * trend: it lists every supported observation behind the chart, newest
 * first, so a reviewer can trace each point to its FHIR resource. It makes
 * no comparison and no clinical statement.
 * @typedef {import('../fhir/contract').MeasurePoint} MeasurePoint
 * @typedef {import('./cues.js').Cue} Cue
 */

export const GLUCOSE_SERIES_RULE =
  'Lists every supported glucose observation (LOINC 2339-0, mg/dL) shown in the chart, newest first. No comparison rule is applied.';

/** @param {MeasurePoint[]} points ascending by date @returns {Cue} */
export function glucoseSeriesEvidence(points) {
  return {
    id: 'glucose-series',
    kind: 'unavailable',
    title: points.length ? `Glucose observations (${points.length})` : 'Glucose unavailable',
    detail: points.length ? 'All supported results shown in the glucose trend' : 'No supported result for this patient',
    rule: GLUCOSE_SERIES_RULE,
    evidence: [...points].reverse(),
  };
}

/**
 * Direction of the latest value against the one before it, for the chart's
 * text-and-arrow indicator. Descriptive only (not a review cue).
 * @param {MeasurePoint[]} points ascending by date
 * @param {number} decimals
 * @returns {{arrow:string, delta:number}|null}
 */
export function latestDelta(points, decimals) {
  if (points.length < 2) return null;
  const f = 10 ** decimals;
  const delta = Math.round((/** @type {MeasurePoint} */ (points.at(-1)).value - /** @type {MeasurePoint} */ (points.at(-2)).value) * f) / f;
  return { arrow: delta > 0 ? '↑' : delta < 0 ? '↓' : '→', delta };
}
