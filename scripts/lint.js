// Lint without extra dependencies: syntax-checks every JavaScript file and
// checks that every relative `import` in public/js points at a file that exists
// (no bundler, so a wrong path only shows up in the browser otherwise).
//   npm run lint
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  if (f === 'node_modules' || f === 'vendor' || f === 'dist') return [];
  return statSync(p).isDirectory() ? walk(p) : /\.(m?js)$/.test(f) ? [p] : [];
});

const files = [...walk(join(root, 'public')), ...walk(join(root, 'scripts')), join(root, 'server.js')];
let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    failed++;
    console.log(`FAIL ${relative(root, f)}\n${e.stderr}`);
  }
  if (!f.includes(`${join(root, 'public')}`)) continue;
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
    const spec = m[1] || m[2];
    if (!existsSync(resolve(dirname(f), spec))) {
      failed++;
      console.log(`FAIL ${relative(root, f)}: import "${spec}" not found`);
    }
  }
}
console.log(`${files.length} files checked, ${failed} problem(s)`);
process.exit(failed ? 1 : 0);
