// Pre-existing breaks the soak test met once the Sumo style (#622) shifted the fight's random
// sequence, each fixed with the Sumo pull request and pinned here:
// - a ragdoll that rose up through a ledge and came to rest on it with its shoulder held just over
//   the top, between a lying head and hip, left the arm hanging from that shoulder through the top
// - a plain hit on a fighter splatted against a wall stood it on its feet in one frame, which
//   jumped when it hit the wall tumbling in the same step
// - a hit on a fighter in a low pose (a dive's landing) stood it up into the flinch in one frame,
//   its hip coming up 20 or more
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

test('a ragdoll resting on a ledge with its shoulder just over the top folds its hanging arm up onto it', () => {
  const { game, window } = loadMain({ look: false, properties: { platforms: { value: true } },
    expose: 'window.__in = { makeRag, stepRag };' });
  const { makeRag, stepRag } = window.__in;
  const q = game.platforms.find(p => p.x0 > 300 && p.x1 < 700);
  assert.ok(q, 'no middle ledge');
  // A body as the soak found it, 75 s into its fight: head and hip lying on the top, the shoulder
  // 2 over it, the front arm hanging 13 and 29 below it
  const at = { hip: [95, -1.6], sh: [129, -3.6], head: [141, -7.6], eB: [112, -1.6], hB: [129, -1.6], eF: [133, 12.4],
    hF: [139, 28.4], kB: [117, -1.6], fB: [139, -1.6], kF: [73, -1.6], fF: [51, -1.6] };
  const J = Object.fromEntries(Object.entries(at).map(([k, [x, y]]) => [k, { x: q.x0 + x, y: q.y + y }]));
  const r = makeRag(J, 0, 0);
  for (let i = 0; i < 360; i++) stepRag(r, game.groundY(60));
  for (const [k, o] of Object.entries(r.pts)) {
    const d = o.y + (k === 'head' ? 8 : 0) - q.y;
    assert.ok(o.x <= q.x0 || o.x >= q.x1 || d <= 8, k + ' hangs ' + d.toFixed(1) + ' below the top');
  }
});

function pair(random) {
  const { game } = loadMain({ look: false, random });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 60, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); b.W = b.joints();
  return { game, a, b };
}
const worst = (J0, J1) => Math.max(...Object.keys(J0).map(k => Math.hypot(J1[k].x - J0[k].x, J1[k].y - J0[k].y)));

test('a plain hit that does not launch a fighter splatted against a wall on the floor leaves it pinned there', () => {
  // Math.random at 0.5: the knockdown roll of a jab does not launch
  const { game, a, b } = pair(0.5);
  b.x = 30;
  b.launch(-900, 0, true);
  for (let i = 0; i < 60 && b.state !== 'splat'; i++) { b.update(1 / 120); b.W = b.joints(); }
  assert.equal(b.state, 'splat', 'never splatted');
  b.alt = 0; b.W = b.joints();
  const J0 = b.joints(), hp = b.hp;
  b.takeHit(a, game.MOVES.find(m => m.id === 'jab'), 'body', b.bodyPoint());
  assert.ok(b.hp < hp, 'the hit did not land');
  assert.equal(b.state, 'splat');
  assert.ok(worst(J0, b.joints()) < 5, 'a joint moved ' + worst(J0, b.joints()).toFixed(1));
});

test("a hit on a fighter in a dive's landing pose rises into the flinch over a few frames", () => {
  const { game, a, b } = pair(0.5);
  const DIVE = { t: -0.35, lF: Math.PI / 2 - 0.3 + 0.15, kF: 0, lB: -0.4, kB: -1.6, aF: -0.5, eF: 0.5, aB: -0.9, eB: 0.5 };
  b.x = 300; Object.assign(b.pose, DIVE); b.ease = b.drawn = null; b.retake();
  const hip0 = b.W.hip.y;
  b.takeHit(a, game.MOVES.find(m => m.id === 'jab'), 'body', b.bodyPoint(), { hold: true });
  assert.equal(b.state, 'hit');
  b.update(1 / 60); b.retake();
  const rise = hip0 - b.W.hip.y;
  assert.ok(rise < 8, 'the hip came up ' + rise.toFixed(1) + ' in one frame');
  for (let i = 0; i < 10; i++) b.update(1 / 60);
  b.retake();
  assert.ok(hip0 - b.W.hip.y > 15, 'the body never rose into the flinch');
});
