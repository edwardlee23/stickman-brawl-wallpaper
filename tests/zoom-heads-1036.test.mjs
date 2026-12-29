// The slow-motion finish and the knockout replay zoom in about the loser's hip, which cut off the
// heads near the top of the screen at a large Figure size (#1036): the zoom is held to what keeps
// every head in, and still changes no faster than at its fastest on the way in or out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DRAW = 'function drawScene() {\n';
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, what + ': ' + a + ', expected ' + b);
const props = scale => ({ knockoutreplay: { value: true }, slowmofinish: { value: true }, reducemotion: { value: false }, figurescale: { value: scale } });

// Plays seed's fight until its first replay has ended, and returns what each frame with a zoom shows:
// whether it is the replay's, the zoom, and the top of each head drawn, in world units before it
function finish(width, height, scale, seed) {
  let next = null, now = 1000;
  const { window } = loadMain({
    width, height, search: '?count=2&mode=ffa&seed=' + seed, random: null, look: false,
    globals: { performance: { now: () => now }, requestAnimationFrame: cb => { next = cb; } },
    patch: s => { assert.ok(s.includes(DRAW)); return s.replace(DRAW, () => DRAW + '  window.__drawn(); return;\n'); },
    properties: props(scale),
    expose: 'window.__in = { replay, viewZoom, L, get S() { return S; }, get fighters() { return fighters; } };',
  });
  const c = window.__in, out = [];
  window.__drawn = () => {
    const zoom = c.viewZoom(), play = c.replay.phase === 'play';
    if (zoom) out.push({ play, z: zoom.z, y: zoom.cy / c.S, tops: c.fighters.filter(f => f.V && !f.invis).map(f => f.V.head.y - c.L.head) });
  };
  for (let i = 0, played = false; i < 60 * 300; i++) {
    next(now += 1000 / 60);
    if (c.replay.phase === 'play') played = true;
    else if (played) return out;
  }
  throw new Error('no replay in seed ' + seed);
}

// Finishes that cut a head before, in slow motion, in the replay or in both
for (const [w, h, scale, seed] of [[1080, 2160, 200, 1], [1440, 3440, 200, 1], [1440, 3440, 200, 2], [1080, 2160, 200, 2]]) {
  test('no head leaves the top of the screen in a finish: ' + w + 'x' + h + ' at ' + scale + '%, seed ' + seed + ' (#1036)', () => {
    const frames = finish(w, h, scale, seed);
    let held = 0;
    for (const play of [false, true]) {
      const part = frames.filter(f => f.play === play), pace = play ? 0.0134 : 0.0667;
      assert.ok(part.length > 60, part.length + ' frames');
      part.forEach(({ z, y, tops }, i) => {
        for (const top of tops) {
          // One cut without the zoom may stay cut
          if (top >= 0) assert.ok(y + (top - y) * z >= -1e-6, (play ? 'replay' : 'slow motion') + ', frame ' + i + ': a head cut by ' + -(y + (top - y) * z));
          if (top >= 0 && y + (top - y) * (play ? 1.3 : 1.4) < 0) held++;
        }
        assert.ok(z >= 1, 'zoomed out to ' + z);
        if (i) assert.ok(Math.abs(z - part[i - 1].z) <= pace, 'the zoom jumped from ' + part[i - 1].z + ' to ' + z);
      });
    }
    assert.ok(held > 0, 'no head was near the top: the seed shows nothing');
  });
}

test('with room over the heads the zoom goes all the way in, as before (#1036)', () => {
  const frames = finish(1920, 1080, 100, 1);
  near(Math.max(...frames.filter(f => !f.play).map(f => f.z)), 1.4, 'slow motion');
  near(Math.max(...frames.filter(f => f.play).map(f => f.z)), 1.3, 'replay');
});

// Bodies as they are drawn, their heads' centers at the heights ys
const bodies = ys => ys.map(y => ({ V: { head: { x: 0, y } } }));

test('the room for the zoom is what keeps the highest head seen in, with a gap of 2 (#1036)', () => {
  const { headRoom, L } = loadMain({ expose: 'window.__in = { headRoom, L };' }).window.__in;
  const at = top => top + L.head + 2;
  near(headRoom(200, bodies([at(50), at(100)])), 200 / 150, 'two heads');
  near(headRoom(200, bodies([at(0)])), 1, 'one at the top');
  near(headRoom(200, bodies([at(-30)])), 1, 'one past the top');
  assert.equal(headRoom(200, bodies([at(200), at(250)])), Infinity, 'none above the center');
  const [seen, unseen] = bodies([at(100), at(10)]);
  near(headRoom(200, [seen, { ...unseen, invis: true }, { V: null }]), 2, 'one out of sight, and one no step has posed');
});

