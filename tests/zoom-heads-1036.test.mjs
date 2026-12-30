// The slow-motion finish and the knockout replay zoom in about the loser's hip, which cut off the
// heads near the top of the screen at a large Figure size (#1036): the zoom is held to what keeps
// every head in, and still changes no faster than at its fastest on the way in or out. What a head
// wears, a crown, horns or head gear, is kept in as the head is (#1068).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DRAW = 'function drawScene() {\n';
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, what + ': ' + a + ', expected ' + b);
const props = scale => ({ knockoutreplay: { value: true }, slowmofinish: { value: true }, reducemotion: { value: false }, figurescale: { value: scale } });

// The point a across the head of the joints J and b up it from its middle
function onHead(J, a, b) {
  const dx = J.head.x - J.sh.x, dy = J.head.y - J.sh.y, d = Math.hypot(dx, dy);
  return { x: J.head.x + (dx * b - dy * a) / d, y: J.head.y + (dy * b + dx * a) / d };
}
// The tips of a crown and of a pair of horns, as they stand on a head
const TIPS = { king: [[-7, 16], [0, 17], [7, 16]], boss: [[-9, 16], [9, 16]] };

// Plays seed's fight until its first replay has ended, and returns what each frame with a zoom shows:
// whether it is the replay's, the zoom, and in world units before it the top of each head drawn and of what it wears.
// With a round rule, king or boss, four fight, and the tips of what it puts on a head count as heads do
function finish(width, height, scale, seed, rule = 'normal') {
  let next = null, now = 1000;
  const { window } = loadMain({
    width, height, search: '?count=' + (rule === 'normal' ? 2 : 4) + '&mode=ffa&seed=' + seed, random: null, look: false,
    globals: { performance: { now: () => now }, requestAnimationFrame: cb => { next = cb; } },
    patch: s => { assert.ok(s.includes(DRAW)); return s.replace(DRAW, () => DRAW + '  window.__drawn(); return;\n'); },
    properties: { ...props(scale), roundrules: { value: rule } },
    expose: 'window.__in = { replay, viewZoom, L, get S() { return S; }, get fighters() { return fighters; } };',
  });
  const c = window.__in, out = [];
  window.__drawn = () => {
    const zoom = c.viewZoom(), play = c.replay.phase === 'play';
    const seen = c.fighters.filter(f => f.V && !f.invis);
    if (zoom) out.push({ play, z: zoom.z, y: zoom.cy / c.S, heads: seen.map(f => f.V.head.y - c.L.head),
      worn: seen.filter(f => f[rule] && f.alive).flatMap(f => TIPS[rule].map(([a, b]) => onHead(f.V, a, b).y)) });
  };
  for (let i = 0, played = false; i < 60 * 300; i++) {
    next(now += 1000 / 60);
    if (c.replay.phase === 'play') played = true;
    else if (played) return out;
  }
  throw new Error('no replay in seed ' + seed);
}

