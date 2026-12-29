// Two fighters whose strikes met each wait a time of their own before the next strike, as after any
// move (#1067): with one martial art on they walked back in alike and clashed again, up to nine times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

// Two fighters who are ready to strike clash; returns what each then waits. drive: how hard the music plays
function waits({ random = lcg(1067), drive = 0 } = {}) {
  const { game, window } = loadMain({ random, look: false, expose: 'window.__in = { clash, music };',
    properties: { audioreactive: { value: drive > 0 } }, globals: { performance: { now: () => 0 } } });
  const [a, b] = game.fighters, P = { x: 400, y: 300 };
  Object.assign(window.__in.music, { beat: drive, t: 0 });
  for (const f of [a, b]) { f.cool = -1; f.W = f.joints(); }
  window.__in.clash(a, b, P, P);
  assert.deepEqual([a.state, b.state], ['hit', 'hit']);
  return { cool: [a.cool, b.cool], drive: 1 / (1 + 2 * (game.cfg.audio ? game.cfg.audioStrength : 0)) };
}

test('after a clash the two wait 0.15 to 0.7 s, each its own time (#1067)', () => {
  const [a, b] = waits().cool;
  for (const c of [a, b]) assert.ok(c >= 0.15 && c <= 0.7, 'it waits ' + c);
  assert.ok(Math.abs(a - b) > 1 / 60, 'both wait ' + a);
  assert.deepEqual(waits({ random: () => 0 }).cool, [0.15, 0.15]);
  for (const c of waits({ random: () => 1 }).cool) assert.ok(Math.abs(c - 0.7) < 1e-9, 'it waits ' + c + ' at most');
});

test('music shortens the wait after a clash as it does after a move (#1067)', () => {
  const w = waits({ random: () => 0, drive: 1 });
  assert.ok(w.drive < 1, 'React to music is off');
  for (const c of w.cool) assert.ok(Math.abs(c - 0.15 * w.drive) < 1e-9, 'it waits ' + c);
});