test('the slow-motion zoom goes back in at its pace once a head that held it is gone (#1036)', () => {
  const { game, window } = loadMain({ search: '?count=2', properties: props(100),
    expose: 'window.__in = { setSlowmoT, setSlowmoOn, setLastKO, slowmoZoom, slowmoRate, startSlowmo };' });
  const c = window.__in, [a, b] = game.fighters;
  for (const f of [a, b]) { f.W = f.joints(); f.V = f.viewJoints(); }
  c.setLastKO(b); c.startSlowmo(); c.setSlowmoT(0.4);
  const y = c.slowmoZoom().cy;
  near(c.slowmoZoom().z, 1.4, 'with room');
  a.V.head.y = 10;
  near(c.slowmoZoom().z, 1, 'under a head at the top');
  a.invis = true;
  c.slowmoRate(0.01);
  near(c.slowmoZoom().z, 1.4, 'the head was gone before the frame');
  a.invis = false; c.slowmoRate(0.01); a.invis = true;
  near(c.slowmoZoom().z, 1.04, '0.01 s after it was held at 1');
  near(c.slowmoZoom().z, 1.04, 'asked again in the same frame');
  c.slowmoRate(0.05);
  near(c.slowmoZoom().z, 1.24, '0.05 s on');
  assert.equal(c.slowmoZoom().cy, y, 'the center moved');
  // The next finish starts free of it
  c.startSlowmo(); c.setSlowmoT(0.4);
  near(c.slowmoZoom().z, 1.4, 'the next finish');
});

test("the replay's zoom gives way ahead of a head that goes up, and comes back after it, at one pace (#1036)", () => {
  const { window } = loadMain({ expose: 'window.__in = { replay, replayWay };' }), c = window.__in;
  const rec = y => ({ fighters: [{ id: 1, V: { hip: { x: 480, y: 400 }, head: { x: 480, y } } }] });
  c.replay.at = { x: 480, y: 400 }; c.replay.id = 1;
  c.replay.buf.push(...Array(40).fill(rec(300)), rec(10), ...Array(40).fill(rec(300)));
  const zs = c.replayWay().map(p => p.z);
  near(zs[40], 1, 'at the top');
  for (let i = 1; i <= 40; i++) { near(zs[40 - i], 1 + 0.025 * i, i + ' steps before'); near(zs[40 + i], 1 + 0.025 * i, i + ' steps after'); }
  // One at the top as the replay starts, and as it ends
  for (const at of [0, 80]) {
    c.replay.buf.splice(0, 81, ...Array.from({ length: 81 }, (_, i) => rec(i === at ? 10 : 300)));
    const ends = c.replayWay().map(p => p.z);
    for (let i = 0; i <= 40; i++) near(ends[Math.abs(at - i)], 1 + 0.025 * i, i + ' steps from step ' + at);
  }
  // No head over the center: no limit, and no NaN between two steps
  c.replay.buf.splice(0, 81, ...Array(3).fill(rec(500)));
  assert.deepEqual([...c.replayWay()].map(p => p.z), [Infinity, Infinity, Infinity]);
});

test("the replay's zoom comes in over the first 30% of it and goes out over the last 15%, about a point on the screen (#1036)", () => {
  const { window } = loadMain({ properties: props(100), expose: 'window.__in = { replay, replayZoom };' }), c = window.__in;
  c.replay.buf.length = 101;
  const course = room => { c.replay.way = Array(101).fill({ x: 0, y: 0, z: room }); return u => { c.replay.pos = u * 100; return c.replayZoom(); }; };
  let at = course(Infinity);
  for (const [u, z] of [[0, 1], [0.15, 1.15], [0.3, 1.3], [0.85, 1.3], [0.925, 1.15], [1, 1]]) near(at(u).z, z, 'at ' + u);
  assert.deepEqual([at(0.5).cx, at(0.5).cy], [0, 0]);
  at = course(1.2);
  near(at(0.5).z, 1.2, 'held by a head');
  near(at(0).z, 1, 'before it comes in');
});

test('the slow-motion zoom is about a point on the screen, also for a body past its corner (#1036)', () => {
  const { game, window } = loadMain({ search: '?count=2', properties: props(100), expose: 'window.__in = { setSlowmoT, setSlowmoOn, slowmoZoom };' });
  const c = window.__in, b = game.fighters[1];
  b.rag = { pts: { hip: { x: -20, y: -20 } } }; b.V = null;
  c.setSlowmoOn(b); c.setSlowmoT(0.4);
  const { cx, cy } = c.slowmoZoom();
  assert.deepEqual([cx, cy], [0, 0]);
});
