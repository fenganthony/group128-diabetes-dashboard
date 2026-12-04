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

export const BP_SERIES_RULE =
  'Lists every supported blood-pressure reading (systolic LOINC 8480-6 and diastolic 8462-4, mm[Hg]) shown in the chart, newest first. No comparison rule is applied.';

/**
 * Pairs systolic and diastolic points that come from the same Observation
 * (one BP panel) into readings for the evidence table.
 * @param {MeasurePoint[]} systolic ascending by date
 * @param {MeasurePoint[]} diastolic ascending by date
 * @returns {Cue}
 */
export function bpSeriesEvidence(systolic, diastolic) {
  const dia = new Map(diastolic.map((p) => [`${p.provenance.id}|${p.effective}`, p]));
  const readings = systolic.map((s) => {
    const d = dia.get(`${s.provenance.id}|${s.effective}`);
    return /** @type {MeasurePoint} */ ({ ...s, value: /** @type {any} */ (d ? `${s.value}/${d.value}` : `${s.value}/—`), loinc: d ? `${s.loinc} / ${d.loinc}` : s.loinc });
  });
  return {
    id: 'bp-series',
    kind: 'unavailable',
    title: readings.length ? `Blood pressure readings (${readings.length})` : 'Blood pressure unavailable',
    detail: readings.length ? 'All supported readings shown in the blood-pressure trend' : 'No supported result for this patient',
    rule: BP_SERIES_RULE,
    evidence: readings.reverse(),
  };
}
