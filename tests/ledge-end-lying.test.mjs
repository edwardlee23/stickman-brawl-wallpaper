// Runs main.js in a sandbox with floating platforms on and checks that a fighter knocked down
// near a ledge end lies along the ledge (issue #529). The landing slide kept x on the ledge
// (issue #111), but a lying body reaches about 90 px from x, so near an end its hip, shoulders
// and head hung in mid-air past the end. Math.random is fixed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;

function setup(z = 80, width = 1280, height = 720) {
  const { game } = loadMain({ random: 0.5, width, height, properties: { platforms: { value: true } } });
  const [a, e] = game.fighters;
  Object.assign(e, { x: game.worldW / 2, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  return { game, a, e, z };
}

// Runs the game until a has lain down and got up again, and returns each step where a was
// falling, lying or getting up with one of the given joints past the ledge's ends, or below it
function watch(game, a, p, ledge, keys = ['hip', 'head']) {
  const bad = [];
  let lay = false;
  for (let i = 0; i < 600; i++) {
    game.update(DT);
    if (a.state === 'down') lay = true;
    if (lay && !['fall', 'down', 'getup'].includes(a.state)) break;
    if (!['fall', 'down', 'getup'].includes(a.state)) continue;
    if (a.alt < ledge - 0.5) bad.push(`${a.state} below the ledge at alt ${a.alt.toFixed(1)}`);
    for (const [k, j] of keys.map(k => [k, a.W[k]])) {
      if (j.x < p.x0 || j.x > p.x1) bad.push(`${a.state} ${k} at x ${j.x.toFixed(1)} past ${p.x0.toFixed(1)}..${p.x1.toFixed(1)}`);
    }
  }
  return { lay, bad };
}

const ends = game => [...game.platforms].sort((p, q) => p.x0 - q.x0)
  .flatMap(p => [[p, p.x0 + 6, 'start'], [p, p.x1 - 6, 'end']]);

test('a fighter knocked down at either end of a ledge, facing either way, lies along it (#529)', () => {
  const probe = setup().game;
  for (let n = 0; n < ends(probe).length; n++) for (const facing of [-1, 1]) for (const dir of [-1, 1]) {
    const { game, a, z } = setup();
    const [p, x, end] = ends(game)[n];
    const ledge = game.groundY(z) - p.y;
    Object.assign(a, { x, z, alt: ledge, va: 0, vx: 0, vz: 0, rot: 0, rotV: 0, facing, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99 });
    a.knockDown(dir, 0.3);
    const r = watch(game, a, p, ledge);
    const tag = `ledge ${p.x0.toFixed(0)}..${p.x1.toFixed(0)} ${end}, facing ${facing}, hit from ${dir}`;
    assert.ok(r.lay, `${tag}: never lay down`);
    assert.deepEqual(r.bad.slice(0, 3), [], tag);
  }
});

test('a fighter launched onto a ledge end lands lying along it (#529)', () => {
  const probe = setup().game;
  for (let n = 0; n < ends(probe).length; n++) for (const facing of [-1, 1]) for (const vx of [-1, 1]) {
    const { game, a, z } = setup();
    const [p, x, end] = ends(game)[n];
    const ledge = game.groundY(z) - p.y;
    Object.assign(a, { x, z, alt: ledge + 30, va: 0, vx: 0, vz: 0, rot: 0, rotV: 0, facing, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99 });
    a.launch(vx, 0);
    const r = watch(game, a, p, ledge);
    const tag = `ledge ${p.x0.toFixed(0)}..${p.x1.toFixed(0)} ${end}, facing ${facing}, launched ${vx}`;
    assert.ok(r.lay, `${tag}: never lay down`);
    assert.deepEqual(r.bad.slice(0, 3), [], tag);
  }
});

// On a portrait screen a side ledge (66 wide at 720x1280) is shorter than a lying body (about
// 90): the hip stays over it, and the head reaches past the ledge's other end
test('at 720x1280, a fighter knocked down at either end of a side ledge lies with its hip over it (#529)', () => {
  const probe = setup(80, 720, 1280).game;
  for (let n = 0; n < ends(probe).length; n++) for (const facing of [-1, 1]) for (const dir of [-1, 1]) {
    const { game, a, z } = setup(80, 720, 1280);
    const [p, x, end] = ends(game)[n];
    const ledge = game.groundY(z) - p.y;
    Object.assign(a, { x, z, alt: ledge, va: 0, vx: 0, vz: 0, rot: 0, rotV: 0, facing, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99 });
    a.knockDown(dir, 0.3);
    const r = watch(game, a, p, ledge, ['hip']);
    const tag = `ledge ${p.x0.toFixed(0)}..${p.x1.toFixed(0)} ${end}, facing ${facing}, hit from ${dir}`;
    assert.ok(r.lay, `${tag}: never lay down`);
    assert.deepEqual(r.bad.slice(0, 3), [], tag);
  }
});
