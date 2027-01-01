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

// The body of the soak's "8f ledges items all 100% landscape normal teams4 steady signature", seed 3, at
// step 4494, as it was knocked out: it rises through the ledge over it, hangs there by its arms, and is let
// go, its back hand the last over the top
const SEED_3 = {
  hip: [262.994096, 323.702612, -1.5, -1.25],
  sh: [264.694491, 289.745159, -2.5, -2.083333],
  head: [265.344643, 276.761426, -2.5, -2.083333],
  eB: [280.536622, 295.911754, -2.25, -1.875],
  hB: [271.536962, 281.489336, -2.25, -1.875],
  eF: [281.651695, 290.950664, -2.25, -1.875],
  hF: [271.256716, 277.499106, -2.25, -1.875],
  kB: [254.836009, 344.134098, -0.875, -0.729167],
  fB: [242.415305, 362.29246, -0.5, -0.416667],
  kF: [270.53566, 344.36961, -0.875, -0.729167],
  fF: [271.630577, 366.342347, -0.5, -0.416667],
};

test('a body let go by a ledge does not land on it by the hand that leaves its top last (#1141)', () => {
  const s = stage(1280, 720, 100);
  const r = s.makeRag(Object.fromEntries(Object.entries(SEED_3).map(([k, [x, y]]) => [k, { x, y }])), 0, 0);
  for (const [k, [x, y, dx, dy]] of Object.entries(SEED_3)) Object.assign(r.pts[k], { px: x - dx, py: y - dy });
  assert.deepEqual(hung(s, r, 26.742347, 3), []);
});

test('a ledge keeps letting a body go while a hand crosses its top, down or up (#1141)', () => {
  const s = stage(1280, 720, 100), q = s.game.platforms[0], x = (q.x0 + q.x1) / 2;
  // Hanging by one arm, its hand at y from the top and moving dy a step; free after a step of it
  const freed = (y, dy) => {
    const at = { hip: [0, 64], sh: [0, 30], head: [0, 43], eB: [0, 13], hB: [0, y], eF: [0, 47], hF: [0, 64], kB: [0, 86], fB: [0, 108], kF: [0, 86], fF: [0, 108] };
    const r = s.makeRag(Object.fromEntries(Object.entries(at).map(([k, [dx, h]]) => [k, { x: x + dx, y: q.y + h }])), 0, 0);
    r.pts.hB.py -= dy;
    r.free = q;
    s.stepRag(r, q.y + 300);
    return r;
  };
  const down = freed(-0.5, 3);
  assert.equal(down.free, q, 'its hand crosses the top on its way down');
  assert.ok(down.pts.hB.y > q.y - 1, 'its hand landed on the top');
  assert.equal(freed(0.5, -3).free, q, 'its hand comes up over the top');
  assert.equal(freed(3, 3).free, null, 'all of it is under the top');
});

test('a ledge that is gone, or that the whole body is over, lets a body go no longer (#1141)', () => {
  const s = stage(1280, 720, 100), q = s.game.platforms[0];
  // A body upright in the middle of the ledge, its hip at y from the top, let go by ledge free, after a step
  const after = (y, free) => {
    const at = { hip: 0, sh: -34, head: -47, eB: -17, hB: 0, eF: -17, hF: 0, kB: 22, fB: 44, kF: 22, fF: 44 };
    const r = s.makeRag(Object.fromEntries(Object.entries(at).map(([k, h]) => [k, { x: (q.x0 + q.x1) / 2, y: q.y + y + h }])), 0, 0);
    r.free = free;
    s.stepRag(r, q.y + 300);
    return r.free;
  };
  assert.equal(after(0, q), q, 'half of it is over the top');
  assert.equal(after(0, { ...q }), null, 'the ledges were laid out anew');
  assert.equal(after(-60, q), null, 'all of it is over the top');
});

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
