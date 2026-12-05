// @ts-check
/** Pure SVG geometry for the longitudinal chart (viewBox 720×270). */
export const BOX = { x0: 70, x1: 670, y0: 40, y1: 235 };

/**
 * @param {{value:number, effective:string}[]} points ascending by date
 * @param {{step?:number, ticks?:number}} [o]
 */
export function chartGeometry(points, { step = 0.5, ticks = 4 } = {}) {
  if (!points.length) return null;
  const vals = points.map((p) => p.value);
  const pad = step * 0.4;
  const lo = Math.floor((Math.min(...vals) - pad) / step) * step;
  const raw = Math.ceil((Math.max(...vals) + pad) / step) * step;
  // Equal-sized intervals that are whole multiples of `step`.
  const interval = Math.max(1, Math.ceil((raw - lo) / (ticks - 1) / step - 1e-9)) * step;
  const hi = lo + interval * (ticks - 1);
  const t = points.map((p) => Date.parse(p.effective));
  const t0 = Math.min(...t), t1 = Math.max(...t);
  const x = (/** @type {number} */ ms) => (t1 === t0 ? (BOX.x0 + BOX.x1) / 2 : BOX.x0 + ((ms - t0) / (t1 - t0)) * (BOX.x1 - BOX.x0));
  const y = (/** @type {number} */ v) => BOX.y1 - ((v - lo) / (hi - lo)) * (BOX.y1 - BOX.y0);
  const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;
  const yTicks = Array.from({ length: ticks }, (_, i) => {
    const v = hi - (i * (hi - lo)) / (ticks - 1);
    return { value: round(v), y: round(y(v)) };
  });
  const xTicks = (t1 === t0 ? [t0] : Array.from({ length: 4 }, (_, i) => t0 + (i * (t1 - t0)) / 3)).map((ms) => ({ ms, x: round(x(ms)) }));
  return { lo, hi, yTicks, xTicks, dots: points.map((p, i) => ({ x: round(x(t[i])), y: round(y(p.value)), point: p })) };
}

/**
 * Geometry for several series on one shared scale (e.g. systolic and
 * diastolic blood pressure). Same box and tick rules as chartGeometry.
 * @param {{value:number, effective:string}[][]} seriesList each ascending by date
 * @param {{step?:number, ticks?:number}} [o]
 */
export function multiChartGeometry(seriesList, o = {}) {
  const all = seriesList.flat();
  if (!all.length) return null;
  // Build the shared scale from every point, then place each series on it.
  const sorted = [...all].sort((a, b) => Date.parse(a.effective) - Date.parse(b.effective));
  const base = /** @type {NonNullable<ReturnType<typeof chartGeometry>>} */ (chartGeometry(sorted, o));
  const t = all.map((p) => Date.parse(p.effective));
  const t0 = Math.min(...t), t1 = Math.max(...t);
  const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;
  const x = (/** @type {number} */ ms) => (t1 === t0 ? (BOX.x0 + BOX.x1) / 2 : BOX.x0 + ((ms - t0) / (t1 - t0)) * (BOX.x1 - BOX.x0));
  const y = (/** @type {number} */ v) => BOX.y1 - ((v - base.lo) / (base.hi - base.lo)) * (BOX.y1 - BOX.y0);
  return {
    lo: base.lo, hi: base.hi, yTicks: base.yTicks, xTicks: base.xTicks,
    lines: seriesList.map((pts) => pts.map((p) => ({ x: round(x(Date.parse(p.effective))), y: round(y(p.value)), point: p }))),
  };
}
