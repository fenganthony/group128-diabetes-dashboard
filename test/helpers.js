import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
export const BASE = 'https://r4.smarthealthit.org';
export const PATIENT = '9bf59715-246f-4ce2-85a6-58c1757f8d21';

/**
 * Offline fetch that replays the recorded sandbox responses. First pages are
 * routed by resource type + LOINC code; `next` links are routed by the exact
 * URL recorded in the previous page, so pagination is exercised for real.
 */
export function replayFetch({ fail } = {}) {
  const byNext = new Map();
  for (const f of readdirSync(dir).filter((f) => /-page\d+\.json$/.test(f))) {
    const [, stem, n] = f.match(/^(.*)-page(\d+)\.json$/);
    const next = fixture(f).link?.find((l) => l.relation === 'next')?.url;
    if (next) byNext.set(next, `${stem}-page${Number(n) + 1}.json`);
  }
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init });
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (fail && fail(url)) return { ok: false, status: fail(url), json: async () => ({}) };
    if (byNext.has(url)) return ok(fixture(byNext.get(url)));
    const u = new URL(url);
    const type = u.pathname.split('/').filter(Boolean)[0];
    if (type === 'Patient') return ok(fixture('patient.json'));
    const code = u.searchParams.get('code') ?? '';
    const route =
      type === 'MedicationRequest' ? 'medreq' :
      type === 'Encounter' ? 'encounter' :
      code.includes('4548-4') ? 'hba1c' :
      code.includes('2339-0') ? 'glucose' :
      code.includes('39156-5') ? 'bmi' :
      code.includes('55284-4') ? 'bp' : null;
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    return ok(fixture(`${route}-page1.json`));
  };
  fn.calls = calls;
  return fn;
}
