// Validates the built-in flow templates and the blank model locally.
// Run: npm run check
import { FLOW_TEMPLATES, BLANK_MODEL, validateModel } from '../public/js/flow-lib.js';

let failed = 0;
for (const [name, model] of [...FLOW_TEMPLATES.map((t) => [t.title, t.model]), ['Blank', BLANK_MODEL()]]) {
  const { errors, json } = validateModel(model);
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${name} (${json?.screens.length} screens)`);
  errors.forEach((e) => console.log('     -', e.message));
  failed += errors.length;
}
process.exit(failed ? 1 : 0);
