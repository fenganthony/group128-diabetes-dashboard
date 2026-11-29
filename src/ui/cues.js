// @ts-check
/**
 * Review cues. Deliberately limited to the single rule already reviewed in
 * Sprint 4 (latest vs. immediately preceding HbA1c) plus "unavailable"
 * notices. Cues describe a direct comparison only: no severity, no
 * diagnosis, no treatment advice. New rules require mentor review.
 * @typedef {import('../fhir/contract').DashboardData} DashboardData
 * @typedef {import('../fhir/contract').MeasurePoint} MeasurePoint
 * @typedef {{id:string, kind:'change'|'unavailable', title:string, detail:string, rule:string, evidence:MeasurePoint[]}} Cue
 */

export const HBA1C_RULE =
  'Compares the latest supported HbA1c value with the immediately preceding supported value (rounded to 0.1%). Reports the direction only.';

/** @param {MeasurePoint[]} points @returns {Cue|null} */
export function hba1cChangeCue(points) {
  if (points.length < 2) return null;
  const prev = points.at(-2), last = points.at(-1);
  if (!prev || !last) return null;
  const delta = Math.round((last.value - prev.value) * 10) / 10;
  const dir = delta > 0 ? 'increased' : delta < 0 ? 'decreased' : 'unchanged';
  return {
    id: 'hba1c-change',
    kind: 'change',
    title: `HbA1c ${dir}`,
    detail: `${prev.value}% → ${last.value}% (previous vs. latest supported result)`,
    rule: HBA1C_RULE,
    evidence: [last, prev],
  };
}

/** @param {DashboardData} d @returns {Cue[]} */
export function computeCues(d) {
  /** @type {Cue[]} */ const cues = [];
  const a1c = hba1cChangeCue(d.series.hba1c.points);
  if (a1c) cues.push(a1c);
  else if (d.series.hba1c.points.length === 1) {
    cues.push({ id: 'hba1c-single', kind: 'unavailable', title: 'HbA1c comparison unavailable', detail: 'Only one supported HbA1c result', rule: HBA1C_RULE, evidence: d.series.hba1c.points });
  }
  const missing = [
    ['hba1c', 'HbA1c'], ['glucose', 'Glucose'], ['bmi', 'BMI'], ['systolic', 'Blood pressure'],
  ].filter(([k]) => d.series[/** @type {keyof DashboardData['series']} */ (k)].points.length === 0);
  for (const [k, label] of missing) {
    cues.push({ id: `${k}-missing`, kind: 'unavailable', title: `${label} unavailable`, detail: 'No supported result for this patient', rule: 'Shown when no observation matches the supported code and unit.', evidence: [] });
  }
  return cues;
}
