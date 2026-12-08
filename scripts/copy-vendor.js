// Copies browser builds of npm libraries into public/vendor so the static
// server can serve them (no bundler). Runs automatically after `npm install`.
import { mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  'tabulator.js': 'node_modules/tabulator-tables/dist/js/tabulator_esm.min.mjs',
  'tabulator.css': 'node_modules/tabulator-tables/dist/css/tabulator.min.css',
};
mkdirSync(join(root, 'public/vendor'), { recursive: true });
for (const [to, from] of Object.entries(FILES)) {
  copyFileSync(join(root, from), join(root, 'public/vendor', to));
  console.log(`vendor: ${to}`);
}
