// A knocked-out body lying on a ledge with a foot past its end: the foot flew in under the ledge, was
// put back out with the speed it came in with, and so flew in again in every step, which held its shin
// through the ledge (issue #920). Runs the modules in a sandbox and steps the ragdoll by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { INVARIANTS } from './soak.mjs';

const RULE = INVARIANTS.find((r) => r.id === 'bone-through-ledge');
// The body of the soak's "8f ledges items all 100% landscape king ffa steady moving", seed 1, at step 5018:
// each point's place from the ledge's right end and top, and its move in the last ragdoll step
const BODY = {
  hip: [-39.227, -1.543, 0.033, -0.039],
  sh: [-72.606, -8.24, -0.033, 0.285],
  head: [-85.715, -8.463, -0.033, 0.36],
  eB: [-57.01, -1.5, 0.041, 0],
  hB: [-74.01, -1.5, 0.038, 0],
  eF: [-88.216, -1.509, -0.07, -0.013],
  hF: [-105.216, -1.5, -0.127, -0.014],
  kB: [-17.219, -1.5, 0.013, 0],
  fB: [-39.219, -1.5, 0.012, 0.001],
  kF: [-17.638, -2.37, 0.02, -0.034],
  fF: [1.196, 8, -32.954, 5.998],
};

for (const side of [1, -1]) test('a foot put out from under the ' + (side > 0 ? 'right' : 'left') + ' end of a ledge does not fly in again (#920)', () => {
  const { game, window } = loadMain({ width: 1280, height: 720, look: false, expose: 'window.__in = { makeRag, stepRag };', properties: { platforms: { value: true }, fightercount: { value: 2 } } });
  const { makeRag, stepRag } = window.__in, q = game.platforms[0];
  Object.assign(q, { x0: 200, x1: 411.2, y: 279.6 });
  game.platforms.length = 1;
  const at = (x) => (side > 0 ? q.x1 + x : q.x0 - x);
  const r = makeRag(Object.fromEntries(Object.entries(BODY).map(([k, [x, y]]) => [k, { x: at(x), y: q.y + y }])), 0, 0);
  for (const [k, [, , dx, dy]] of Object.entries(BODY)) { r.pts[k].px = r.pts[k].x - side * dx; r.pts[k].py = r.pts[k].y - dy; }
  const f = { id: 1, rag: r }, says = [];
  let fast = 0;
  for (let i = 0; i < 180; i++) {
    stepRag(r, game.groundY(39.3)); stepRag(r, game.groundY(39.3));
    says.push(...RULE.check({ fighters: [f], game }));
    if (i >= 6) fast = Math.max(fast, Math.abs(r.pts.fF.x - r.pts.fF.px));
  }
  assert.deepEqual(says, []);
  assert.ok(fast < 5, 'the foot still moves ' + fast.toFixed(1) + ' a step');
});
