// Production build: copies public/ to dist/ and writes dist/env.js with the API address.
// The app is plain ES modules (no bundler), so "build" means: a clean, self-contained
// folder any static host (nginx, S3/CloudFront, Netlify, Cloudflare Pages…) or
// `npm start` can serve.
//
//   API_BASE_URL=https://api.example.com/v1 npm run build
//   (or set API_BASE_URL in frontend/.env)
//
// Fails if API_BASE_URL is missing, unless --allow-empty-api is passed (then the app
// falls back to <same host>:8080/v1, which is only right for local development).
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'public');
const out = join(root, 'dist');

const api = (process.env.API_BASE_URL || '').trim().replace(/\/+$/, '');
if (!api && !process.argv.includes('--allow-empty-api')) {
  console.error('API_BASE_URL is not set. Put it in frontend/.env (e.g. API_BASE_URL=https://api.example.com/v1) or pass it inline.');
  process.exit(1);
}
if (api && !/^https?:\/\/[^\s/]+/i.test(api)) {
  console.error(`API_BASE_URL must be an absolute http(s) URL, got: ${api}`);
  process.exit(1);
}
if (api && /^http:\/\/(?!localhost|127\.0\.0\.1)/i.test(api)) {
  console.warn(`Warning: API_BASE_URL uses plain http (${api}). Use https in production.`);
}
if (!existsSync(join(src, 'vendor', 'tabulator.js'))) {
  console.error('public/vendor is missing. Run "npm install" (it copies the vendor files).');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(src, out, { recursive: true, filter: (p) => !p.endsWith('.DS_Store') });

writeFileSync(join(out, 'env.js'), `window.__QUNOSIS_ENV__ = ${JSON.stringify({ apiBaseUrl: api })};\n`);

// Clean URLs + app-shell fallback for Netlify / Cloudflare Pages (ignored elsewhere)
writeFileSync(join(out, '_redirects'), [
  '/login          /login.html          200',
  '/terms          /terms.html          200',
  '/privacy        /privacy.html        200',
  '/data-deletion  /data-deletion.html  200',
  '',
].join('\n'));

console.log(`Built dist/ (API: ${api || '<same host>:8080/v1 fallback>'})`);
