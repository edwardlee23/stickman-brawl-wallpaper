// The soak's sunk rule took a knocked-out body's feet standing on the floor for feet hanging through
// a ledge (issue #773). At 200% the side ledges are only about 41 above the back of the floor, so a
// body draped round a ledge's end, its head and an arm on the top and its hip against the side wall,
// has its feet on the floor less than 40 under the top, and its legs can reach in under the end. No
// bone of it passes through the ledge. A body that does hang through one is still reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, load, INVARIANTS } from './soak.mjs';

const CASE = matrix().find(c => c.name === '8f ledges items all 200% 5:4 normal ffa steady props');
const RULE = INVARIANTS.find(r => r.id === 'sunk');

// The right side ledge, and a fighter at the depth of the one the soak found
function setUp() {
  const { game, S } = load(CASE, 2);
  S.props.length = 0;
  const [a, ...rest] = game.fighters, q = game.platforms[1];
  Object.assign(a, { z: 11.4, alt: 0, va: 0, vx: 0, vz: 0, hp: 0 });
  const floor = game.groundY(a.z);
  assert.ok(floor - q.y > 25 && floor - 1.5 - q.y < 40, 'the floor is not within 40 of the ledge top');
  return { game, S, a, rest, q, floor };
}
const says = ({ game, S, a }) => RULE.check({ fighters: [a], game, S, prev: new Map([[a, { rag: true }]]) });
// The body with its joints at the given places, x from the ledge's right end and y from its top
const joints = (q, at) => Object.fromEntries(Object.entries(at).map(([k, [x, y]]) => [k, { x: q.x1 + x, y: q.y + y }]));

test('a body draped round a ledge end with its feet on the floor under it is not hanging through it (#773)', () => {
  const w = setUp(), { game, a, rest, q, floor } = w, fy = floor - 1.5 - q.y;
  // Everyone else flinches on the floor at the far side, out of the way
  for (const f of rest) { f.clearMove(); Object.assign(f, { x: 30, z: 60, alt: 0, va: 0, vx: 0, vz: 0, hp: 1000 }); f.setState('hit'); f.dur = 999; }
  // The body as the soak found it, at step 3797
  a.x = q.x1 + 29.7;
  a.W = joints(q, { hip: [29.7, 19.5], sh: [2.9, -1.4], head: [-8.4, -8], eB: [3.8, 15.6], hB: [4.5, 32.6], eF: [-14.1, -1.8],
    hF: [2.9, -1.4], kB: [21, fy], fB: [-1, fy], kF: [21, fy], fF: [-1, fy] });
  a.ko(0, 0);
  let judged = 0;
  for (let i = 0; i < 60; i++) {
    game.update(1 / 60);
    const P = a.rag.pts;
    if (a.rag.v >= 5 || !(P.fB.x < q.x1 - 1 || P.fF.x < q.x1 - 1)) continue;
    judged++;
    assert.ok(Math.abs(P.fB.y - q.y - fy) < 1 && Math.abs(P.fF.y - q.y - fy) < 1, 'the feet left the floor');
    assert.ok(Math.abs(P.head.y + game.L.head - q.y) <= 3, 'the head left the ledge');
    assert.deepEqual(says(w), []);
  }
  assert.ok(judged > 0, 'the body never rested with a foot under the ledge');
});

// A resting body whose joints are where they are put
function resting(at) {
  const w = setUp(), { a, q } = w;
  a.W = joints(q, at(w.floor - 1.5 - q.y));
  a.ko(0, 0);
  a.rag.v = 0;
  return says(w).map(s => / ragdoll (\w+) /.exec(s)[1]).sort();
}
const FLAT = { hip: [-30, -1.5], sh: [-55, -1.5], head: [-66, -8], eB: [-45, -1.5], hB: [-30, -1.5], eF: [-45, -1.5], hF: [-30, -1.5],
  kF: [-10, -1.5], fF: [10, -1.5] };

test('a leg down through a ledge to the floor is still reported, its foot on the floor too (#773)', () => {
  assert.deepEqual(resting(fy => ({ ...FLAT, kB: [-30, 20], fB: [-30, fy] })), ['fB', 'kB']);
});

test('a foot in the air under a ledge the body lies on is still reported (#773)', () => {
  assert.deepEqual(resting(() => ({ ...FLAT, kF: [-8, -1.5], fF: [12, -1.5], kB: [4, 14], fB: [-12, 28] })), ['fB']);
});
