// Runs the modules in a sandbox and checks that a fighter hit out of a kick puts the raised leg down over
// a few steps (issue #963): the flinch sets its pose at once, and the ease of a body that jumps looked at
// the hip, the head and the shoulders only, so a foot came down by up to 81 in one step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__t = { takeJoints };';
// A fighter whose roundhouse is at its full height, and the enemy that is about to hit it
function kicking() {
  const { game } = loadMain({ random: 0.5 });
  game.update(DT);
  const [a, e] = game.fighters;
  Object.assign(a, { x: 600, z: 50, facing: 1, vx: 0, hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: 1200, z: 50, facing: -1, vx: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  const step = () => { a.cool = e.cool = 99; game.update(DT); };
  for (let i = 0; i < 20; i++) step();
  const m = game.MOVES.find((o) => o.id === 'roundhouse');
  a.startMove(m);
  while (a.st < m.wind + m.act / 2) step();
  assert.ok(Math.max(a.W.hip.y - a.W.fF.y, a.W.hip.y - a.W.fB.y) > 0, 'no foot is up');
  return { game, a, e, step };
}

test('#963: a fighter hit out of a kick puts its leg down over a few steps', () => {
  const { game, a, e, step } = kicking(), hp = a.hp;
  a.takeHit(e, game.MOVES.find((o) => o.id === 'jab'), 'body', a.bodyPoint(), { hold: true });
  assert.equal(a.state, 'hit');
  assert.ok(a.hp < hp);
  let n = 0, most = 0;
  while (a.state === 'hit' && n < 60) {
    const was = { fF: { ...a.V.fF }, fB: { ...a.V.fB } };
    step(); n++;
    for (const k in was) most = Math.max(most, Math.hypot(a.V[k].x - was[k].x, a.V[k].y - was[k].y));
    if (n === 1) assert.equal(a.ease?.secs, 0.1, 'the flinch is not eased as one that moves the head');
  }
  assert.ok(most < 30, 'a foot moved ' + most.toFixed(1) + ' in one step');
  assert.ok(Math.abs(n * DT - 0.22) <= DT, 'the flinch lasted ' + (n * DT).toFixed(2) + ' s, not 0.22');
});

test('#963: a flinch is eased once it moves a foot more than 30, and no other state for its feet alone', () => {
  // One step in which a leg swings out by d at the foot, with the hip and the head left alone
  const swing = (state, key, d) => {
    const { game, window } = loadMain({ random: 0.5, expose: EXPOSE });
    game.update(DT);
    const f = game.fighters[0];
    // Up in the air, the body is held by its lowest foot: the other one swings, straight, from the hip
    Object.assign(f, { x: 600, z: 50, alt: 200, vx: 0, va: 0, facing: 1, rot: 0, spin: false, state: 'air', st: 1, ease: null, drawn: null });
    Object.assign(f.pose, { lF: 0, kF: 0, lB: 0, kB: 0 });
    window.__t.takeJoints(f);
    f.setState(state); f.st = f.dur = 1; f.time += DT;
    f.pose[key] = 2 * Math.asin(d / 88);   // A chord of the leg's 44
    window.__t.takeJoints(f);
    return !!f.ease;
  };
  for (const key of ['lF', 'lB']) {
    assert.deepEqual([swing('hit', key, 29), swing('hit', key, 31)], [false, true], key);
    assert.equal(swing('air', key, 31), false, key + ' in the air');
  }
});
