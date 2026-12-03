// Runs main.js in a sandbox with floating platforms on, at 200% in a portrait world, where each
// side ledge (about 33 wide) is shorter than a lying body's hip is from its feet (44): no way of
// lying along it keeps the hip over it (#529), so the body slides off the end and falls to the
// floor, and a throw onto it lands on the floor beside it, with its crack there (issue #633).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const LYING = ['fall', 'down', 'getup'];

function setup() {
  const { game } = loadMain({ seed: 633, width: 720, height: 1280, properties: { platforms: { value: true }, figurescale: { value: 200 } } });
  // Everyone but the first two flinches on the floor between the side ledges, out of the way
  for (const f of game.fighters.slice(2)) {
    Object.assign(f, { x: game.worldW / 2, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1000, cool: 999, retarget: 999 });
  }
  const [a, e] = game.fighters;
  return { game, a, e };
}

// The side ledges, each shorter than a lying body's hip is from its feet
function sideLedges(game) {
  const out = game.platforms.filter(p => p.x1 - p.x0 < 44);
  assert.ok(out.length >= 2, 'two side ledges shorter than 44: ' + game.platforms.map(p => (p.x1 - p.x0).toFixed(1)).join(', '));
  return out;
}

// Steps the game until f has lain down and got up again, and returns the steps where f lay on
// air, or lay on ledge p with its hip past p's ends, or came down with its hip through p
function watch(game, f, p) {
  const bad = [];
  let lay = false;
  for (let i = 0; i < 400; i++) {
    game.update(DT);
    if (f.state === 'down' && !lay) {
      lay = true;
      // Lying down: on the floor beside the ledge, or with its hip over the ledge
      const on = Math.abs(f.alt - (game.groundY(f.z) - p.y)) < 0.5 && f.W.hip.x >= p.x0 && f.W.hip.x <= p.x1;
      if (f.alt !== 0 && !on) bad.push('lay down at alt ' + f.alt.toFixed(1) + ', hip at x ' + f.W.hip.x.toFixed(1));
    }
    if (lay && !LYING.includes(f.state)) break;
    if (!LYING.includes(f.state) || !f.W) continue;
    const top = game.groundY(f.z) - p.y, on = Math.abs(f.alt - top) < 0.5 && f.x >= p.x0 && f.x <= p.x1;
    if (f.state !== 'fall' && f.alt > 0.5 && !on) bad.push(f.state + ' on air at alt ' + f.alt.toFixed(1));
    if (on && (f.W.hip.x < p.x0 || f.W.hip.x > p.x1)) bad.push(f.state + ' hip at x ' + f.W.hip.x.toFixed(1) + ' past ' + p.x0.toFixed(1) + '..' + p.x1.toFixed(1));
    if (f.state === 'fall' && f.alt < top - 0.5) {
      const j = f.W.hip;
      if (j.x > p.x0 && j.x < p.x1 && j.y > p.y + 1 && j.y < p.y + 20) bad.push(f.state + ' hip through the ledge at x ' + j.x.toFixed(1));
    }
  }
  return { lay, bad };
}

test('at 200% in a portrait world, a fighter knocked down on a side ledge slides off it to the floor (#633)', () => {
  const probe = setup().game;
  for (let n = 0; n < sideLedges(probe).length; n++) for (const at of [0.2, 0.5, 0.8]) for (const facing of [-1, 1]) for (const dir of [-1, 1]) {
    const { game, a } = setup();
    const p = sideLedges(game)[n], z = 40, top = game.groundY(z) - p.y;
    const x = p.x0 + (p.x1 - p.x0) * at;
    Object.assign(a, { x, z, alt: top, va: 0, vx: 0, vz: 0, rot: 0, rotV: 0, facing, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99 });
    a.knockDown(dir, 0.3);
    const r = watch(game, a, p);
    const tag = 'ledge ' + p.x0.toFixed(0) + '..' + p.x1.toFixed(0) + ' at ' + x.toFixed(1) + ', facing ' + facing + ', hit from ' + dir;
    assert.ok(r.lay, tag + ': never lay down');
    assert.deepEqual(r.bad.slice(0, 3), [], tag);
  }
});

test('at 200% in a portrait world, a throw onto a side ledge lands the body on the floor beside it, with its crack there (#633)', () => {
  const probe = setup().game;
  for (let n = 0; n < sideLedges(probe).length; n++) for (const id of ['seoinage', 'suplex']) for (const dir of [-1, 1]) {
    const { game, a, e } = setup();
    const p = sideLedges(game)[n], z = 40, top = game.groundY(z) - p.y;
    const x = (p.x0 + p.x1) / 2;
    Object.assign(a, { x, z, alt: top, va: 0, vx: 0, vz: 0, facing: dir, state: 'attack', st: 0, hp: 1000, rot: 0, cool: 99, retarget: 99 });
    Object.assign(e, { x: x + dir * 10, z, alt: top, va: 0, vx: 0, vz: 0, facing: -dir, state: 'idle', st: 0, hp: 1000, rot: 0, cool: 99, retarget: 99 });
    a.pose = { ...e.pose }; a.W = a.joints(); e.W = e.joints();
    a.move = game.MOVES.find(m => m.id === id);
    a.applyGrab(e);
    a.setState('hit'); a.dur = 999;
    const tag = id + ' on the ledge ' + p.x0.toFixed(0) + '..' + p.x1.toFixed(0) + ' facing ' + dir;
    assert.equal(e.state, 'thrown', tag);
    const cracks = new Set(game.fx.filter(o => o.type === 'crack' && o.kind === 'ground'));
    for (let i = 0; i < 60 && e.state === 'thrown'; i++) game.update(DT);
    assert.equal(e.state, 'down', tag + ': lies down');
    const fresh = game.fx.filter(o => o.type === 'crack' && o.kind === 'ground' && !cracks.has(o));
    assert.ok(fresh.length > 0, tag + ': the landing cracks the surface');
    for (const o of fresh) {
      const onLedge = game.platforms.some(q => o.x >= q.x0 && o.x <= q.x1 && Math.abs(o.y - q.y) <= 0.5);
      assert.ok(onLedge || Math.abs(o.y - game.groundY(e.z)) <= 0.5, tag + ': crack at ' + o.x.toFixed(1) + ', ' + o.y.toFixed(1) + ' on no surface');
    }
    const r = watch(game, e, p);
    assert.deepEqual(r.bad.slice(0, 3), [], tag);
  }
});
