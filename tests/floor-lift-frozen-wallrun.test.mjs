// Runs main.js in a sandbox and checks two states the floor lift of #496 missed (issue #534):
// an ice shard that freezes a tumbling fighter does not make the body jump or leave it sunk
// into the floor while frozen, and a wall runner's feet stay above the floor as the climb
// starts. Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const DT = 1 / 120;
const SINK = 2;
const JUMP = 5;

// How far the lowest joint of the game joints and of the drawn joints is below f's floor line,
// the head by its radius
function sunk(game, f) {
  const fy = game.groundY(f.z) - f.surfaceAlt();
  let worst = -Infinity, at = '';
  for (const J of [f.joints(), f.viewJoints()]) {
    for (const k in J) {
      const d = J[k].y - (fy - (k === 'head' ? game.L.head : 1.5));
      if (d > worst) { worst = d; at = k; }
    }
  }
  return { worst, at };
}

function load(random) {
  const { game } = loadMain({ random });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 430, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); b.W = b.joints();
  return { game, a, b };
}

for (const turn of [0.83, 1.5, 2.0, 3.0]) {
  test(`#534: freezing a fighter tumbled ${turn} rad neither jumps nor sinks into the floor`, () => {
    const { game, a, b } = load(0.5);
    b.launch(150, 500);
    for (let i = 0; i < 240 && b.state === 'launched' && Math.abs(b.rot) < turn; i++) { b.update(DT); b.W = b.joints(); }
    assert.equal(b.state, 'launched');
    assert.ok(Math.abs(b.rot) >= turn, 'spun only to ' + b.rot.toFixed(2));
    const before = b.joints();
    b.takeHit({ facing: 1, owner: a }, game.MOVE_BY.ice, 'body', b.bodyPoint(), { freeze: 2.5 });
    assert.equal(b.state, 'frozen');
    const now = b.joints();
    for (const k in before) {
      const d = Math.hypot(now[k].x - before[k].x, now[k].y - before[k].y);
      assert.ok(d <= JUMP, `${k} jumped ${d.toFixed(1)} as the ice formed`);
    }
    for (let i = 0; i < 400 && b.state === 'frozen'; i++) {
      const { worst, at } = sunk(game, b);
      assert.ok(worst <= SINK, `frozen step ${i}: ${at} ${worst.toFixed(1)} below the floor`);
      b.update(DT); b.W = b.joints();
    }
  });
}

test('#534: a fighter frozen standing is still drawn standing on its feet', () => {
  const { game, a, b } = load(0.5);
  const before = b.joints();
  b.takeHit({ facing: 1, owner: a }, game.MOVE_BY.ice, 'body', b.bodyPoint(), { freeze: 2.5 });
  assert.equal(b.state, 'frozen');
  const now = b.joints();
  for (const k of ['fF', 'fB']) assert.ok(Math.abs(now[k].y - before[k].y) < 0.5, k + ' moved');
});

for (const seed of [1, 2, 3, 4, 5, 6]) {
  for (const x of [60, 1280 / (720 / 540) - 60]) {
    test(`#534: a wall runner from x ${x.toFixed(0)} keeps its feet above the floor in the climb (seed ${seed})`, () => {
      const { game } = loadMain({ random: mulberry32(seed) });
      const [a, e] = game.fighters;
      Object.assign(a, { x, z: 40, alt: 0, facing: x < 400 ? -1 : 1, cool: 99 });
      Object.assign(e, { x: 1280 / (720 / 540) / 2, z: 40, alt: 0, facing: -1, cool: 99 });
      a.target = e; e.target = a;
      for (const f of game.fighters) f.W = f.joints();
      a.startMove(game.MOVE_BY.wallrun);
      let climbed = 0;
      for (let i = 0; i < 600 && a.move && a.move.id === 'wallrun' && a.md.ph !== 'leap'; i++) {
        e.cool = 99;
        game.update(DT);
        if (a.md && a.md.ph === 'climb') {
          climbed++;
          const { worst, at } = sunk(game, a);
          assert.ok(worst <= SINK, `climb step ${climbed}: ${at} ${worst.toFixed(1)} below the floor at alt ${a.alt.toFixed(1)}`);
        }
      }
      assert.ok(climbed > 0, 'the climb never began');
    });
  }
}
