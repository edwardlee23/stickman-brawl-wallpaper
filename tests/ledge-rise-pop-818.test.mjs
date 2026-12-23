// Runs the modules in a sandbox and checks that a tumbling body whose surface changes under it, as it
// goes up through a ledge, is lifted onto the ledge over a few steps: every limb still below the top
// was put on it in the step the body's height passed it (issue #818)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const MAX = 12;   // The farthest the hip may move in a step past what its speed carries it

function under(ledge = 2, more = {}) {
  const { game, window } = loadMain({ look: false, random: 0.5, properties: { platforms: { value: true } }, ...more });
  game.update(DT);
  const [a, e] = game.fighters, p = game.platforms[ledge], z = 50;
  Object.assign(e, { x: 30, z: 90, alt: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 99, hp: 1000 });
  Object.assign(a, { x: (p.x0 + p.x1) / 2, z, hp: 1000, target: e, facing: 1 });
  return { game, window, a, p, top: game.groundY(z) - p.y };
}
// Steps the fight while a tumbles; returns its largest hip move past its speed, and how far a limb
// was under the ledge's top in its last steps before it landed there. The lying pose it lands in
// rests a hand 6.6 below the top, so the step it lands in counts 6 less
function fly(game, a, p, landing = true) {
  let worst = 0, crossed = false, sunk = 0, was = a.W, v = Math.hypot(a.vx, a.va), landed = false;
  for (let i = 0; i < 200 && !landed; i++) {
    game.update(DT);
    landed = a.state !== 'launched';
    if (!landed || landing) worst = Math.max(worst, Math.hypot(a.W.hip.x - was.hip.x, a.W.hip.y - was.hip.y) - Math.max(v, Math.hypot(a.vx, a.va)) * DT);
    if (a.surfaceAlt() > 0) crossed = true;
    if (landed || (crossed && a.va < -150 && a.surfaceAlt() > 0)) {
      for (const k in a.W) if (a.W[k].x > p.x0 && a.W[k].x < p.x1) sunk = Math.max(sunk, a.W[k].y + (k === 'head' ? game.L.head : 1.5) - p.y - (landed ? 6 : 0));
    }
    was = a.W; v = Math.hypot(a.vx, a.va);
  }
  assert.ok(landed, 'never landed');
  return { worst, crossed, sunk };
}

for (const rotV of [0, 8, -8]) {
  test('#818: a body launched up through a ledge with spin ' + rotV + ' does not jump onto it, and comes down with its limbs over the top', () => {
    const bad = [];
    for (let rot = 0; rot <= 6; rot += 0.5) for (const va of [440, 520, 600, 750]) {
      const { game, a, p, top } = under(), tag = 'rot ' + rot + ', va ' + va;
      a.alt = top - 60;
      a.launch(0, va, true);
      Object.assign(a, { rot, rotV });
      a.W = a.joints();
      const r = fly(game, a, p);
      assert.ok(r.crossed, tag + ': never over the ledge');
      if (r.worst > MAX) bad.push(tag + ': the hip moved ' + r.worst.toFixed(1) + ' past its speed');
      if (r.sunk > 2) bad.push(tag + ': a limb ' + r.sunk.toFixed(1) + ' under the top');
    }
    assert.deepEqual(bad.slice(0, 5), [], bad.length + ' in all');
  });
}

test('#818: a body tumbling low over a ledge, on past its end or in over it, does not jump', () => {
  const bad = [];
  for (const [from, vx] of [['in', -300], ['in', 300], ['off', 300], ['off', -300]]) for (let rot = 0; rot <= 6; rot += 0.5) {
    const { game, a, p, top } = under(), tag = from + ' at ' + vx + ', rot ' + rot;
    const end = vx > 0 === (from === 'off') ? p.x1 : p.x0;
    a.x = end - Math.sign(vx) * 12; a.alt = top + 3;
    a.launch(vx, 60, true);
    Object.assign(a, { rot, rotV: 0 });
    a.over = from === 'off' ? p : null;
    a.W = a.joints();
    // Its landing there is another matter: settled() brings a head hanging past the end in over it
    const r = fly(game, a, p, false);
    if (r.worst > MAX) bad.push(tag + ': the hip moved ' + r.worst.toFixed(1) + ' past its speed');
  }
  assert.deepEqual(bad.slice(0, 5), [], bad.length + ' in all');
});

// A resize lays the ledges out anew: the lift the old one gave the body, at its old height, is not
// one to ease from
test('#818: a resize under a body tumbling over a ledge leaves no lift from where the ledge was', () => {
  const on = [];
  const { game, window, a, p, top } = under(2, { window: { addEventListener: (t, f) => t === 'resize' && on.push(f) } });
  a.alt = top + 5;
  a.launch(0, 200, true);
  Object.assign(a, { rot: 3, rotV: 0 });
  a.over = p;
  game.update(DT);
  assert.equal(a.over, p);
  window.innerHeight = 900;
  for (const f of on) f();
  assert.ok(!game.platforms.includes(p), 'the ledges were not laid out anew');
  a.alt = 40;
  game.update(DT);
  assert.equal(a.liftOff, 0);
});
