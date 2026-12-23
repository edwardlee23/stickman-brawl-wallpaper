// Runs the modules in a sandbox and checks that the leap of a wall run turns once at most: it
// steered by its kicking foot and faced the way it flew, so in a steep dive at a target near the
// wall each turn put the foot on the target's other side, the next step steered back, and the body
// was mirrored on nearly every step (issue #816). Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// A wall run from 150 off the wall on side at a target held far from that wall, or, once the leap has
// begun, at to(a) from it. Returns the turns in the leap, the way it faced at the end (1 away from the
// wall), how far the head moved in one step past the body's speed, how far the foot was past the
// wall, and whether the target was hit
function leap(side, far, to = null, random = 0.5) {
  const { game } = loadMain({ random, look: false });
  game.update(DT);
  const [a, b] = game.fighters, W = game.worldW, at = (d) => (side < 0 ? d : W - d);
  Object.assign(a, { x: at(150), z: 50, alt: 0, facing: side, hp: 1000, target: b });
  Object.assign(b, { x: at(far), z: 50, alt: 0, facing: -side, hp: 1000, target: a });
  a.startMove(game.MOVE_BY.wallrun);
  const r = { turns: 0, faced: 0, head: 0, out: 0, hit: false, steps: 0 };
  const leaping = () => a.move && a.move.id === 'wallrun' && a.md.ph === 'leap';
  for (let i = 0; i < 400 && a.move && a.move.id === 'wallrun'; i++) {
    const was = leaping(), facing = a.facing, head = a.W.head;
    Object.assign(b, { x: at(was && to ? to(side < 0 ? a.x : W - a.x) : far), cool: 99, retarget: 99 });
    Object.assign(a, { cool: 99, retarget: 99 });
    game.update(DT);
    if (!was || !leaping()) continue;
    r.steps++;
    if (a.facing !== facing) r.turns++;
    r.faced = -side * a.facing;
    r.head = Math.max(r.head, Math.hypot(a.W.head.x - head.x, a.W.head.y - head.y) - Math.hypot(a.vx, a.va) * DT);
    r.out = Math.max(r.out, -a.W.fF.x, a.W.fF.x - W);
  }
  assert.ok(r.steps > 0, 'the leap never began');
  r.hit = b.hp < 1000;
  return r;
}

for (const side of [-1, 1]) {
  const name = side < 0 ? 'left' : 'right';
  test('#816: a leap off the ' + name + ' wall turns once at most, and hits, with its target near the wall or far', () => {
    for (const random of [0.1, 0.5, 0.9]) for (const far of [40, 60, 80, 100, 150, 200, 250, 300]) {
      const r = leap(side, far, null, random), tag = 'target ' + far + ' from the wall, random ' + random;
      assert.ok(r.turns <= 1, tag + ': ' + r.turns + ' turns in ' + r.steps + ' steps');
      assert.ok(r.hit, tag + ': missed');
      // The turn is eased: made at once, it moved the head by 68
      assert.ok(r.head <= 22, tag + ': the head moved ' + r.head.toFixed(1) + ' past its speed in one step');
      assert.ok(r.out <= 0.01, tag + ': the foot was ' + r.out.toFixed(1) + ' past the wall');
      // Kicked from past it, facing the wall, only when it is too near for the leg to fit between
      if (far <= 40) assert.equal(r.faced, -1, tag + ': kicked away from the wall');
      if (far >= 100) assert.equal(r.turns, 0, tag + ': turned back');
    }
  });
  test('#816: a leap off the ' + name + ' wall that its target slips under turns back once, and stays so', () => {
    // Behind the body, then ahead of it again
    let n = 0;
    const r = leap(side, 400, (x) => (n++ < 12 ? x - 60 : x + 200));
    assert.equal(r.turns, 1);
    assert.equal(r.faced, -1, 'it does not face the wall');
  });
}
