// A shot moves up to 12 in a step. The first fighter in the list it touched on the way took the hit, and
// a prop it met took it from a body in front (issue #927): the nearest does now. Runs the modules in a
// sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const KINDS = { ice: [720, 'ice'], star: [620, 'shuriken'], fire: [430, 'fireball'], blast: [540, 'blast'] };
const load = (properties = {}) => loadMain({ search: '?count=3&mode=ffa', random: 0.5, look: false, properties,
  expose: 'window.__in = { props, addProp, FLOOR };' });
const stand = (game, f, x, z) => {
  Object.assign(f, { x, z, alt: 0, va: 0, vx: 0, vz: 0, rot: 0, hp: 100, facing: -1, ease: null, drawn: null });
  f.setState('idle'); f.pose = { ...game.GUARD }; f.W = f.joints();
};
// Fires a level shot of kind from x at height h and depth z until it bursts
function fire(game, kind, x, h, z) {
  const [vx, move] = KINDS[kind], s = { x, y: game.groundY(z) - h, vx, vy: 0, z, owner: game.fighters[0], m: game.MOVE_BY[move], dmg: 5, life: 3, col: '#fff' };
  if (kind !== 'blast') s.kind = kind;
  game.shots.push(s);
  for (let i = 0; i < 60 && game.shots.length; i++) game.updateShots(DT);
  assert.equal(game.shots.length, 0, 'the shot never burst');
}

for (const kind in KINDS) test('a shot (' + kind + ') hits the nearer of two bodies, whichever comes first in the list (#927)', () => {
  for (const order of [[1, 2], [2, 1]]) for (let at = 0; at < 12; at++) {
    const { game } = load(), [o] = game.fighters, near = game.fighters[order[0]], far = game.fighters[order[1]];
    stand(game, o, 100, 60); stand(game, near, 500, 72); stand(game, far, 508, 48);
    fire(game, kind, 420 + at, 55, 60);
    assert.ok(near.hp < 100 && far.hp === 100, 'from ' + (420 + at) + ', the near one ' + order[0] + ' in the list: near ' + near.hp + ', far ' + far.hp);
  }
});

test('a shot hits a body in front of a prop, and a prop in front of a body (#927)', () => {
  for (let at = 0; at < 12; at++) for (const [x, body] of [[486, true], [530, false]]) {
    const { game, window } = load({ props: { value: true } }), { props, addProp, FLOOR } = window.__in;
    const [o, e, w] = game.fighters;
    stand(game, o, 200, 55); stand(game, e, x, 66); stand(game, w, 900, 0);
    props.length = 0; addProp('crate', FLOOR, -1, 500, 50);
    const [p] = props, was = p.hp;
    fire(game, 'ice', 420 + at, 24, 55);
    assert.equal(e.hp < 100, body, 'from ' + (420 + at) + ': the body at ' + x + ' has ' + e.hp);
    assert.equal(p.hp < was, !body, 'from ' + (420 + at) + ', the body at ' + x + ': the crate has ' + p.hp);
  }
});
