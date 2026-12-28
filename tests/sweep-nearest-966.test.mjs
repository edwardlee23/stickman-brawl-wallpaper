// A strike that reaches two fighters hits the one it touches first, or the nearer one when it touches
// both at once, not the one with the lower number (issue #966), which took hits meant for others
// while the fist went through the nearer body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// #3 strikes with move id at two enemies, the nearer one at place near of the list and the other gap
// farther on and 11 away in depth; staff: with a staff in its hand. Returns which is hit: 'near',
// 'far' or null
function struck(id, near, gap, staff) {
  const { game } = loadMain({ search: '?count=3&mode=ffa', random: 0.7, look: false });
  const s = game.fighters[2], a = game.fighters[near], b = game.fighters[1 - near];
  for (const f of game.fighters) Object.assign(f, { state: 'idle', z: 60, alt: 0, vx: 0, cool: 99, retarget: 99 });
  if (staff) s.held = { kind: 'staff', n: 3 };
  const m = game.withStaff(s, game.MOVE_BY[id]);
  assert.equal(!!m.staff, staff);
  Object.assign(s, { x: 400, facing: 1, target: a });
  Object.assign(a, { x: 400 + Math.max(m.range[0] + 4, m.range[1] - 18), facing: -1, target: s });
  Object.assign(b, { x: a.x + gap, z: 71, facing: -1, target: s });
  s.startMove(m, true);
  for (let i = 0; i < 60; i++) {
    game.update(DT);
    if (a.hp < 100) return 'near';
    if (b.hp < 100) return 'far';
  }
  return null;
}

test('a sweep hits a head within 3 of it, and farther only by the pad given', () => {
  const { game } = loadMain({ look: false });
  const [s, e] = game.fighters;
  for (const f of game.fighters) { Object.assign(f, { state: 'idle', z: 60, alt: 0 }); f.W = f.joints(); }
  const at = d => [{ x: e.W.head.x, y: e.W.head.y - game.L.head - d }];
  assert.ok(s.sweepHit(at(2.5), at(2.5)));
  assert.equal(s.sweepHit(at(3.5), at(3.5)), null);
  assert.ok(s.sweepHit(at(3.5), at(3.5), 1));
});

for (const staff of [false, true]) test('a strike ' + (staff ? 'with a staff ' : '') + 'at two bodies hits the same one whichever is first in the list, mostly the nearer (#966)', () => {
  const hits = { near: 0, far: 0 };
  for (const id of ['jab', 'cross', 'hook', 'teep', 'roundhouse', 'sidekick', 'axekick', 'backkick', 'oshidashi', 'tachiai', 'armada', 'meialua']) for (const gap of [6, 10, 14]) {
    const one = struck(id, 0, gap, staff), two = struck(id, 1, gap, staff);
    assert.equal(one, two, id + ', ' + gap + ' apart');
    if (one) hits[one]++;
  }
  assert.ok(hits.near >= 25 && hits.near > hits.far * 5, JSON.stringify(hits));
});

// Two bodies standing alike 20 apart, and points at chest height that sweep past them, or rest on both
test('of two bodies in a sweep the one touched first is hit, and of two touched at once the nearer (#966)', () => {
  for (const near of [0, 1]) {
    const { game } = loadMain({ search: '?count=3&mode=ffa', look: false });
    const s = game.fighters[2], a = game.fighters[near], b = game.fighters[1 - near];
    for (const f of game.fighters) Object.assign(f, { state: 'idle', z: 60, alt: 0, facing: -1 });
    s.x = 400; a.x = 460; b.x = 480;
    for (const f of game.fighters) f.W = f.joints();
    const c = a.bodyPoint(), at = x => ({ x: c.x + x, y: c.y });
    // Points, each [from, to] from the nearer body: who is hit, and by which point
    const hit = (points, pad) => { const [e, , P] = s.sweepHit(points.map(p => at(p[0])), points.map(p => at(p[1])), pad); return [e, P.x - c.x]; };
    assert.deepEqual(hit([[-20, 20]]), [a, 20], 'coming from in front');
    assert.deepEqual(hit([[40, 0]]), [b, 0], 'coming back from behind');
    assert.deepEqual(hit([[10, 10]], 10), [a, 10], 'touching both at once');
    // Of a strike's points, a staff's say, the one that touches a body first, whichever is listed first
    for (const points of [[[-40, 0], [20, 21]], [[20, 21], [-40, 0]]]) assert.deepEqual(hit(points), [b, 21]);
    for (const points of [[[-1, 0], [20, 21]], [[20, 21], [-1, 0]]]) assert.deepEqual(hit(points), [a, 0]);
  }
});
