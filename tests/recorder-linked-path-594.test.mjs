// Each recorder runs its main() only when it is the script node was started with. That test
// compared the path as typed with the real path, so a checkout reached through a symlink,
// junction or subst drive ran nothing and exited 0, --check included (#594).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// A link to the repository: a junction on Windows, which needs no extra rights there,
// and a directory symlink elsewhere
function linkedRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stickman-link-'));
  const link = path.join(dir, 'repo');
  fs.symlinkSync(ROOT, link, process.platform === 'win32' ? 'junction' : 'dir');
  t.after(() => { fs.unlinkSync(link); fs.rmSync(dir, { recursive: true, force: true }); });
  return link;
}

const run = (root, script, args) => spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { encoding: 'utf8' });

for (const [script, args, message] of [
  ['record-demo.mjs', ['--seed', 'abc'], /--seed takes a whole number from 0 to 4294967295/],
  ['record-settings.mjs', ['nosuch'], /No picture named nosuch/],
]) {
  test(script + ' started through a linked path still runs and fails on a bad argument', t => {
    for (const root of [ROOT, linkedRoot(t)]) {
      const r = run(root, script, args);
      assert.equal(r.status, 1, root + ': exit ' + r.status + ', output ' + JSON.stringify(r.stdout + r.stderr));
      assert.match(r.stderr, message, root);
    }
  });
}
