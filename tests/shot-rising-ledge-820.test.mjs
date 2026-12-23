// Moving platforms: update() moves the ledges before the shots, so a shot that ended a step just
// above a rising ledge's top started the next one just under it, was taken for one from below and
// flew through (issue #820). Drops each kind of shot on a rising ledge from many heights, checks
// that the reach checks still end a line where the shots stop, and that the soak reports a shot
// that comes down through a top.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { INVARIANTS } from './soak.mjs';

const DT = 1 / 60;
const KINDS = [undefined, 'fire', 'ice', 'star', 'boomerang'];

// A fight with a ledge that drifts up and down (or, with moving off, one that stays), and every
// fighter held on the floor at the far side of the world from it
function stage(seed, moving = true) {
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', seed, look: false, expose: 'window.__in = { lineEnd };',
    properties: { platforms: { value: true }, movingplatforms: { value: moving } } });
  const p = game.platforms.find((q) => (moving ? q.drift && q.drift.axis === 'y' : true));
  if (!p) return null;
  const far = p.x0 + p.x1 < game.worldW ? game.worldW - 30 : 30;
  for (const f of game.fighters) {
    Object.assign(f, { x: far, z: 0, alt: 0, vx: 0, vz: 0, va: 0, state: 'hit', st: 0, dur: 1e6, hp: 1e6, cool: 1e6, retarget: 1e6 });
    f.W = f.joints();
  }
  return { game, p, lineEnd: window.__in.lineEnd };
}
// A shot of the given kind over the middle of ledge p, dy below its top (above for a negative one)
function drop(game, p, kind, dy, vy, vx = 0) {
  const s = { x: (p.x0 + p.x1) / 2, y: p.y + dy, vx, vy, z: 50, owner: game.fighters[0], m: game.MAGIC[0], life: 3, col: '#fff', kind, dmg: 4 };
  if (kind === 'boomerang') Object.assign(s, { age: 0, v0x: 0, v0y: 0 });   // Keeps its speed for its first second
  game.shots.push(s);
  return s;
}

for (const kind of KINDS) {
  test((kind || 'blast') + ': no shot comes down through a rising ledge, from any height (#820)', () => {
    let dropped = 0;
    const through = [];
    for (let seed = 1; seed <= 6; seed++) {
      const st = stage(seed);
      if (!st) continue;
      const { game, p } = st, live = new Set();
      for (let i = 0; i < 480; i++) {
        const top = p.y;
        game.update(DT);
        for (const s of live) {
          if (!game.shots.includes(s)) { live.delete(s); if (s.y !== p.y) through.push('ended at ' + (s.y - p.y).toFixed(2) + ' below the top'); }
          else if (s.y > p.y) { live.delete(s); through.push(s.vy + ' a second, seed ' + seed + ', step ' + i); }
        }
        if (p.y >= top) continue;
        for (const vy of [30, 60, 120, 240]) { live.add(drop(game, p, kind, -8 - (i * 7 % 60) / 10, vy, i % 3 * 20 - 20)); dropped++; }
      }
    }
    assert.ok(dropped > 1000, 'only ' + dropped + ' shots dropped on a rising ledge');
    assert.deepEqual(through.slice(0, 5), [], through.length + ' of ' + dropped + ' shots went through');
  });
}

test('on a still ledge a shot stops where the reach checks end its line, and one from just under the top flies on (#820)', () => {
  const { game, p, lineEnd } = stage(1, false);
  for (const dy of [-6, -0.3, 0, 0.1, 0.3, 3]) {
    const s = drop(game, p, 'star', dy, 400, 120);
    const E = lineEnd({ x: s.x, y: s.y }, { x: 120 / Math.hypot(120, 400), y: 400 / Math.hypot(120, 400) }, s.z).E;
    for (let i = 0; i < 120 && game.shots.includes(s); i++) game.update(DT);
    assert.ok(!game.shots.includes(s), dy + ': the shot still flies');
    if (dy <= 0) assert.ok(Math.hypot(E.x - s.x, E.y - s.y) < 1e-6 && s.y === p.y, dy + ': the reach checks end the line at ' + E.x + ', ' + E.y + ', the shot at ' + s.x + ', ' + s.y);
    else assert.ok(s.y > p.y + 20 && E.y > p.y + 20, dy + ': a shot from below the top, or its line, stopped at it');
  }
});

test('only a shot in flight meets a top that moved past it, where the shot is (#820)', () => {
  const { game, p } = stage(1, false), x = p.x0 + 20, top = p.y;
  const hit = (dy, was, flying) => {
    p.was = top + was;
    const h = game.ledgeHit({ x, y: top + dy }, { x: x + 10, y: top + dy + 5 }, 0, flying);
    return h && { x: h.x, y: h.y };
  };
  assert.deepEqual(hit(0.2, 0.3, true), { x, y: top }, 'risen past the shot');
  assert.equal(hit(0.4, 0.3, true), null, 'the shot was under it before');
  assert.equal(hit(0.2, 0.3), null, 'a beam or a reach check');
  assert.deepEqual(hit(0, -0.3, true), { x, y: top }, 'sunk past the shot, which is over it now');
});

test('the soak reports a shot that comes down through a ledge top, risen or still, and no other (#820)', () => {
  const rule = INVARIANTS.find((r) => r.id === 'shot-through-ledge');
  // A shot that goes from [x, y] to [x, y] in a step in which the top goes from 100 to top
  const says = (from, to, top = 100, again = true) => {
    const p = { x0: 200, x1: 300, y: 100 }, s = { kind: 'ice', x: from[0], y: from[1] }, game = { shots: [s], platforms: [p] };
    assert.deepEqual(rule.check({ game }), []);
    [s.x, s.y] = to; p.y = top;
    if (!again) game.platforms = [{ ...p }];
    return rule.check({ game }).length;
  };
  assert.equal(says([250, 95], [250, 105]), 1, 'through a still ledge');
  assert.equal(says([250, 99.9], [250, 101.2], 99.7), 1, 'through a rising ledge');
  assert.equal(says([250, 100.1], [250, 105]), 0, 'from below');
  assert.equal(says([250, 99.75], [250, 99.8], 99.7), 1, 'slower than the ledge rises');
  assert.equal(says([250, 99.8], [250, 99.8], 99.7), 0, 'the ledge rises past a level shot');
  assert.equal(says([250, 95], [250, 100]), 0, 'to the top');
  assert.equal(says([190, 95], [190, 105]), 0, 'past the left end');
  assert.equal(says([310, 95], [310, 105]), 0, 'past the right end');
  assert.equal(says([290, 95], [310, 105]), 0, 'by the very end');
  assert.equal(says([280, 98], [310, 108]), 1, 'over the ledge as it crosses, past its end after');
  assert.equal(says([250, 95], [250, 105], 100, false), 0, 'ledges laid out again');
});
