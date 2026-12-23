// Runs the modules in a sandbox and checks that a turn off a wall that a throw, a launch or a hit
// interrupts goes on from where the body was drawn: the turn kept the hip's distance from the joints
// it had before, which put a thrown body past the side wall (found by the nightly soak, #803)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// What cuts the turn short, as the fight does it
const CUTS = {
  thrown: (game, a, b) => { b.move = game.MOVES.find((m) => m.grab === 'over'); b.applyGrab(a); },
  launched: (game, a) => a.launch(0, 300),
  struck: (game, a, b) => a.takeHit(b, game.MOVES.find((m) => m.id === 'jab'), 'body', { ...a.W.hip }, { hold: true }),
};

// A wall run at the side wall, stopped n steps into its turn into phase ph
function runner(size, side, ph, n) {
  const { game, window } = loadMain({ random: 0.5 });
  window.wallpaperPropertyListener.applyUserProperties({ figurescale: { value: size } });
  game.update(DT);
  const [a, b] = game.fighters, W = game.worldW, at = (d) => (side < 0 ? d : W - d);
  Object.assign(a, { x: at(150), z: 50, alt: 0, facing: side, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: at(400), z: 50, alt: 0, facing: -side, hp: 1000, cool: 99, retarget: 99, target: a });
  a.startMove(game.SUPER.find((m) => m.id === 'wallrun'));
  for (let i = 0; i < 400 && !(a.md && a.md.ph === ph && a.turn); i++) { b.cool = 99; game.update(DT); }
  for (let i = 0; i < n; i++) game.update(DT);
  assert.ok(a.turn, 'no turn into the ' + ph + ' after ' + n + ' steps');
  return { game, a, b, W };
}
const each = (fn) => {
  for (const size of [100, 200]) for (const side of [-1, 1]) for (const ph of ['climb', 'leap']) for (const n of [0, 1, 2, 3]) {
    fn(runner(size, side, ph, n), size + '%, side ' + side + ', ' + ph + ' + ' + n + ' steps');
  }
};

for (const how of Object.keys(CUTS)) {
  test('#813: a wall runner ' + how + ' in the middle of a turn goes on from where it was drawn, inside the wall', () => {
    each(({ game, a, b, W }, tag) => {
      CUTS[how](game, a, b);
      assert.notEqual(a.state, 'attack', tag + ': the turn was not cut short');
      for (let i = 0; i < 8; i++) {
        const p = a.W, h = a.th && { x: a.th.hx, y: a.th.hy };
        b.cool = 99;
        game.update(DT);
        const q = a.W.hip, out = Math.max(-q.x, q.x - W);
        assert.ok(out <= 0.01, tag + ': the hip was ' + out.toFixed(1) + ' past the wall');
        // What carries the hip: the throw's path, or the body's own speed
        const by = h ? Math.hypot(a.th.hx - h.x, a.th.hy - h.y) : Math.hypot(a.vx, a.va) * DT;
        const hip = Math.hypot(q.x - p.hip.x, q.y - p.hip.y) - by;
        assert.ok(hip <= 12, tag + ': the hip moved ' + hip.toFixed(1) + ' past its speed in step ' + i);
        // The body turns about it: a quarter of a turn over 0.08 s on top of a tumble's own turning
        // swings the head by up to 27, and at once by 46
        const head = Math.hypot(a.W.head.x - p.head.x - q.x + p.hip.x, a.W.head.y - p.head.y - q.y + p.hip.y);
        assert.ok(head <= 30, tag + ': the head swung ' + head.toFixed(1) + ' about the hip in step ' + i);
      }
      assert.equal(a.turn, null, tag + ': the turn never ended');
    });
  });
}

test('#813: a wall runner whose substitution takes a hit in the middle of a turn stands at once where it appears', () => {
  each(({ game, a, b }, tag) => {
    a.substitute(b);
    for (let i = 0; i < 2; i++) {
      const J = a.joints();
      for (const k of ['hip', 'head']) assert.ok(Math.hypot(a.W[k].x - J[k].x, a.W[k].y - J[k].y) < 0.01, tag + ': the ' + k + ' is drawn ' + Math.hypot(a.W[k].x - J[k].x, a.W[k].y - J[k].y).toFixed(1) + ' off');
      game.update(DT);
    }
  });
});

test('#813: a tumbling body that a wall stops before its turn is through is drawn inside the wall', () => {
  for (const side of [-1, 1]) {
    const { game, a, W } = runner(200, side, 'climb', 0);
    a.launch(0, 300);
    game.update(DT);
    // Lying in the air with its head away from the wall, its hip 1 from it, and drawn 20 nearer
    Object.assign(a.turn, { off: { x: side * 20, y: 0 }, angle: 0, fac: a.facing });
    Object.assign(a, { x: side < 0 ? 1 : W - 1, vx: 0, rot: -side * a.facing * Math.PI / 2, rotV: 0 });
    a.headInWalls = () => {};
    game.update(DT);
    assert.ok(a.turn, 'the turn was over');
    assert.ok(a.W.hip.x >= 0 && a.W.hip.x <= W, 'the hip was drawn at ' + a.W.hip.x.toFixed(1) + ' of ' + W);
  }
});
