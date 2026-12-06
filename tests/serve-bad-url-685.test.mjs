// scripts/serve.mjs and a request it cannot serve (issue #685): a malformed escape or a NUL byte
// in the path once threw out of the request handler and stopped the server, and a path that
// climbs out of the folder reached the disk when a file() hook gave its own path for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { serve, ROOT } from '../scripts/serve.mjs';

const status = async (url, p) => (await fetch(url + p)).status;

test('a malformed escape or a NUL byte gets an error status, and the server keeps serving (#685)', async () => {
  const s = await serve();
  try {
    assert.equal(await status(s.url, 'main.js'), 200);
    for (const p of ['%E0', 'main.js%00', '%00']) {
      const code = await status(s.url, p);
      assert.ok(code === 400 || code === 404, p + ' gave ' + code);
      assert.equal(await status(s.url, 'main.js'), 200, 'still serving after ' + p);
    }
  } finally {
    await s.close();
  }
});

test('a path out of the folder is 404 through a file() hook too (#685)', async () => {
  // As bench.mjs --main <dir> does: every name joined to another folder
  const s = await serve({ file: name => path.join(ROOT, name) });
  try {
    assert.equal(await status(s.url, 'main.js'), 200);
    for (const p of ['..%2fpackage.json', '..%2Fpackage.json', '%2e%2e%2fpackage.json', '..%5cpackage.json', 'x%2f..%2f..%2fpackage.json']) {
      assert.equal(await status(s.url, p), 404, p);
    }
  } finally {
    await s.close();
  }
});
