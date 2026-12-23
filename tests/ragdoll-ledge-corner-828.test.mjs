// Runs the modules in a sandbox and checks that a knocked-out body with most of it under a ledge's
// top does not come to rest with a point on that top (issue #828): a hip caught on the ledge's very
// corner, with its thigh bones closer to the end than the 3 ragFree() looked for, held the body up
// with its knees under the ledge until the next round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const stage = (width, height, scale) => {
  const { game, window } = loadMain({ width, height, look: false, expose: 'window.__in = { TUMBLE, makeRag, stepRag };',
    properties: { platforms: { value: true }, figurescale: { value: scale }, fightercount: { value: 2 } } });
  return { game, ...window.__in };
};
const line = (q, k) => q.y - (k === 'head' ? 8 : 1.5);
// The points of ragdoll r on the top of ledge q, and how many are under it
const on = (r, q) => Object.entries(r.pts).filter(([k, o]) => o.x > q.x0 && o.x < q.x1 && Math.abs(o.y - line(q, k)) <= 1).map(([k]) => k);
const under = (r, q) => Object.values(r.pts).filter((o) => o.y > q.y).length;
// Ragdoll r after secs seconds of steps on the floor at depth z
function settle({ game, stepRag }, r, z, secs) {
  for (let i = 0; i < secs * 120; i++) stepRag(r, game.groundY(z));
}

// The body of the soak's fight (8 fighters at 200%, seed 2) as it was knocked out, at step 1943:
// each point's place and its move in the last ragdoll step
const SEED_2 = {
  hip: [183.08985, 100.514402, -1.792249, -2.563034],
  sh: [184.65443, 66.460971, -3.236656, -2.541702],
  head: [186.190967, 53.616821, -3.392546, -2.696347],
  eB: [174.140675, 79.841963, -3.829394, -3.030738],
  hB: [164.482063, 65.85228, -2.805356, -3.796163],
  eF: [190.759949, 82.326263, -2.400523, -2.835298],
  hF: [176.049739, 90.847397, -3.050267, -3.869441],
  kB: [191.987825, 120.605618, -1.237076, -2.855836],
  fB: [203.494247, 139.356678, -1.799154, -2.499105],
  kF: [173.361313, 120.294332, -0.04285, -1.680106],
  fF: [168.974257, 141.85248, -0.021837, -1.675819],
};

for (const side of ['left', 'right']) {
  test('#828: the body of soak seed 2 does not stay with its hip on the corner of the ' + side + ' ledge', () => {
    const s = stage(1280, 720, 200), W = s.game.worldW, q = s.game.platforms[side === 'left' ? 0 : 1];
    const X = (x) => (side === 'left' ? x : W - x), D = side === 'left' ? 1 : -1;
    const r = s.makeRag(Object.fromEntries(Object.entries(SEED_2).map(([k, [x, y]]) => [k, { x: X(x), y }])), 0, 0);
    for (const [k, [x, y, dx, dy]] of Object.entries(SEED_2)) Object.assign(r.pts[k], { px: X(x) - D * dx, py: y - dy });
    settle(s, r, 5.757827, 3);
    assert.ok(under(r, q) > 5, 'the body never fell beside the ledge');
    assert.deepEqual(on(r, q), []);
  });
}

for (const [w, h] of [[1280, 720], [720, 1280]]) {
  test('#828: no body knocked out round a low ledge\'s ends comes to rest propped on it, ' + w + 'x' + h + ' at 200%', () => {
    const s = stage(w, h, 200), { game } = s, rnd = lcg(77), r = (a, b) => a + rnd() * (b - a);
    const f = game.fighters[0], q = game.platforms[0], bad = [];
    for (let n = 0; n < 60; n++) {
      const z = r(0, 50);
      f.rag = f.move = f.th = null;
      Object.assign(f, { x: (n % 2 ? q.x0 : q.x1) + r(-45, 45), z, alt: r(2, 110), vx: 0, va: 0, facing: rnd() < 0.5 ? -1 : 1 });
      f.setState('launched'); f.rot = r(-3.1, 3.1); Object.assign(f.pose, s.TUMBLE); f.W = f.joints();
      f.ko((rnd() < 0.5 ? -1 : 1) * r(0, 600), r(-600, -40));
      settle(s, f.rag, z, 5);
      for (const p of game.platforms) if (under(f.rag, p) > 5 && on(f.rag, p).length) bad.push(n + ': ' + on(f.rag, p));
    }
    assert.deepEqual(bad, []);
  });
}

test('#828: a body lying mostly on a ledge with its legs over the end stays there', () => {
  const s = stage(1280, 720, 100), { game } = s;
  for (const [q, end, d] of [[game.platforms[0], 'x1', 1], [game.platforms[0], 'x0', -1]]) {
    // From the end inward: the body on its back, its knees past the end and its feet hanging
    const at = { hip: [-20, -1.5], sh: [-54, -1.5], head: [-67, -8], eB: [-37, -1.5], hB: [-20, -1.5], eF: [-71, -1.5], hF: [-88, -1.5],
      kB: [2, -1.5], fB: [2, 20.5], kF: [2, -1.5], fF: [2, 20.5] };
    const r = s.makeRag(Object.fromEntries(Object.entries(at).map(([k, [x, y]]) => [k, { x: q[end] + d * x, y: q.y + y }])), 0, 0);
    settle(s, r, 20, 5);
    assert.ok(on(r, q).length >= 6, end + ': only ' + on(r, q) + ' still on the ledge');
    assert.equal(r.free ?? null, null);
  }
});
