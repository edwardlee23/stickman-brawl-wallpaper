// A knocked-out body draped over the end of a drifting ledge, its chest on the top and its feet on the
// floor, is not carried with the ledge. As the end came out over it, a foot and a knee past the end were
// left under the ledge, while the rest of the body lay on its top (issue #1079). Runs the modules in a
// sandbox and moves the ledge and the ragdoll by themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { INVARIANTS } from './soak.mjs';

const SUNK = INVARIANTS.find((r) => r.id === 'sunk');
// The body of the soak's "8f ledges items all 200% ultrawide normal ffa steady moving", seed 2, at step
// 1896: each point's place from the ledge's right end and top. The floor is 36.4 under the top there
const BODY = {
  hip: [16.4, 3.7], sh: [-16, -6.6], head: [-28.4, -10.5], eB: [-32.3, -1.5], hB: [-49.3, -1.7], eF: [-32.3, -1.5], hF: [-49.3, -1.5],
  kB: [6.9, 23.5], fB: [25.7, 34.9], kF: [25.3, 23.8], fF: [4.3, 30.4],
};
const FLOOR = 36.4, DRIFT = 0.28;   // How far the ledge moved in a step there

// The body at the right (side 1) or left end of a ledge that has the floor to itself
function draped(side) {
  const { game, window } = loadMain({ width: 2560, height: 720, look: false, expose: 'window.__in = { makeRag, stepRag, carryLedge };',
    properties: { platforms: { value: true }, figurescale: { value: 200 }, fightercount: { value: 2 } } });
  const { makeRag, stepRag, carryLedge } = window.__in, q = game.platforms[0], f = game.fighters[0];
  game.platforms.length = 1;
  Object.assign(q, { x0: 600, x1: 811.2 });
  f.z += q.y + FLOOR - game.groundY(f.z);
  const end = side > 0 ? q.x1 : q.x0;
  f.W = Object.fromEntries(Object.entries(BODY).map(([k, [x, y]]) => [k, { x: end + side * x, y: q.y + y }]));
  f.setState('ko');
  f.rag = makeRag(f.W, 0, 0);
  const step = (dx) => {
    carryLedge(q, dx, 0);
    for (let i = 0; i < 2; i++) stepRag(f.rag, game.groundY(f.z));
  };
  return { game, f, q, step, carryLedge, past: (o) => (side > 0 ? o.x - q.x1 : q.x0 - o.x) };
}

for (const side of [1, -1]) test('the ' + (side > 0 ? 'right' : 'left') + ' end of a drifting ledge takes along the legs that hang past it (#1079)', () => {
  const { game, f, step, past } = draped(side), prev = new Map([[f, { rag: true }]]), says = [];
  assert.ok(Math.abs(game.groundY(f.z) - game.platforms[0].y - FLOOR) < 1e-6);
  for (let i = 0; i < 100; i++) {
    step(side * DRIFT);
    says.push(...SUNK.check({ fighters: [f], game, prev }));
    for (const k of ['kB', 'fB', 'kF', 'fF']) if (past(f.rag.pts[k]) < 0) says.push(k + ' is under the ledge in step ' + i);
  }
  assert.deepEqual(says, []);
});

for (const side of [1, -1]) test('the ' + (side > 0 ? 'right' : 'left') + ' end takes along only what it comes out over, at the speed it had (#1079)', () => {
  const { f, q, carryLedge } = draped(side), P = f.rag.pts, end = side > 0 ? q.x1 : q.x0;
  const put = (k, x, y) => Object.assign(P[k], { x: end + side * x, y: q.y + y, px: end + side * x - 0.5, py: q.y + y });
  put('kB', 0.1, 20);   // Hanging just past the end
  put('kF', 5, 20);     // Too far past it to be reached
  put('fF', -3, 20);    // Under the ledge already
  put('hip', 0.1, -20); // Over the top
  const was = Object.fromEntries(Object.entries(P).map(([k, o]) => [k, { ...o }]));
  carryLedge(q, side * DRIFT, 0);
  for (const [k, o] of Object.entries(P)) {
    const by = k === 'kB' ? side * DRIFT : 0;
    assert.ok(Math.abs(o.x - was[k].x - by) < 1e-9 && Math.abs(o.px - was[k].px - by) < 1e-9, k + ' moved by ' + (o.x - was[k].x) + ', its last place by ' + (o.px - was[k].px));
  }
});
