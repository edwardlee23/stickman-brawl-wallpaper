// Notes that had gone stale after the modules (#620) and #625 (#684): the soak's skip list that
// nothing read, the loader's errors naming main.js for code now in util.js and fighter.js, and
// the benchmark's "every heavy setting" missing the settings added since #621
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as soak from './soak.mjs';
import { loadMain, RAND } from './load-main.mjs';
import { HEAVY } from '../scripts/bench.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('the soak test keeps no skip list, and nothing documents one (#684)', () => {
  assert.equal('KNOWN' in soak, false, 'tests/soak.mjs exports KNOWN');
  assert.doesNotMatch(read('scripts/soak.mjs'), /--known|KNOWN/);
  assert.doesNotMatch(read('AGENTS.md'), /KNOWN|--known/);
});

test("the loader's errors name the module that holds the code it patches (#684)", () => {
  assert.ok(read('wallpaper/util.js').includes(RAND), 'util.js has ' + RAND);
  assert.throws(() => loadMain({ patch: (s) => s.replace(RAND, '') }), /util\.js no longer has/);
  const LOOK = '  stepLook(dt) {\n';
  assert.ok(read('wallpaper/fighter.js').includes(LOOK), 'fighter.js has stepLook');
  assert.throws(() => loadMain({ look: false, patch: (s) => s.replace(LOOK, '  stepLook2(dt) {\n') }), /fighter\.js no longer has/);
});

test('the benchmark turns on the heavy settings added since #621 (#684)', () => {
  for (const k of ['props', 'movingplatforms', 'knockoutreplay']) assert.deepEqual(HEAVY[k], { value: true }, k);
  const panel = JSON.parse(read('wallpaper/project.json')).general.properties;
  for (const k of Object.keys(HEAVY)) assert.ok(k in panel, k + ' is not a setting');
});

test('the shots module names every projectile it moves, the boomerang too (#684)', () => {
  assert.match(read('wallpaper/shots.js').split('\n')[0], /boomerang/);
});
