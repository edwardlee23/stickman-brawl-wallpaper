// Runs main.js in a sandbox on a portrait screen and checks that a fighter lying down along a side
// ledge from its very end stays on the ledge (issue #775). A side ledge there is shorter than a
// lying body, so alongLedge() slides the body to the ledge's end: x += x0 - x. In floating point
// that sum can come out a hair below x0 (x 97.27, x0 30.81: 3.6e-15 below), which is off the
// ledge, so the body was left in mid-air, 74 above the floor, and dropped there lying down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { soak, matrix, describe } from './soak.mjs';

const DT = 1 / 60;
function load() {
  const { game, window } = loadMain({ width: 720, height: 1280, look: false, expose: 'window.__in = { DOWN };', properties: { platforms: { value: true } } });
  return Object.assign(game, { DOWN: window.__in.DOWN });
}
const left = (game) => [...game.platforms].sort((p, q) => p.x0 - q.x0)[0];

// Has the first fighter tumble down onto ledge p, just above its top at x, about to land, with the
// other out of the way on the floor
function tumbleOnto(game, p, x, vx, facing, rot) {
  const [a, e] = game.fighters, z = 14;
  Object.assign(a, { x, z, alt: game.groundY(z) - p.y + 2, va: -220, vx, vz: 0, rot, rotV: 0, facing, state: 'launched', st: 0, hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: game.worldW / 2, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  return a;
}

// Steps the game until a, once lying, is up again; returns each step it was off its surface
function lie(game, a) {
  const bad = [];
  let lay = false;
  for (let i = 0; i < 180; i++) {
    game.update(DT);
    const lies = a.state === 'down' || a.state === 'getup';
    if (lay && !lies) break;
    lay ||= lies;
    if (lies && a.alt - a.surfaceAlt() > 0.5) bad.push(`${a.state} ${(a.alt - a.surfaceAlt()).toFixed(1)} above the surface at x ${a.x}`);
  }
  assert.ok(lay, 'never lay down');
  return bad;
}

test('a body landing where the soak found it, on a side ledge drifted to x 30.81, lies on the ledge (#775)', () => {
  const game = load(), p = left(game);
  // The ledge and the body as they were at step 1595 of the issue's case
  Object.assign(p, { x0: 30.810655452169005, x1: 97.6356554521688 });
  const a = tumbleOnto(game, p, 51.77154096204022, 90, 1, 3.5);
  assert.deepEqual(lie(game, a).slice(0, 3), []);
});

// The slide by itself, over many places of the ledge and of the body on it
for (const [state, turned] of [['down', 'either way round'], ['getup', 'as it lay']]) {
  test(`a body in ${state} slid to a side ledge's end, ${turned}, is still on the ledge (#775)`, () => {
    const game = load(), p = left(game), [a] = game.fighters;
    const w = p.x1 - p.x0, at = p.x0, bad = [];
    let slid = 0;
    for (let i = 0; i <= 60; i++) {
      p.x0 = at + i * 0.0737; p.x1 = p.x0 + w;
      for (let k = 0; k <= 40; k++) for (const facing of [-1, 1]) for (const s of [-1, 1]) {
        const x = Math.min(p.x1, p.x0 + w * k / 40);
        tumbleOnto(game, p, x, 0, facing, s * Math.PI / 2);
        Object.assign(a, { alt: game.groundY(a.z) - p.y, va: 0, state, fallSign: s, pose: { ...game.DOWN } });
        a.alongLedge();
        if (a.state !== state) continue;
        if (a.x !== x) slid++;
        if (a.x < p.x0 || a.x > p.x1) bad.push(`ledge ${p.x0}..${p.x1}: x ${x} slid to ${a.x}`);
      }
    }
    assert.ok(slid > 1000, 'only ' + slid + ' slides');
    assert.equal(bad.length, 0, bad.length + ' of ' + slid + ' slides left the ledge, first ' + bad[0]);
  });
}

test('the soak case that found it keeps every lying body on its surface (#775)', () => {
  const c = matrix().find((c) => c.name === '8f ledges items all 100% portrait normal ffa steady moving');
  const fails = soak(c, { seed: 5, seconds: 28 });
  assert.deepEqual(fails.map((f) => describe(c, 5, f)), []);
});
