// Runs the modules in a sandbox and checks that a fighter knocked out as it turns round, when it is
// seen partly from ahead and its joints are drawn close to one line, becomes a ragdoll with bones
// as long as the skeleton's, and that it unfolds to them without a kick (issue #829): the bones
// kept the lengths they were drawn with, and the body lay squashed until the next round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// A fighter in mid-air or on the floor, knocked out with its turn from facing 1 to -1 at t of its 0.08 s
function knockedOut(t, x, vx, vy, pose = {}) {
  const { game } = loadMain({ random: 0.5, look: false });
  game.update(DT);
  const f = game.fighters[0];
  Object.assign(f, { x, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0 });
  Object.assign(f.pose, pose);
  f.turn = null; f.W = f.joints();
  f.turn = { t, x: f.W.hip.x, y: f.W.hip.y, off: null, angle: 0, fac: 1, pose: { ...f.pose }, time: f.time, last: null };
  f.W = f.settled(f.joints());
  f.ko(vx, vy);
  return { game, f };
}
const W = loadMain({ random: 0.5, look: false }).game.worldW;
const lengths = (L) => ({ 'hip-sh': L.torso, 'sh-head': L.neck + L.head, 'sh-eB': L.uarm, 'eB-hB': L.farm, 'sh-eF': L.uarm, 'eF-hF': L.farm,
  'hip-kB': L.thigh, 'kB-fB': L.shin, 'hip-kF': L.thigh, 'kF-fF': L.shin });

for (const [name, t] of [['a quarter', 0.02], ['half way', 0.04], ['three quarters', 0.06]]) {
  test('#829: a fighter knocked out ' + name + ' through a turn unfolds to whole bones without a kick', () => {
    for (const x of [30, 400, W - 30]) for (const [vx, vy] of [[0, -40], [300, -200]]) for (const pose of [{}, { aF: Math.PI / 2, eF: 0 }]) {
      const { game, f } = knockedOut(t, x, vx, vy, pose), L = game.L, p = f.rag.pts, tag = 'x ' + x + ', speed ' + vx + ', ' + vy;
      const wide = Math.max(...Object.values(p).map((o) => o.x)) - Math.min(...Object.values(p).map((o) => o.x));
      if (t === 0.04) assert.ok(wide < 1e-6, 'the joints are not on one line');
      let fast = 0, far = 0;
      for (let i = 0; i < 20; i++) {
        const was = Object.fromEntries(Object.entries(p).map(([k, o]) => [k, { x: o.x, y: o.y }]));
        game.update(DT);
        fast = Math.max(fast, f.rag.v);
        for (const k in p) far = Math.max(far, Math.hypot(p[k].x - was[k].x, p[k].y - was[k].y));
      }
      for (const [bone, len] of Object.entries(lengths(L))) {
        const [a, b] = bone.split('-'), d = Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y);
        assert.ok(Math.abs(d - len) < 0.5, tag + ': the bone ' + bone + ' is ' + d.toFixed(1) + ' long, not ' + len);
      }
      // A knockout that turns nobody reaches about 550 and 8 here. Bones made whole in one step move a point by 19 to 43
      assert.ok(fast < 600, tag + ': a point flew at ' + fast.toFixed(0));
      assert.ok(far < 14, tag + ': a point moved ' + far.toFixed(1) + ' in one step');
    }
  });
}

test('#829: a fighter knocked out with whole joints starts from them, with nothing to unfold', () => {
  const { game } = loadMain({ random: 0.5, look: false });
  game.update(DT);
  const f = game.fighters[0], hip = { ...f.W.hip };
  f.ko(0, 0);
  assert.equal(f.rag.unfold, null);
  assert.deepEqual({ x: f.rag.pts.hip.x, y: f.rag.pts.hip.y }, hip);
});
