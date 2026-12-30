// What ice, a held hit and a knockdown make of a body in the air, tumbling or on its feet (#1107): where its hip
// stays, the state it goes to, and the speed it goes on at. How it turns after that is in air-turn-1107.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// The first of two fighters, in the middle of the floor, with over set
function body(over = {}, enter = () => {}) {
  const { game } = loadMain({ random: 0.5 });
  const [f, e] = game.fighters;
  Object.assign(f, { x: game.worldW / 2, z: 60, alt: 0, facing: 1, hp: 1000, vx: 200, vz: 30, va: 0, ease: null, drawn: null });
  enter(f, game);
  Object.assign(f, over);
  f.retake();
  const hit = (o, dir = 1) => f.takeHit({ facing: dir, owner: e }, game.MOVE_BY.jab, 'body', f.bodyPoint(), { dmg: 1, ...o });
  return { game, f, hit };
}
const at = state => f => f.setState(state);
const tumbling = f => f.launch(100, 0);
const kicking = (f, game) => { f.startMove(game.MOVE_BY.dropkick, true); f.st = f.move.wind + 0.05; };
const climbing = (f, game) => { f.startMove(game.MOVE_BY.wallrun, true); f.md.ph = 'climb'; f.md.dir = 1; };

for (const [name, over, enter, byHip] of [
  ['in a kick in the air', { alt: 60 }, kicking, true],
  ['hopping', { alt: 60 }, at('air'), true],
  ['flinching in the air', { alt: 60 }, at('hit'), true],
  ['tumbling', { alt: 60, rot: 0.3 }, tumbling, true],
  ['splatted on a wall', { alt: 60 }, at('splat'), true],
  ['just up a wall', { alt: 1, rot: -Math.PI / 2 }, climbing, true],
  ['flinching on the floor', {}, at('hit'), false],
  ['standing', {}, at('idle'), false],
]) {
  test('a body frozen ' + name + (byHip ? ' is held by its hip' : ' stands on its feet') + ' and stops, but for its fall', () => {
    for (const [va, left] of [[100, 0], [-50, -50]]) {
      const { f, hit } = body(over, enter), { hip } = f.joints();
      f.va = va; f.vx = 200;
      hit({ freeze: 1 });
      const now = f.joints().hip;
      assert.deepEqual([f.state, f.iceHip, f.vx, f.vz, f.va], ['frozen', byHip, 0, 0, left]);
      if (byHip) assert.ok(Math.hypot(now.x - hip.x, now.y - hip.y) < 1, 'its hip went from ' + hip.y + ' to ' + now.y);
    }
  });
}

test('a held hit pushes at 20, holds a body in the air up at 90, and stands none on its feet that hung by its hip', () => {
  for (const [name, over, enter, state, va] of [
    ['tumbling', { alt: 60, rot: 0.3 }, tumbling, 'launched', 90],
    ['frozen by its hip', { alt: 60, iceHip: true }, at('frozen'), 'launched', 90],
    ['frozen on its feet', { iceHip: false }, at('frozen'), 'hit', 0],
    ['standing, once frozen by its hip', { iceHip: true }, at('idle'), 'hit', 0],
    ['just up a wall', { alt: 1, rot: -Math.PI / 2 }, climbing, 'launched', 90],
  ]) for (const dir of [1, -1]) {
    const { f, hit } = body(over, enter);
    hit({ hold: true }, dir);
    assert.deepEqual([f.state, f.vx, f.va], [state, 20 * dir, va], name);
  }
});

test('ice that thaws in the air lets go of a tipped body at once, to drop from there', () => {
  const { f, hit, game } = body({ alt: 150, rot: 1.5 }, tumbling);
  hit({ freeze: 0.05 });
  for (let i = 0; i < 6; i++) game.update(1 / 60);
  assert.deepEqual([f.state, f.vx, f.rotV], ['launched', 0, 0]);
});

test('a knockdown drops one in a tumble or its ice from there, and fells any other from its feet', () => {
  for (const [name, over, enter, state] of [
    ['tumbling, near upright', { alt: 60, rot: 0.1 }, tumbling, 'launched'],
    ['tumbling, tipped over', { alt: 60, rot: 1.5 }, tumbling, 'launched'],
    ['frozen in the air', { alt: 60, iceHip: true }, at('frozen'), 'launched'],
    ['tumbling at the floor', { alt: 0, rot: 0.1 }, tumbling, 'fall'],
    ['frozen on the floor', { iceHip: false }, at('frozen'), 'fall'],
    ['hopping', { alt: 60 }, at('air'), 'fall'],
    ['standing', {}, at('idle'), 'fall'],
  ]) {
    const { f } = body({ ...over, aura: 0.5 }, enter);
    f.va = 0;
    const vx = f.vx;
    f.knockDown(-1, 0.3);
    assert.deepEqual([f.state, f.vx, f.va, f.aura], [state, state === 'fall' ? vx : -60, 0, 0], name);
    if (state === 'fall') assert.equal(f.rot, 0, name);
  }
});

test('a body lifted from behind turns to face the one that lifts it', () => {
  const { game, f } = body({}, at('idle')), e = game.fighters[1];
  Object.assign(e, { x: f.x - 22, z: f.z, alt: 0, facing: 1 });
  game.update(1 / 60);
  f.facing = e.facing = 1;
  e.startMove(game.MOVE_BY.bodyslam, true);
  e.applyGrab(f);
  assert.deepEqual([f.state, f.facing], ['thrown', -1]);
});

test('a knockout ends the glow of a move', () => {
  const { f, game } = body({}, at('idle'));
  game.update(1 / 60);
  f.aura = 0.5;
  f.ko(100, -100);
  assert.equal(f.aura, 0);
});
