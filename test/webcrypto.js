// Node 18 has no global `crypto` (it became global in Node 19). Browsers and
// Node 19+ already provide it, so this only fills the gap for Node 18 when the
// SMART client runs under the test runner or the end-to-end script.
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) globalThis.crypto = /** @type {Crypto} */ (/** @type {unknown} */ (webcrypto));
