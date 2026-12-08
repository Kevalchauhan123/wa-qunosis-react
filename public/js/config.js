// Runtime configuration for the browser app.
//
// The API address comes from /env.js, which sets window.__QUNOSIS_ENV__ before
// any module runs:
//   - `npm run build` writes dist/env.js from API_BASE_URL in frontend/.env
//   - `npm start` / `npm run dev` serve /env.js live from API_BASE_URL, so a
//     server can point at another API without rebuilding
//
// Order: localStorage 'qunosis.apiBase' (manual override for debugging),
// then API_BASE_URL from env.js, then <same host>:8080/v1 (local development only).

const env = (typeof window !== 'undefined' && window.__QUNOSIS_ENV__) || {};
const clean = (u) => String(u || '').trim().replace(/\/+$/, '');

let override = '';
try { override = clean(localStorage.getItem('qunosis.apiBase')); } catch { /* storage blocked */ }

const configured = clean(env.apiBaseUrl);

export const API_BASE = override || configured || `${location.protocol}//${location.hostname}:8080/v1`;

if (!override && !configured) {
  console.warn(`[qunosis] API_BASE_URL is not set in env.js; using ${API_BASE}. Set API_BASE_URL in frontend/.env and rebuild.`);
}
