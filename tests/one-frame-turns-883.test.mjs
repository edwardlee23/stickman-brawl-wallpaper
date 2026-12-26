// Nothing is mirrored in one frame (issue #883): a shadow clone turns round through edge on, as a
// fighter does (#815), a fighter back from a smoke escape is drawn the way it faces at once, and a
// tumbling one grabbed for a throw is drawn as it is held.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
function setup() {
  const { game } = loadMain({ random: 0.5, search: '?count=2&mode=ffa' });
  game.update(DT);
  const [a, b] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, face: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 550, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, face: -1, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  game.update(DT);
  return { game, a, b };
}

test('a shadow clone turns round over several steps and strikes facing its target (#883)', () => {
  const { game, a } = setup();
  a.startMove(game.NINJA.find(m => m.id === 'clones'));
  const facs = [];
  for (let i = 0; i < 120 && !(a.md && a.md.ph === 'strike'); i++) {
    game.update(DT);
    if (a.md && a.md.clones) facs.push(a.md.clones[0].fac);
  }
  assert.equal(facs.at(-1), -1, 'the clone behind the target does not face it');
  const steps = facs.slice(1).map((f, i) => Math.abs(f - facs[i]));
  assert.ok(Math.max(...steps) < 0.4, 'turned by ' + Math.max(...steps) + ' in one step');
});

test('a fighter back from a smoke escape is drawn facing the way it faces (#883)', () => {
  const { game, a, b } = setup();
  a.startMove(game.NINJA.find(m => m.id === 'smoke'), true);
  a.md.from = b.x;
  // It went out in the middle of a turn
  let was = null;
  for (let i = 0; i < 200 && !(was && !a.invis); i++) { if (a.invis) { was = true; a.face = -0.33; } game.update(DT); }
  assert.equal(a.invis, false);
  assert.equal(a.face, a.facing);
});

test('a tumbling fighter that is thrown is drawn as it is held in the step of the grab (#883)', () => {
  for (const id of ['seoinage', 'suplex', 'uwatenage']) for (const facing of [1, -1]) for (const n of [6, 12, 18]) {
    const { game, a, b } = setup();
    Object.assign(b, { x: 430, facing });
    b.face = facing; b.launch(60, 420);
    for (let i = 0; i < n; i++) game.update(DT);
    a.x = b.x - 30; a.alt = b.alt; a.move = game.MOVES.find(m => m.id === id);
    if (!a.move) continue;
    a.applyGrab(b);
    const off = Math.hypot(b.V.head.x - b.W.head.x, b.V.head.y - b.W.head.y);
    assert.ok(off < 12, id + ' after ' + n + ' steps, facing ' + facing + ': the head is drawn ' + off.toFixed(0) + ' from where it is');
  }
});

test('a body whose joints are taken again in the middle of a turn is not turned any farther (#913)', () => {
  const { game, b } = setup();
  b.launch(60, 420);
  for (let i = 0; i < 6; i++) game.update(DT);
  b.ease = null; b.face = 0.2;
  b.retake();
  assert.equal(b.ease, null);
  assert.equal(b.face, 0.2);
});
