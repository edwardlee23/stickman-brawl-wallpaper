// Runs the modules in a sandbox and checks that a body tumbling onto a ledge near its end turns onto
// its side over the settle, not in the step it lands: alongLedge() laid it the other way round and
// left the turn it settles through as it was, so it flipped head for feet at once (issue #817)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// The most the settle turns a body in a step: half a turn over its 9 steps, and a little for the
// torso's lean, which the pose eases through meanwhile
const MAX = 180 / 9 + 3;
const SIZES = { landscape: [1280, 720], portrait: [720, 1280] };
const torso = (J) => Math.atan2(J.sh.y - J.hip.y, J.sh.x - J.hip.x) * 180 / Math.PI;
const between = (a, b) => Math.abs(((b - a) % 360 + 540) % 360 - 180);

// Lands a fighter turned by rot on ledge i, in from its end (end -1 left, 1 right), and returns the
// farthest its torso turned in a step until it lay settled, and the way it lay against its tumble
function land(size, i, end, from, rot, facing) {
  const [width, height] = SIZES[size];
  const { game } = loadMain({ width, height, look: false, random: 0.5, properties: { platforms: { value: true } } });
  game.update(DT);
  const [a, e] = game.fighters, p = game.platforms[i], z = 14, tag = [size, 'ledge ' + i, from + ' from end ' + end, 'rot ' + rot, 'facing ' + facing].join(', ');
  Object.assign(e, { x: game.worldW / 2, z: 90, alt: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 99, hp: 1000 });
  Object.assign(a, { x: end < 0 ? p.x0 + from : p.x1 - from, z, alt: game.groundY(z) - p.y + 8, facing, hp: 1000, target: e });
  a.launch(0, -100, true);
  Object.assign(a, { rot, rotV: 0 });
  let was = null, worst = 0, down = 0;
  for (let n = 0; n < 60 && down < 12; n++) {
    game.update(DT);
    if (a.state === 'down') down++;
    if (was !== null && down) worst = Math.max(worst, between(was, torso(a.W)));
    was = torso(a.W);
  }
  assert.equal(down, 12, tag + ': never landed');
  assert.ok(a.alt > 0, tag + ': not on the ledge');
  return { worst, tag, flipped: a.fallSign !== (rot < Math.PI ? 1 : -1) };
}

for (const size of Object.keys(SIZES)) {
  test('#817: a body landing near a ledge end in a ' + size + ' window turns onto its side over the settle', () => {
    const bad = [];
    let flips = 0;
    for (const i of [0, 1]) for (const end of [-1, 1]) for (const from of [10, 30]) for (const rot of [0.4, 1.7, 3, 3.3, 4.6, 5.9]) for (const facing of [-1, 1]) {
      const r = land(size, i, end, from, rot, facing);
      if (r.flipped) flips++;
      if (r.worst > MAX) bad.push(r.tag + ': turned ' + r.worst.toFixed(0) + ' degrees in a step');
    }
    assert.ok(flips > 0, 'no body was laid the other way round');
    assert.deepEqual(bad.slice(0, 5), [], bad.length + ' in all');
  });
}

// A hit eases a tumbling body from how it was drawn (#819). Landing before that is over, it settled
// from the turn the game gave it, up to half a turn from the one on the screen
test('#817: a body that lands in the middle of an eased turn settles from how it was drawn', () => {
  for (const angle of [-2.5, -1, 1, 2.5]) for (const fac of [-1, 1]) for (const facing of [-1, 1]) {
    const { game } = loadMain({ look: false, random: 0.5 });
    game.update(DT);
    const [a, e] = game.fighters, tag = ['angle ' + angle, 'drawn facing ' + fac, 'facing ' + facing].join(', ');
    Object.assign(e, { x: 100, z: 90, alt: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 99, hp: 1000 });
    Object.assign(a, { x: 600, z: 14, alt: 3, facing, hp: 1000, target: e });
    a.launch(0, -60, true);
    Object.assign(a, { rot: 1, rotV: 0 });
    a.turn = { t: 0, x: a.x, y: game.groundY(14) - 20, off: null, angle, fac, pose: { ...a.pose }, time: a.time, last: null };
    let was = null, n = 0;
    for (; n < 12 && a.state !== 'down'; n++) { was = torso(a.W); game.update(DT); if (a.state !== 'down') was = torso(a.W); }
    assert.ok(a.state === 'down' && n > 1 && n < 5, tag + ': landed after ' + n + ' steps');
    const d = between(was, torso(a.W));
    assert.ok(d <= MAX, tag + ': turned ' + d.toFixed(0) + ' degrees as it landed');
  }
});
