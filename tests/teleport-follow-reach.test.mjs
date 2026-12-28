// Runs main.js in a sandbox with a stubbed canvas and window, then checks that every attack a
// teleport or a substitution may follow up with lands on its target from where the fighter
// appears behind it (#531): the back kick, whose reach starts at 34 px, always whiffed from 28.
// Math.random is held at 0.99, so the target never reacts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;
const EXPOSE = 'window.__in = { TELEPORT_FOLLOW, MOVE_BY };';

// Appears behind a standing target, as a teleport does, starts move id and returns the hits it lands
function followUp(id) {
  const { game, window } = loadMain({ random: 0.99, expose: EXPOSE });
  const [a, e] = game.fighters;
  Object.assign(e, { x: 600, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: a });
  Object.assign(a, { x: 200, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  a.appearBehind(e);
  for (const f of game.fighters) f.W = f.joints();
  let hits = 0;
  const takeHit = e.takeHit;
  e.takeHit = function (...args) { hits++; return takeHit.apply(this, args); };
  a.startMove(window.__in.MOVE_BY[id], true);
  for (let t = 0; t < 2 && a.move; t += DT) { a.update(DT); a.W = a.joints(); const h = a.checkHit(); if (h) a.landHit(h); }
  return hits;
}

test('every teleport and substitution follow-up lands from where the fighter appears', () => {
  const { window } = loadMain({ expose: EXPOSE });
  const ids = window.__in.TELEPORT_FOLLOW;
  assert.ok(ids.length > 0);
  for (const id of ids) {
    assert.ok(followUp(id) > 0, id + ' whiffed from the appear distance');
  }
});
