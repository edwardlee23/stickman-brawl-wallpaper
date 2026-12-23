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

// ---- Turns that start from how the body was drawn (issues #848, #849, #850) ----
// Loads a fight with a and b standing apart, their drawn bodies on, and press(x, y), a click there
function stand(o = {}) {
  const on = {};
  const { game } = loadMain({ random: 0.5, window: { addEventListener(t, f) { (on[t] ??= []).push(f); } }, properties: { clickblast: { value: true } }, ...o });
  game.update(1 / 60);
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { z: 50, alt: 0, va: 0, vx: 0, vz: 0, hp: 1000 });
  a.target = b; b.target = a;
  const step = () => { for (const f of [a, b]) Object.assign(f, { cool: 99, retarget: 99 }); game.update(1 / 60); };
  const press = (x, y) => { for (const f of on.pointerdown) f({ clientX: x * 720 / 540, clientY: y * 720 / 540, button: 0, timeStamp: 0 }); };
  return { game, a, b, step, press };
}
const copy = (J) => Object.fromEntries(Object.entries(J).map(([k, p]) => [k, { x: p.x, y: p.y }]));
// The farthest a joint moved from P to Q past what the speed v carries it, and the turn of the torso in degrees
const moved = (P, Q, v = 0) => Math.max(...Object.keys(P).map(k => Math.hypot(P[k].x - Q[k].x, P[k].y - Q[k].y))) - v;
const tilt = (J) => Math.atan2(J.sh.y - J.hip.y, J.sh.x - J.hip.x) * 180 / Math.PI;
const swing = (P, Q) => Math.abs(((tilt(Q) - tilt(P)) % 360 + 540) % 360 - 180);
const speed = (f) => Math.hypot(f.vx, f.va) / 60;

test('#848: a wall run begun at the wall, by a fighter facing away from it, does not mirror it in one step', () => {
  for (const side of [-1, 1]) for (const from of [14, 16]) {
    const { game, a, b, step } = stand(), at = d => side < 0 ? d : game.worldW - d;
    b.x = at(400);
    for (let i = 0; i < 20; i++) { a.x = at(from); step(); }
    assert.equal(a.viewFacing(), -side);
    a.startMove(game.MOVE_BY.wallrun);
    for (let i = 0; i < 3 && a.md.ph === 'run'; i++) {
      const P = copy(a.V);
      step();
      const d = moved(P, a.V, speed(a));
      assert.ok(d < 10, 'side ' + side + ', ' + from + ' from the wall, step ' + i + ': moved ' + d.toFixed(1));
    }
    assert.equal(a.md.ph, 'climb');
  }
});

test('#848: a climb that ends within its own turn leaps from how far it had turned', () => {
  for (const steps of [1, 2, 3, 4, 20]) {
    const { game, a, b, step } = stand();
    Object.assign(a, { x: 150, facing: -1 }); b.x = 400;
    a.startMove(game.MOVE_BY.wallrun);
    for (let i = 0; i < 200 && a.md.ph !== 'climb'; i++) step();
    for (let i = 1; i < steps; i++) step();
    a.md.dur = 0;
    const P = copy(a.W);
    step();
    assert.equal(a.md.ph, 'leap');
    assert.ok(swing(P, a.W) < 5 && moved(P, a.W, speed(a)) < 10, 'after ' + steps + ' steps: turned ' + swing(P, a.W).toFixed(0) + ', moved ' + moved(P, a.W, speed(a)).toFixed(0));
  }
});

test('#848: a tumble past a whole turn, interrupted in an eased turn, goes the short way round', () => {
  for (const rot of [1, 7, 13, -8]) {
    const { game, a, b, step } = stand();
    b.x = 700;
    a.launch(1, 0, true);
    Object.assign(a, { x: 400, alt: 200, rot, rotV: 0 });
    a.turn = { t: 0, x: a.x, y: game.groundY(50) - 214, off: null, angle: 1, fac: a.facing, pose: { ...a.pose }, time: a.time, last: null };
    step();
    // Held upright by the state it goes to, as a splat or a thaw does
    a.setState('air'); a.rot = 0;
    for (let i = 0; i < 6; i++) {
      const P = copy(a.W);
      step();
      assert.ok(swing(P, a.W) < 40, 'turned by ' + rot + ', step ' + i + ': ' + swing(P, a.W).toFixed(0) + ' degrees');
    }
  }
});

test('#848: a click on a body that has just landed moves its limbs on from the pose it is drawn in', () => {
  for (const after of [0, 1, 2, 4, 6, 8]) {
    const { a, b, step, press } = stand();
    b.x = 900; a.x = 500;
    a.launch(-200, 200);
    for (let i = 0; i < 200 && a.state !== 'down'; i++) step();
    for (let i = 0; i < after; i++) step();
    const P = copy(a.W), c = a.bodyPoint();
    press(c.x + 20, c.y + 10);
    assert.equal(a.state, 'launched', 'the click missed');
    assert.ok(moved(P, a.W) < 10, after + ' steps after landing: moved ' + moved(P, a.W).toFixed(0));
  }
});

test('#849: a fighter frozen as it tumbled breaks out upright over a few steps', () => {
  for (const rot of [1, 2, 3, 5]) {
    const { game, a, b, step } = stand();
    b.x = 700;
    a.launch(1, 300, true);
    Object.assign(a, { x: 400, alt: 60, rot, rotV: 0, vx: 0 });
    step();
    a.takeHit(b, game.MOVE_BY.ice, 'body', a.bodyPoint(), { freeze: 1.2 });
    assert.equal(a.state, 'frozen');
    let thawed = 0;
    for (let i = 0; i < 300 && thawed < 8; i++) {
      const P = copy(a.W);
      step();
      if (a.state === 'frozen') continue;
      thawed++;
      assert.ok(swing(P, a.W) < 45, 'turned by ' + rot + ', step ' + thawed + ': ' + swing(P, a.W).toFixed(0) + ' degrees');
    }
    assert.equal(thawed, 8);
    assert.ok(Math.abs(tilt(a.W) + 90) < 30, 'not upright: ' + tilt(a.W).toFixed(0));
  }
});

test('#850: a hit that launches a fighter in mid-air moves its hip on from where it was', () => {
  for (const state of ['air', 'hit']) for (const alt of [60, 120, 200]) {
    const { game, a, b, step } = stand();
    Object.assign(a, { x: 500, alt }); a.setState(state); a.dur = 9; Object.assign(b, { x: 530, facing: -1 });
    step();
    const y = a.W.hip.y;
    a.takeHit(b, game.MOVE_BY.jab, 'body', a.bodyPoint(), { launch: { vx: 300, va: 300 }, dmg: 4 });
    step();
    assert.equal(a.state, 'launched');
    const up = y - a.W.hip.y;
    assert.ok(Math.abs(up - a.va / 60) < 2, state + ' at ' + alt + ': hip moved up by ' + up.toFixed(1) + ', its speed by ' + (a.va / 60).toFixed(1));
  }
});
