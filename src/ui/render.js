// @ts-check
/**
 * Renders DashboardData into the existing index.html layout. Uses
 * textContent / createElement only (no innerHTML with data) so FHIR strings
 * cannot inject markup.
 * @typedef {import('../fhir/contract').DashboardData} DashboardData
 * @typedef {import('../fhir/contract').MeasurePoint} MeasurePoint
 * @typedef {import('./cues.js').Cue} Cue
 */
import { computeCues } from './cues.js';
import { chartGeometry } from './chart.js';
import { glucoseSeriesEvidence, latestDelta } from './evidence.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s));

/** @param {string} tag @param {Record<string,string>} [attrs] @param {(Node|string)[]} [kids] */
function h(tag, attrs = {}, kids = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
/** @param {string} tag @param {Record<string,string|number>} [attrs] @param {(Node|string)[]} [kids] */
function s(tag, attrs = {}, kids = []) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
}

export const fmtDate = (/** @type {string|null|undefined} */ iso) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '—';
const fmtMonth = (/** @type {number} */ ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** @param {'loading'|'ready'|'error'} state @param {string} [message] */
export function setState(state, message = '') {
  document.body.dataset.state = state;
  $('main').setAttribute('aria-busy', String(state === 'loading'));
  const banner = $('#stateBanner');
  banner.hidden = state === 'ready';
  banner.className = `state-banner ${state}`;
  $('#stateText').textContent = state === 'loading' ? 'Loading FHIR data…' : message;
  $('#retry').hidden = state !== 'error';
  if (state === 'error') {
    if ($('#patientName').textContent === 'Loading…') $('#patientName').textContent = 'Data unavailable';
    document.querySelectorAll('#metrics article.skeleton strong').forEach((el) => { el.textContent = '—'; });
  }
}

/** @param {DashboardData} d */
function renderPatient(d) {
  const p = d.patient;
  $('#patientName').textContent = p.displayName;
  const dob = p.birthDate ? new Date(`${p.birthDate}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC' }) : 'unknown';
  $('#patientMeta').textContent = `DOB ${dob} · ${p.gender[0].toUpperCase()}${p.gender.slice(1)}${p.ageYears != null ? ` · ${p.ageYears} y` : ''} · Patient/${p.provenance.id.slice(0, 8)}…`;
  $('#refreshed').textContent = new Date(d.retrievedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

/** @param {DashboardData} d */
function renderMetrics(d) {
  const last = (/** @type {keyof DashboardData['series']} */ k) => d.series[k].points.at(-1);
  const cards = [
    ['HbA1c', last('hba1c'), (/** @type {MeasurePoint} */ p) => [`${p.value}%`, '']],
    ['Glucose', last('glucose'), (/** @type {MeasurePoint} */ p) => [`${p.value} `, 'mg/dL']],
    ['BMI', last('bmi'), (/** @type {MeasurePoint} */ p) => [`${p.value} `, 'kg/m²']],
  ];
  const root = $('#metrics');
  root.replaceChildren();
  for (const [label, p, fmt] of /** @type {[string, MeasurePoint|undefined, Function][]} */ (cards)) {
    const [v, unit] = p ? fmt(p) : ['—', ''];
    root.append(h('article', p ? {} : { class: 'empty' }, [
      h('span', {}, [label]),
      h('strong', {}, [v, ...(unit ? [h('em', {}, [unit])] : [])]),
      h('small', {}, [p ? fmtDate(p.effective) : 'No supported result']),
    ]));
  }
  const sys = last('systolic'), dia = last('diastolic');
  root.append(h('article', sys && dia ? {} : { class: 'empty' }, [
    h('span', {}, ['Blood pressure']),
    h('strong', {}, sys && dia ? [`${sys.value}/${dia.value} `, h('em', {}, ['mm[Hg]'])] : ['—']),
    h('small', {}, [sys && dia ? fmtDate(sys.effective) : 'No supported result']),
  ]));
}

/**
 * Draws one longitudinal series into an SVG (shared by HbA1c and glucose).
 * @param {HTMLElement} svg
 * @param {MeasurePoint[]} pts ascending by date
 * @param {{label:string, step:number, decimals:number, fmt:(v:number)=>string, tick?:(v:number)=>string}} o
 * @returns {boolean} false when there is nothing to draw
 */
function drawTrend(svg, pts, o) {
  const g = chartGeometry(pts, { step: o.step });
  svg.replaceChildren();
  if (!g) {
    svg.setAttribute('aria-label', `No supported ${o.label} results`);
    svg.append(s('text', { x: 360, y: 140, 'text-anchor': 'middle', class: 'chart-empty' }, [`No supported ${o.label} results for this patient`]));
    return false;
  }
  const grid = s('g', { class: 'grid' }), labels = s('g', { class: 'labels' });
  for (const t of g.yTicks) {
    grid.append(s('line', { x1: 55, y1: t.y, x2: 690, y2: t.y }));
    labels.append(s('text', { x: 10, y: t.y + 5 }, [(o.tick ?? o.fmt)(t.value)]));
  }
  g.xTicks.forEach((t, i) => labels.append(s('text', { x: t.x, y: 263, 'text-anchor': i === 0 ? 'start' : i === g.xTicks.length - 1 ? 'end' : 'middle' }, [fmtMonth(t.ms)])));
  const line = s('polyline', { points: g.dots.map((p) => `${p.x},${p.y}`).join(' ') });
  const dots = s('g', { class: 'dots' });
  g.dots.forEach((p, i) => dots.append(s('circle', { cx: p.x, cy: p.y, r: i === g.dots.length - 1 ? 7 : 6 }, [
    s('title', {}, [`${fmtDate(p.point.effective)}: ${o.fmt(p.point.value)} (Observation/${p.point.provenance.id})`]),
  ])));
  svg.append(grid, labels, line, dots);
  const first = pts[0], lastP = pts.at(-1);
  svg.setAttribute('aria-label', `${o.label}, ${pts.length} supported results from ${fmtDate(first.effective)} (${o.fmt(first.value)}) to ${fmtDate(lastP?.effective)} (${lastP ? o.fmt(lastP.value) : ''})`);
  return true;
}

/** @param {DashboardData} d @param {Cue|undefined} cue */
function renderChart(d, cue) {
  const pts = d.series.hba1c.points;
  const badge = $('#trendBadge');
  const ok = drawTrend($('#hba1cChart'), pts, { label: 'HbA1c', step: 0.5, decimals: 1, fmt: (v) => `${v.toFixed(1)}%` });
  if (!ok) { badge.hidden = true; return; }
  $('#chartCount').textContent = `${pts.length} supported HbA1c observations`;
  if (cue?.kind === 'change') {
    const [last, prev] = cue.evidence;
    const delta = Math.round((last.value - prev.value) * 10) / 10;
    badge.textContent = `${delta > 0 ? '↑' : delta < 0 ? '↓' : '→'} ${Math.abs(delta).toFixed(1)} pts vs. previous`;
    badge.hidden = false;
  } else badge.hidden = true;
}

/** @param {DashboardData} d */
function renderGlucose(d) {
  const pts = d.series.glucose.points;
  const badge = $('#glucoseBadge');
  const ok = drawTrend($('#glucoseChart'), pts, { label: 'glucose', step: 10, decimals: 0, fmt: (v) => `${Math.round(v)} mg/dL`, tick: (v) => `${Math.round(v)}` });
  $('#glucoseCount').textContent = ok ? `${pts.length} supported glucose observations` : 'No supported glucose observations';
  /** @type {HTMLButtonElement} */ ($('#openGlucoseEvidence')).disabled = !ok;
  const dl = latestDelta(pts, 0);
  badge.hidden = !dl;
  if (dl) badge.textContent = `${dl.arrow} ${Math.abs(dl.delta)} mg/dL vs. previous`;
}

/** @param {Cue} c */
function fillEvidence(c) {
  $('#evidenceTitle').textContent = c.title;
  $('#evidenceRule').replaceChildren(h('b', {}, ['Rule: ']), c.rule);
  const body = $('#evidenceRows');
  body.replaceChildren(...(c.evidence.length ? c.evidence : []).map((p) =>
    h('tr', {}, [h('td', {}, [fmtDate(p.effective)]), h('td', {}, [`${p.value}${p.unit === '%' ? '%' : ` ${p.unit}`}`]), h('td', {}, [p.loinc]), h('td', {}, [h('code', {}, [`Observation/${p.provenance.id}`])])])));
  if (!c.evidence.length) body.append(h('tr', {}, [h('td', { colspan: '4' }, ['No supporting observations (nothing matched the supported code and unit).'])]));
  $('#evidenceQuality').textContent = c.evidence.length ? '✓ Recognized code   ✓ Expected unit   ✓ Valid effective dates' : '';
  $('#evidenceQuality').hidden = !c.evidence.length;
}

/** @param {Cue[]} cues */
function renderCues(cues) {
  const primary = /** @type {HTMLButtonElement} */ ($('#openEvidence2'));
  const list = $('#cueList');
  list.replaceChildren();
  const [first, ...rest] = cues;
  primary.hidden = !first;
  if (first) {
    primary.replaceChildren(h('b', {}, [first.title]), h('span', {}, [first.detail]));
    primary.classList.toggle('warning', first.kind === 'unavailable');
    primary.dataset.cue = first.id;
  }
  for (const c of rest) {
    const b = h('button', { class: `cue${c.kind === 'unavailable' ? ' warning' : ''}`, type: 'button' }, [h('b', {}, [c.title]), h('span', {}, [c.detail])]);
    b.addEventListener('click', () => { fillEvidence(c); /** @type {HTMLDialogElement} */ ($('#evidence')).showModal(); });
    list.append(b);
  }
  $('#cueEmpty').hidden = cues.length > 0;
}

/** @param {DashboardData} d */
function renderMeds(d) {
  const root = $('#medList');
  root.replaceChildren(...d.activeMedications.map((m) => h('p', {}, [h('b', {}, [m.name]), h('span', {}, [`${m.status}${m.authoredOn ? ` · since ${fmtDate(m.authoredOn)}` : ''}`])])));
  if (!d.activeMedications.length) root.append(h('p', { class: 'empty-note' }, ['No active MedicationRequest resources']));
}

/** @param {DashboardData} d */
function renderEncounters(d) {
  const root = $('#encounterList');
  root.replaceChildren(...d.recentEncounters.slice(0, 4).map((e) => h('div', {}, [h('b', {}, [fmtDate(e.start)]), h('span', {}, [e.type.replace(/ \(procedure\)$/, '')])])));
  if (!d.recentEncounters.length) root.append(h('div', {}, [h('span', {}, ['No encounters found'])]));
}

/** @type {{cues: Cue[], ev: Cue|undefined, glucose: Cue|undefined}} */
let current = { cues: [], ev: undefined, glucose: undefined };
let bound = false;

/** @param {DashboardData} d */
export function render(d) {
  const cues = computeCues(d);
  const a1c = cues.find((c) => c.id.startsWith('hba1c'));
  renderPatient(d);
  renderMetrics(d);
  renderChart(d, a1c);
  renderGlucose(d);
  renderCues(cues);
  renderMeds(d);
  renderEncounters(d);
  // The two evidence buttons (wired by app.js) always show the HbA1c cue.
  const ev = a1c ?? cues[0];
  if (ev) fillEvidence(ev);
  current = { cues, ev, glucose: glucoseSeriesEvidence(d.series.glucose.points) };
  if (!bound) {
    bound = true;
    for (const id of ['#openEvidence', '#openEvidence2']) {
      $(id).addEventListener('click', () => { const c = current.cues.find((x) => x.id === $(id).dataset.cue) ?? current.ev; if (c) fillEvidence(c); });
    }
    // After any evidence view closes, the dialog returns to the HbA1c cue so
    // the two HbA1c buttons and the guided demo always show the reviewed rule.
    $('#evidence').addEventListener('close', () => { if (current.ev) fillEvidence(current.ev); });
    $('#openGlucoseEvidence').addEventListener('click', () => {
      if (!current.glucose?.evidence.length) return;
      fillEvidence(current.glucose);
      /** @type {HTMLDialogElement} */ ($('#evidence')).showModal();
    });
  }
  /** @type {HTMLButtonElement} */ ($('#openEvidence')).disabled = !ev;
  $('#openEvidence').dataset.cue = ev?.id ?? '';
  $('#unsupportedNote').hidden = !d.unsupported.length;
  $('#unsupportedNote').textContent = d.unsupported.length ? `${d.unsupported.length} record(s) were not shown because they use an unsupported code, unit or status.` : '';
}
