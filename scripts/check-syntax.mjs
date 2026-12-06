// Checks the syntax of every script in wallpaper/ (issue #620), the first step of npm run check.
// node --check takes one file, so each module is checked in turn, read from stdin with
// --input-type=module: as an ES module, as a browser reads <script type="module">, whatever
// package.json says. (Given a .js path outside a "type": "module" package, Node 24 passes a
// module with a syntax error.)
//
//   node scripts/check-syntax.mjs            # wallpaper/
//   node scripts/check-syntax.mjs <folder>   # another folder

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'wallpaper'));
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: fs.readFileSync(path.join(dir, f)), stdio: ['pipe', 'inherit', 'pipe'] });
  if (r.status !== 0) { failed++; console.error(path.join(dir, f) + ' (as [stdin] below):\n' + r.stderr.toString()); }
}
if (!files.length) { console.error('no .js files in ' + dir); process.exit(1); }
if (failed) { console.error(failed + ' of ' + files.length + ' modules failed the syntax check'); process.exit(1); }
