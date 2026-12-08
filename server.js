// Qunosis Connect — frontend server (static files only, no backend code).
//
// Serves the browser app. All data comes from the Qunosis API (the separate
// backend app), whose address is API_BASE_URL.
//
//   npm run dev     serves public/ (no build needed)
//   npm run build   copies public/ to dist/ and writes dist/env.js
//   npm start       serves dist/ (production)
//
// Settings (environment or frontend/.env):
//   HOST           address to listen on        (default 0.0.0.0)
//   PORT           port                        (default 3100)
//   API_BASE_URL   e.g. https://api.example.com/v1. When set, /env.js is
//                  generated from it on every request, so it overrides the
//                  env.js written at build time.
//   STATIC_DIR     folder to serve             (default dist, or public with --dev)

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const arg = (name) => process.argv.find((x) => x.startsWith(`--${name}=`))?.slice(name.length + 3);
const DEV = process.argv.includes('--dev');

const HOST = arg('host') || process.env.HOST || '0.0.0.0';
const PORT = Number(arg('port') || process.env.PORT || 3100);
const DIR = resolve(ROOT, arg('dir') || process.env.STATIC_DIR || (DEV ? 'public' : 'dist'));
const API_BASE_URL = (process.env.API_BASE_URL || '').trim().replace(/\/+$/, '');

if (!existsSync(join(DIR, 'index.html'))) {
  console.error(`No index.html in ${DIR}. Run "npm run build" first (or "npm run dev" to serve public/).`);
  process.exit(1);
}
if (!existsSync(join(DIR, 'vendor', 'tabulator.js'))) {
  console.warn(`Warning: ${join(DIR, 'vendor')} is missing. Run "npm install" (and "npm run build" for dist/).`);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.json': 'application/json',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
};
// Clean URLs for the standalone pages. The app itself uses #/hash routes.
const PAGES = { '/': 'index.html', '/login': 'login.html', '/terms': 'terms.html', '/privacy': 'privacy.html', '/data-deletion': 'data-deletion.html' };

function send(res, status, body, type, extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...SECURITY, ...extra });
  res.end(body);
}
const json = (res, status, body) => send(res, status, JSON.stringify(body), 'application/json', { 'Cache-Control': 'no-store' });

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { return json(res, 400, { error: 'Bad request' }); }

  if (url.pathname === '/healthz') return json(res, 200, { status: 'ok' });
  // The old /api/* endpoints moved to the Qunosis API (/v1/*)
  if (url.pathname.startsWith('/api/')) {
    return json(res, 410, { error: 'This endpoint moved to the Qunosis API (/v1). Reload the app.' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });

  // Old addresses (/login.html, /index.html …) → the clean URL, keeping ?query
  const clean = Object.keys(PAGES).find((k) => `/${PAGES[k]}` === url.pathname);
  if (clean) {
    res.writeHead(301, { Location: clean + url.search, 'Cache-Control': 'no-cache', ...SECURITY });
    return res.end();
  }

  if (url.pathname === '/env.js' && API_BASE_URL) {
    const body = `window.__QUNOSIS_ENV__ = ${JSON.stringify({ apiBaseUrl: API_BASE_URL })};\n`;
    return send(res, 200, req.method === 'HEAD' ? undefined : body, MIME['.js'], { 'Cache-Control': 'no-store' });
  }

  let rel;
  try { rel = normalize(PAGES[url.pathname] || decodeURIComponent(url.pathname).replace(/^\/+/, '')); } catch { return json(res, 400, { error: 'Bad path' }); }
  const file = resolve(DIR, rel);
  if (file !== DIR && !file.startsWith(DIR + sep)) return json(res, 400, { error: 'Bad path' });

  try {
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    const body = req.method === 'HEAD' ? undefined : await readFile(file);
    return send(res, 200, body, MIME[extname(file).toLowerCase()] || 'application/octet-stream');
  } catch {
    // Missing asset (has an extension): real 404 so a broken script/style is visible
    if (extname(rel)) return send(res, 404, req.method === 'HEAD' ? undefined : 'Not found', 'text/plain; charset=utf-8');
    // Anything else: the app shell (it routes with #/hash and sends signed-out users to /login)
    const body = req.method === 'HEAD' ? undefined : await readFile(join(DIR, 'index.html'));
    return send(res, 200, body, MIME['.html']);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Qunosis Connect frontend: serving ${DIR} on http://${HOST}:${PORT}`);
  console.log(API_BASE_URL ? `API: ${API_BASE_URL} (from API_BASE_URL)` : 'API: from env.js in the served folder (API_BASE_URL not set)');
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
