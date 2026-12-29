// Runs the modules in a sandbox and checks the soak's lying-turn rule against a body that lands on a
// ledge partway through turning round (issue #1081). Such a body is drawn edge on for a step: its head
// is 7 or so from its hip on the screen, not 47, so the 5 it moves round the hip as the turn goes on
// swing the line between the two by 41 degrees. The rule took that angle for a turn done in one step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { INVARIANTS, DT, matrix, soak, describe } from './soak.mjs';

const RULE = INVARIANTS.find((r) => r.id === 'lying-turn');
const line = (J) => ({ x: J.head.x - J.hip.x, y: J.head.y - J.hip.y });
const degrees = (a, b) => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)) * 180 / Math.PI;

// A fighter over the middle ledge, up above its top and leaning by lean, thrown down at it, turning at
// spin, as it is made to face the other way. Returns what the rule says of its landing, the most its
// hip-to-head line turned in a step of it, and the farthest its head moved round its hip in one
function land(up, lean, spin) {
  const { game } = loadMain({ random: 0.5, properties: { platforms: { value: true } } });
  game.update(DT);
  const [f, e] = game.fighters, p = game.platforms[2], z = 50, floor = game.groundY(z);
  Object.assign(e, { x: 100, z: 0, hp: 1000, cool: 99, retarget: 99, target: f });
  Object.assign(f, { x: (p.x0 + p.x1) / 2, z, alt: floor - p.y + up, facing: 1, state: 'air', cool: 99, retarget: 99, target: e, hp: 1000, vx: 0, va: 0, ease: null, drawn: null, face: null });
  f.pose.t = lean;
  f.retake();
  f.facing = -1;
  f.launch(0, -300, true);
  f.rotV = spin;
  const out = { says: [], turn: 0, head: 0, landed: false };
  for (let i = 0; i < 30; i++) {
    const was = { state: f.state, st: f.st, J: structuredClone(f.W) };
    game.update(DT);
    if (f.state !== 'down') continue;
    out.landed = true;
    out.says.push(...RULE.check({ prev: new Map([[f, was]]), fighters: [f], still: false, displaced: new Map() }));
    const a = line(was.J), b = line(f.W);
    out.turn = Math.max(out.turn, degrees(a, b));
    out.head = Math.max(out.head, Math.hypot(b.x - a.x, b.y - a.y));
  }
  return out;
}

test('a body that lands on a ledge edge on, turning round, is not said to turn in one step (#1081)', () => {
  let edgeOn = 0;
  for (const [lean, spin] of [[1.2, 11], [1.4, 7], [-1.6, -7], [-1.4, -11]]) for (let up = 1; up <= 45; up += 3) {
    const r = land(up, lean, spin), at = 'from ' + up + ' up, leaning ' + lean;
    assert.ok(r.landed, at + ' it never landed');
    assert.deepEqual(r.says, [], at);
    if (r.turn > 40 && r.head < 6) edgeOn++;   // A step the angle of the line says is a jump, and the head does not
  }
  assert.ok(edgeOn > 0, 'no body landed edge on');
});

test('the soak case that found it turns no lying body (#1081)', () => {
  const c = matrix().find((m) => m.name === '8f ledges items all 150% landscape normal ffa steady moving');
  assert.deepEqual(soak(c, { seed: 6, seconds: 81 }).map((f) => describe(c, 6, f)), []);
});
