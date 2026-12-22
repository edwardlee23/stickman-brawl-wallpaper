// The soak's finite rule reads the items, the props, the shots and the effects as well as the
// fighters (issue #791): with one of them at NaN no rule reported anything, so a thing could vanish
// from the picture with the soak green.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { source } from './load-main.mjs';
import { matrix, soak, INVARIANTS } from './soak.mjs';

const BASE = matrix().find((c) => c.name === '8f ledges items all 100% landscape normal ffa steady props');
const HEAD = 'function update(dt, real = dt) {\n';

// Each put into the fight at step 300, resting, standing or in flight, with its x at NaN
const THINGS = {
  'an item': "spawnItem('heart', 300, 50, 0).x = NaN;",
  'a prop': 'props[0].x = NaN;',
  'a shot': "shots.push({ x: NaN, y: 100, vx: 1, vy: 0, z: 50, owner: fighters[0], m: MOVE_BY.fireball, life: 3, col: '#fff', kind: 'fire', dmg: 1 });",
  'an effect': "addFx({ type: 'ring', x: NaN, y: 100, r0: 4, r1: 30, dur: 1, w: 2 });",
};
for (const [what, code] of Object.entries(THINGS)) {
  test('the soak reports ' + what + ' at NaN, at the step it gets there (#791)', () => {
    assert.ok(source.includes(HEAD), 'main.js no longer has ' + HEAD);
    const patch = (src) => src.replace(HEAD, () => HEAD + '  if ((window.__n = (window.__n || 0) + 1) === 300) { ' + code + ' }\n');
    const fails = soak(BASE, { seed: 1, seconds: 6, patch });
    assert.ok(fails.length, what + ' at NaN passed every rule');
    assert.equal(fails[0].id, 'finite');
    assert.equal(fails[0].step, 300);
    assert.match(fails[0].what, new RegExp('^' + what + ' .*\\bx NaN'));
  });
}

test('the finite rule reads every number of them, those in their lists too, and one missing (#791)', () => {
  const rule = INVARIANTS.find((r) => r.id === 'finite');
  const says = (o) => rule.check({ fighters: [], game: { items: [], props: [], shots: [], fx: [], ...o } }).length;
  const item = { kind: 'heart', x: 1, z: 2, alt: 0, va: 0, t: 1, rest: true };
  const prop = { kind: 'crate', s: { floor: true, x0: NaN }, x: 1, y: 2, z: 3, w: 4, h: 5, hp: 2 };
  const shot = { x: 1, y: 2, z: 3, vx: 4, vy: 5, life: 1, owner: { x: NaN } };
  const effect = { type: 'crack', t: 0, dur: 5, x: 1, y: 2, lines: [[[1, 2], [3, 4]]] };
  assert.equal(says({ items: [item], props: [prop], shots: [shot], fx: [effect, { type: 'flash', t: 0, dur: 1 }] }), 0);
  for (const bad of [NaN, Infinity, undefined]) {
    for (const k of ['x', 'z', 'alt', 'va']) assert.equal(says({ items: [{ ...item, [k]: bad }] }), 1, 'item ' + k + ' ' + bad);
    for (const k of ['x', 'y', 'z']) assert.equal(says({ props: [{ ...prop, [k]: bad }] }), 1, 'prop ' + k + ' ' + bad);
    for (const k of ['x', 'y', 'vx', 'vy']) assert.equal(says({ shots: [{ ...shot, [k]: bad }] }), 1, 'shot ' + k + ' ' + bad);
    assert.equal(says({ fx: [{ ...effect, t: bad }] }), 1, 'effect t ' + bad);
  }
  assert.equal(says({ fx: [{ ...effect, lines: [[[1, 2], [3, NaN]]] }] }), 1);
  assert.equal(says({ fx: [{ type: 'debris', t: 0, dur: 1, x: 1, y: 2, bits: [{ vx: 1, tl: NaN }] }] }), 1);
});
