// @ts-check
/**
 * Chooses the data source and drives loading / ready / error states.
 * - SMART session in this tab (set by smart.html) → live, authorized FHIR.
 * - otherwise → recorded sandbox snapshot (same contract, no network/login),
 *   so the public demo and guided tour keep working.
 */
import { createFhirClient, loadDashboard } from '../fhir/client.js';
import { render, setState } from './render.js';

const SESSION = 'g128.smart.session';
const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s));

function session() {
  try { return JSON.parse(sessionStorage.getItem(SESSION) ?? 'null'); } catch { return null; }
}

/** @param {'live'|'snapshot'} mode */
function setMode(mode) {
  $('#modeBadge').textContent = mode === 'live' ? 'Live · SMART sandbox' : 'Recorded snapshot';
  $('#connect').hidden = mode === 'live';
  $('#disconnect').hidden = mode !== 'live';
}

async function load() {
  setState('loading');
  const s = session();
  try {
    let data;
    if (s?.accessToken) {
      setMode('live');
      data = await loadDashboard(createFhirClient({ baseUrl: s.iss, accessToken: s.accessToken }), s.patientId);
    } else {
      setMode('snapshot');
      const res = await fetch('data/demo-snapshot.json');
      if (!res.ok) throw new Error(`Snapshot unavailable (${res.status})`);
      data = await res.json();
    }
    render(data);
    setState('ready');
    // @ts-ignore expose for debugging / the guided demo
    window.dashboardData = data;
  } catch (e) {
    const err = /** @type {any} */ (e);
    const msg = err?.kind === 'auth' ? 'Your SMART session has expired or was not authorized. Reconnect to continue.'
      : err?.kind === 'network' ? 'Could not reach the FHIR server. Check your connection and retry.'
      : `Could not load data: ${err?.message ?? 'unknown error'}`;
    if (err?.kind === 'auth') { try { sessionStorage.removeItem(SESSION); } catch {} }
    setState('error', msg);
  }
}

$('#retry').addEventListener('click', load);
$('#connect').addEventListener('click', () => location.assign('smart.html?start=1'));
$('#disconnect').addEventListener('click', () => { try { sessionStorage.removeItem(SESSION); } catch {} load(); });
load();
