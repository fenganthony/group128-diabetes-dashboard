// @ts-check
/**
 * Data quality summary: what the dashboard shows, what it left out and why.
 * Built only from the data contract, so it describes the same data the
 * charts use. It makes no clinical statement.
 * @typedef {import('../fhir/contract').DashboardData} DashboardData
 */
import { MEASURES } from '../fhir/terminology.js';

const ROWS = /** @type {const} */ ([
  ['hba1c', 'HbA1c'], ['glucose', 'Glucose'], ['bmi', 'BMI'], ['systolic', 'Systolic BP'], ['diastolic', 'Diastolic BP'],
]);

/** @param {DashboardData} d */
export function dataQuality(d) {
  const rows = ROWS.map(([key, label]) => {
    const pts = d.series[key].points;
    return {
      key, label,
      loinc: MEASURES[key].codes.join(', '),
      unit: MEASURES[key].units.join(', '),
      shown: pts.length,
      first: pts[0]?.effective ?? null,
      last: pts.at(-1)?.effective ?? null,
    };
  });
  /** @type {Map<string, number>} */ const byReason = new Map();
  for (const u of d.unsupported) byReason.set(u.reason, (byReason.get(u.reason) ?? 0) + 1);
  const allPoints = ROWS.flatMap(([k]) => d.series[k].points);
  return {
    rows,
    shownTotal: rows.filter((r) => r.key !== 'diastolic').reduce((n, r) => n + r.shown, 0),
    excludedTotal: d.unsupported.length,
    excluded: [...byReason].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    truncated: d.unsupported.some((u) => /truncated/.test(u.reason)),
    allHaveSource: allPoints.every((p) => Boolean(p.provenance?.id && p.provenance?.resourceType === 'Observation')),
    medications: d.activeMedications.length,
    encounters: Math.min(d.recentEncounters.length, 4), // the encounter panel lists the latest 4
    source: d.patient.provenance.source,
  };
}