// Whether a finish shows anything is up to chance, so each case goes from seed to seed until enough finishes have
// shown it: a head that the whole zoom would cut, in a slow motion and in a replay, or with a round rule a crown
// or horns it would cut (#1068), in either. What the zoom keeps free for those is staged further down
for (const [w, h, scale, first, rule = 'normal'] of [[1080, 2160, 200, 3], [1440, 3440, 200, 1], [1280, 720, 200, 13, 'king'], [1280, 720, 200, 6, 'boss']]) {
  test('no head leaves the top of the screen in a finish: ' + w + 'x' + h + ' at ' + scale + '%, ' + rule + ' (#1036)', () => {
    const shown = { 'slow motion': 0, replay: 0 }, few = () => !(rule === 'normal' ? Math.min : Math.max)(...Object.values(shown));
    for (let seed = first; seed < first + 30 && few(); seed++) {
      const frames = finish(w, h, scale, seed, rule);
      for (const [name, play, pace, whole] of [['slow motion', false, 0.0667, 1.4], ['replay', true, 0.0134, 1.3]]) {
        const part = frames.filter(f => f.play === play), at = 'seed ' + seed + ', ' + name + ', frame ';
        let held = false;
        assert.ok(part.length > 60, at + part.length + ' is the last');
        part.forEach(({ z, y, heads, worn }, i) => {
          const cut = (top, by) => top >= 0 && y + (top - y) * by < -1e-6;   // One cut without the zoom may stay cut
          for (const top of [...heads, ...worn]) assert.ok(!cut(top, z), at + i + ': a head cut by ' + -(y + (top - y) * z));
          held ||= (rule === 'normal' ? heads : worn).some(top => cut(top, whole));
          assert.ok(z >= 1, at + i + ': zoomed out to ' + z);
          if (!i) return;
          const was = part[i - 1].z, tops = [...heads, ...worn].map(top => Math.max(0, top - 2));
          // The slow motion cannot see a head coming, as the replay can: it gives way at once to one that comes up fast
          const forced = !play && was - z > pace && tops.some(top => cut(top, was - pace));
          assert.ok(Math.abs(z - was) <= pace || forced, at + i + ': the zoom jumped from ' + was + ' to ' + z);
        });
        if (held) shown[name]++;
      }
    }
    assert.ok(!few(), 'of 30 finishes too few had a head near the top: ' + JSON.stringify(shown));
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

// A context that keeps the highest y inked by each stroke and fill, its line's width counted and its
// curves followed
function inkCtx(tops) {
  const state = {}, curve = (p, c, q, t) => (1 - t) ** 2 * p + 2 * t * (1 - t) * c + t * t * q;
  let top = Infinity, last = 0;
  const to = y => { top = Math.min(top, y); last = y; };
  const calls = {
    beginPath() { top = Infinity; }, moveTo: (x, y) => to(y), lineTo: (x, y) => to(y), arc: (x, y, r) => to(y - r),
    quadraticCurveTo(cx, cy, x, y) { const from = last; for (let i = 1; i <= 50; i++) to(curve(from, cy, y, i / 50)); },
    stroke() { tops.push(top - state.lineWidth / 2); }, fill() { tops.push(top); },
  };
  return new Proxy(state, {
    get: (s, k) => (k in s ? s[k] : calls[k] ?? (() => ({ addColorStop() {} }))),
    set: (s, k, v) => { s[k] = v; return true; },
  });
}

test('the room for the zoom is what keeps in all that a head wears, as it is drawn (#1068)', () => {
  const inked = [];
  const { game, window } = loadMain({ ctx: inkCtx(inked), search: '?count=4&mode=ffa', stiff: true, expose: 'window.__in = { headRoom, drawFighter, L };' });
  const c = window.__in, Y = 500;
  const set = on => window.wallpaperPropertyListener.applyUserProperties({ headgear: { value: on } });
  // What the zoom takes for the top of f's head, its gap of 2 taken off; and the strokes f is drawn with
  const kept = f => { const z = c.headRoom(Y, [f]); return Y - Y / z + 2; };
  const drawn = f => { inked.length = 0; c.drawFighter(f); return inked.slice(); };
  const over = {};
  for (const f of game.fighters) f.W = f.joints();
  for (const what of ['king', 'boss', 'headband', 'mask', 'cap', 'topknot']) {
    over[what] = [];
    for (let turn = 0; turn < 24; turn++) for (const gear of [-1, 1]) for (const time of [0, 0.175, 0.525]) {
      set(false);
      const f = game.fighters.find(o => game.gearOf(o) === what) ?? game.fighters[0];
      const a = turn * Math.PI / 12, h = { x: 400, y: 200 };
      Object.assign(f, { king: false, boss: false, state: 'idle', gear, time, trail: [], smear: [], dash: 0, aura: 0, move: null });
      f.W.head = h; f.W.sh = { x: h.x - Math.sin(a) * 13, y: h.y + Math.cos(a) * 13 };
      f.V = f.W;
      const bare = drawn(f);
      near(kept(f), h.y - c.L.head, 'a bare head');
      if (what === 'king' || what === 'boss') f[what] = true; else set(true);
      const worn = drawn(f).slice(bare.length), top = Math.min(...worn);
      assert.ok(worn.length > 0, what + ' is not drawn');
      const at = what + ' turned ' + turn * 15 + ' degrees, facing ' + gear + ': ';
      assert.ok(top >= kept(f) - 2, at + 'drawn up to ' + top.toFixed(2) + ', the zoom keeps ' + (kept(f) - 2).toFixed(2) + ' in');
      // Nor does the zoom give way for what is not there, but for a horn's curve, taken by its control point
      const most = Math.min(h.y - c.L.head, top);
      assert.ok(kept(f) >= most - (what === 'boss' ? 3 : 0), at + 'the zoom gives way for ' + (most - kept(f)).toFixed(2) + ' over it');
      over[what].push(h.y - top);
      f.king = f.boss = false;
    }
  }
  // Each reaches over the head's circle at some turn, so each was put to the test
  for (const [what, ups] of Object.entries(over)) assert.ok(Math.max(...ups) > c.L.head + 2, what + ' reaches ' + Math.max(...ups).toFixed(1));
});

test('a crown and horns take no room on a body knocked out, which is drawn without them (#1068)', () => {
  const { game, window } = loadMain({ search: '?count=2', stiff: true, expose: 'window.__in = { headRoom, L };' }), c = window.__in;
  const f = game.fighters[0];
  f.V = f.W = f.joints(); f.V.head.y = 100; f.V.sh = { x: f.V.head.x, y: 113 };
  f.king = f.boss = true;
  near(c.headRoom(200, [f]), 200 / 119, 'standing');
  f.state = 'ko';
  near(c.headRoom(200, [f]), 200 / 110, 'knocked out');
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
