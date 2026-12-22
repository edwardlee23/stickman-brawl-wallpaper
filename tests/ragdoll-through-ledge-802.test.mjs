// Runs main.js in a sandbox and checks that a body knocked out round a ledge's end does not stay
// astride it with a bone through the ledge (issue #802): a leg that hung beside the end swung in
// under the ledge, the hip then moved in over its top, and the thigh stayed through it for
// seconds. Then checks that the soak reports such a body, however fast its points read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';
import { INVARIANTS } from './soak.mjs';

const RULE = INVARIANTS.find((r) => r.id === 'bone-through-ledge');
const stage = (width, height, scale) => {
  const { game, window } = loadMain({ width, height, look: false, expose: 'window.__in = { TUMBLE, makeRag, stepRag };',
    properties: { platforms: { value: true }, figurescale: { value: scale }, fightercount: { value: 2 } } });
  return { game, ...window.__in };
};
// What the soak says of ragdoll r over secs seconds of steps on the floor at depth z
function hung({ game, stepRag }, r, z, secs) {
  const f = { id: 1, rag: r }, out = [];
  for (let i = 0; i < secs * 60; i++) {
    stepRag(r, game.groundY(z)); stepRag(r, game.groundY(z));
    out.push(...RULE.check({ fighters: [f], game }));
  }
  return out;
}

// The body of soak seed 104 as it was knocked out, at step 4906: each point's place and its move
// in the last ragdoll step. With the places cut to 2 decimals it falls another way, clear of the ledge
const SEED_104 = {
  hip: [28.159863, 101.66786, 0, -0.2],
  sh: [42.677134, 70.922961, 0, -0.333333],
  head: [48.227856, 59.167558, 0, -0.333333],
  eB: [32.175776, 84.291635, 0, -0.3],
  hB: [36.614612, 100.701898, 0, -0.3],
  eF: [57.271832, 62.205461, 0, -0.3],
  hF: [56.64998, 45.216838, 0, -0.3],
  kB: [43.901479, 117.036709, 0, -0.116667],
  fB: [29.969094, 134.062826, 0, -0.066667],
  kF: [50.102213, 103.25948, 0, -0.116667],
  fF: [61.886347, 121.837268, 0, -0.066667],
};

test('the body of soak seed 104 does not stay astride the ledge end with a leg through it (#802)', () => {
  const s = stage(720, 1280, 200), q = s.game.platforms[0];
  Object.assign(q, { x0: 15.19, x1: 48.6, y: 110 });
  const r = s.makeRag(Object.fromEntries(Object.entries(SEED_104).map(([k, [x, y]]) => [k, { x, y }])), 0, 0);
  for (const [k, [x, y, dx, dy]] of Object.entries(SEED_104)) Object.assign(r.pts[k], { px: x - dx, py: y - dy });
  assert.deepEqual(hung(s, r, 6.45, 5), []);
});

for (const [w, h, scale] of [[1280, 720, 100], [720, 1280, 100], [720, 1280, 200]]) {
  test(`a body knocked out round a ledge end keeps no bone through the ledge, ${w}x${h} at ${scale}% (#802)`, () => {
    const s = stage(w, h, scale), { game } = s, rnd = lcg(77), r = (a, b) => a + rnd() * (b - a);
    const f = game.fighters[0], q = game.platforms[0], bad = [];
    for (let n = 0; n < 120; n++) {
      const z = r(0, 50);
      f.rag = f.move = f.th = null;
      Object.assign(f, { x: q.x1 + r(-45, 45), z, alt: r(2, 110), vx: 0, va: 0, facing: rnd() < 0.5 ? -1 : 1 });
      f.setState('launched'); f.rot = r(-3.1, 3.1); Object.assign(f.pose, s.TUMBLE); f.W = f.joints();
      // The speeds of the fight's knockouts: up and away, or driven down
      const down = rnd() < 0.2;
      f.ko((rnd() < 0.5 ? -1 : 1) * r(450, 800), down ? 370 : r(-722, -410));
      for (const what of hung(s, f.rag, z, 5)) bad.push(n + ': ' + what);
    }
    assert.deepEqual(bad, []);
  });
}

test('the soak reports a still body with a bone through a ledge that reads fast, and not one draped over its end (#802)', () => {
  const { game, makeRag } = stage(1280, 720, 100), q = game.platforms[0];
  // Lying on the top with one leg down through it at x from the ledge's right end, never stepped
  const says = (x, steps) => {
    const at = { hip: [x, -1.5], sh: [x - 34, -1.5], head: [x - 47, -8], eB: [x - 17, -1.5], hB: [x, -1.5], eF: [x - 17, -1.5], hF: [x, -1.5],
      kB: [x, 20], fB: [x, 42], kF: [x - 22, -1.5], fF: [x - 44, -1.5] };
    const r = makeRag(Object.fromEntries(Object.entries(at).map(([k, [dx, y]]) => [k, { x: q.x1 + dx, y: q.y + y }])), 0, 0);
    r.v = 900;
    let n = 0;
    for (let i = 0; i < steps; i++) n += RULE.check({ fighters: [{ id: 1, rag: r }], game }).length;
    return n;
  };
  assert.equal(says(-30, 60), 1);
  assert.equal(says(-30, 30), 0, 'only passing through');
  assert.equal(says(-2, 60), 0, 'draped over the end');
});
