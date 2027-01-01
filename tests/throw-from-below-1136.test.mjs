// A body tumbling beside a ledge, its hip below the top, is taken hold of by a fighter on that ledge and goes up onto it
// over a few steps, not in the step after the hold (#1136)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const MAX = 18;     // The farthest the hip, head or shoulders go in a step past the body's speed: a throw swings a head 17.6
const STEPS = 6;    // Steps watched: one more than the ease into a hold takes
const v = value => ({ value });

// A fighter a on a ledge p, in its middle or at its end, and e tumbling in front of it with its hip below units under the
// top, turned by rot, in the ice or not. Everyone else is out of the way
function stage({ scale = 100, moving = false, ledge, below, rot, ice, end }) {
  const { game } = loadMain({ random: 0.5, properties: { platforms: v(true), movingplatforms: v(moving), figurescale: v(scale) } });
  game.update(DT);
  const [a, e, ...others] = game.fighters, z = 50, p = game.platforms[ledge], top = game.groundY(z) - p.y;
  for (const f of others) Object.assign(f, { x: 30, z: 0, alt: 0, state: 'hit', st: 0, dur: 99 });
  for (const f of [a, e]) Object.assign(f, { z, vx: 0, vz: 0, va: 0, rot: 0, hp: 1000, ease: null, drawn: null });
  Object.assign(a, { x: end ? p.x1 - 12 : (p.x0 + p.x1) / 2, alt: top, facing: 1, target: e, state: 'hit', st: 0, dur: 99 });
  // A tumbling body is held by its hip, 14 over its altitude
  Object.assign(e, { x: a.x + 22, alt: top - below - 14, facing: -1, target: a });
  e.launch(0, 0, true);
  Object.assign(e, { rot, rotV: 0 });
  if (ice) { e.setState('frozen'); Object.assign(e, { iceHip: true, dur: 99 }); }
  game.update(DT);
  return { game, a, e, p };
}

test('#1136: no throw puts a body caught with its hip below the top of the ledge up onto it in one step', () => {
  const { game: { MOVES } } = loadMain({});
  const throws = MOVES.filter(m => m.grab && !m.holds);   // A clinch takes nobody in the air (#1117)
  assert.ok(throws.some(m => m.lift), 'no throw lifts');
  const bad = [];
  for (const m of throws) for (const [scale, ledge] of [[100, 2], [200, 0]]) for (const ice of [false, true]) for (const end of [false, true])
    for (const below of [2, 15]) for (const rot of [0, 2.8, 5.6]) {
      const { game, a, e, p } = stage({ scale, ledge, below, rot, ice, end });
      const at = [m.id, scale + '%', 'ledge ' + ledge, ice ? 'ice' : 'tumbling', end ? 'end' : 'middle', below + ' below', 'rot ' + rot].join(', ');
      assert.ok(e.W.hip.y > p.y, at + ': its hip is not below the top');
      assert.ok(Math.abs(e.alt - a.alt) <= 30, at + ': out of the reach of a throw');
      a.setState('idle'); a.startMove(m, true); a.hitDone = true;
      let was = { W: e.W, V: e.V }, speed = Math.hypot(e.vx, e.va);
      a.applyGrab(e);
      for (let i = 0; i < STEPS; i++) {
        game.update(DT);
        const now = Math.hypot(e.vx, e.va), own = Math.max(speed, now) * DT;
        for (const J of ['W', 'V']) for (const k of ['hip', 'head', 'sh']) {
          const d = Math.hypot(e[J][k].x - was[J][k].x, e[J][k].y - was[J][k].y) - own;
          if (d > MAX) bad.push(at + ': ' + (J === 'V' ? 'drawn ' : '') + k + ' moved ' + d.toFixed(1) + ' in step ' + i);
        }
        was = { W: e.W, V: e.V }; speed = now;
      }
    }
  assert.deepEqual(bad.slice(0, 5), [], bad.length + ' in all');
});

test('#1136: a body held up is over the thrower\'s surface from the hold on, also as that moves, and comes to lie level', () => {
  let went = 0;
  for (const ledge of [0, 1, 2]) {
    const { game, a, e, p } = stage({ moving: true, ledge, below: 15, rot: 2.8 }), y = p.y;
    let turn;
    a.setState('idle'); a.startMove(game.MOVE_BY.bodyslam, true); a.hitDone = true;
    a.applyGrab(e);
    for (let i = 0; e.th?.by; i++) {
      assert.ok(Math.abs(game.groundY(e.z) - e.alt - p.y) < 0.01, 'ledge ' + ledge + ', step ' + i);
      turn = e.rot;
      game.update(DT);
      went = Math.max(went, Math.abs(p.y - y));
    }
    assert.ok(Math.abs(turn + Math.PI / 2) < 0.01, 'ledge ' + ledge + ': turned to ' + turn);   // On its back
  }
  assert.ok(went > 1, 'no ledge went up or down: ' + went);
});

test('#1136: a body held up by a fighter nearer the front is not put under the floor it stands on', () => {
  const { game } = loadMain({ random: 0.5 });
  game.update(DT);
  const [a, e] = game.fighters;
  Object.assign(a, { x: game.worldW / 2, z: 60, alt: 0, facing: 1, target: e });
  Object.assign(e, { x: a.x + 20, z: 50, alt: 0, facing: -1, state: 'idle', hp: 1000 });
  a.setState('idle'); a.startMove(game.MOVE_BY.bodyslam, true); a.hitDone = true;
  a.applyGrab(e);
  assert.equal(e.alt, 0);
});

test('#1136: a whirlwind on a ledge passes by a body below its top', () => {
  // The last one, its feet over the top, is there to show that the wind does reach it
  for (const below of [2, 15, -40]) {
    const { game, a, e, p } = stage({ ledge: 2, below, rot: 2.8, ice: true });
    const wind = { type: 'wind', x: a.x, y: p.y, z: a.z, h: 0, t: 0, dur: 1, col: '#fff' };
    a.setState('idle'); a.startMove(game.MOVE_BY.whirlwind, true);
    Object.assign(a.md, { ph: 'blow', on: p, left: 400, wind });
    for (let i = 0; i < 6; i++) game.update(DT);
    assert.equal(e.state, below > 0 ? 'frozen' : 'thrown', below + ' below');
  }
});
