// The ring and the sparks of a strike come up on the side of the body that faces the striker, at the height of
// the blow (issue #1166), though the fist or foot has often gone through the body by the end of the step it lands in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const stub = new Proxy(function () {}, { get: () => stub, set: () => true, apply: () => stub });
const { window } = loadMain({
  search: '?count=2&mode=ffa', ctx: stub, random: mulberry32(1),
  globals: { performance: { now: () => 0 }, requestAnimationFrame: () => {}, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
  expose: 'window.__in = { struckAt, HIT_SHAPES, sparks, clonePose, GUARD };',
});
const game = window.__stickmanBrawl, { struckAt, HIT_SHAPES, sparks, clonePose, GUARD } = window.__in;
const X = 600;
const copy = J => Object.fromEntries(Object.entries(J).map(([k, p]) => [k, { x: p.x, y: p.y }]));

// Strike m thrown at a body gap away on the side way: where it landed (zone), the body's joints and the strike's
// points then, and the ring and the sparks it made; null when it did not land
function thrown(m, gap, way) {
  const [a, e] = game.fighters;
  // The target holds its guard, as in tests/reach-grid.mjs
  for (const [f, o] of [[a, { x: X, facing: way, target: e }], [e, { x: X + way * gap, facing: -way, target: a }]]) {
    f.setState('idle');
    Object.assign(f, { z: 50, alt: 0, va: 0, vx: 0, vz: 0, hp: 1e6, cool: 99, retarget: 99, evade: 0, dash: 0, subFrom: null, ...o });
  }
  e.setState('hit'); e.dur = 99; e.st = 1; e.pose = clonePose(GUARD);
  e.update = () => { e.W = e.joints(); };
  for (const f of [a, e]) { f.ease = f.drawn = null; f.W = f.joints(); }
  game.fx.length = sparks.length = game.shots.length = 0;
  let got = null;
  e.takeHit = function (by, move, zone, H, o) {
    const J = copy(this.W), n = game.fx.length, s = sparks.length, points = a.hitPoints(move).map(p => ({ x: p.x, y: p.y }));
    const r = Object.getPrototypeOf(this).takeHit.call(this, by, move, zone, H, o);
    got ??= { zone, J, points, ring: game.fx.slice(n).find(f => f.type === 'ring'), sparks: sparks.slice(s).map(p => ({ x: p.x, y: p.y })) };
    return r;
  };
  a.startMove(m, true);
  for (let i = 0; i < 200 && a.state === 'attack' && a.st <= m.wind + m.act && !got; i++) game.update(1 / 60, 0);
  delete e.takeHit; delete e.update;
  return got;
}

// How far past the middle of the zone, on the side that faces the striker, the point p is: the head's middle, or the
// nearest to the striker of the zone's bones that p is as high as
function past(p, { zone, J }, way) {
  let near = Infinity;
  for (const [, a, b = a, r] of HIT_SHAPES.filter(s => s[0] === zone)) {
    const A = J[a], B = J[b ?? a], y = Math.max(Math.min(A.y, B.y), Math.min(Math.max(A.y, B.y), p.y));
    if (Math.abs(p.y - y) > r + 1e-6) continue;
    near = Math.min(near, way * (A.x + (A.y === B.y ? 0 : (B.x - A.x) * (y - A.y) / (B.y - A.y))));
  }
  return way * p.x - near;
}

test('the ring and the sparks of every strike are on the side of the body that faces the striker (#1166)', () => {
  const bad = [];
  let through = 0;
  for (const m of game.MOVES.filter(o => !o.grab)) for (const way of [1, -1]) {
    // The nearest and the farthest distance it lands from
    const gaps = Array.from({ length: Math.ceil(m.range[1]) + 10 }, (_, d) => d + 1);
    for (const tries of [gaps, gaps.toReversed()]) {
      let got = null, gap;
      for (gap of tries) if ((got = thrown(m, gap, way))) break;
      assert.ok(got, m.id + ' never landed');
      const { ring, sparks: dots, points } = got, at = `${m.id} from ${way * gap}`;
      if (points.every(p => past(p, got, way) > 0.5)) through++;
      if (past(ring, got, way) > 0.5) bad.push(`${at}: the ring is ${past(ring, got, way).toFixed(1)} past the ${got.zone}`);
      if (!dots.length || dots.some(p => p.x !== ring.x || p.y !== ring.y)) bad.push(at + ': the sparks are not where the ring is');
      const ys = HIT_SHAPES.filter(s => s[0] === got.zone).flatMap(([, a, b, r]) => [a, b ?? a].flatMap(k => [got.J[k].y - r, got.J[k].y + r]));
      if (!points.some(p => Math.abs(ring.y - Math.max(Math.min(...ys), Math.min(Math.max(...ys), p.y))) < 1e-6)) bad.push(at + ': the ring is not at the height of the blow');
    }
  }
  assert.ok(through > 10, `only ${through} strikes went through the body: the test shows nothing`);
  assert.deepEqual(bad, []);
});

test('a blow shows where it is until it is past the near side of what it hits (#1166)', () => {
  const J = { head: { x: 100, y: 50 }, sh: { x: 100, y: 70 }, hip: { x: 100, y: 110 }, kF: { x: 90, y: 130 }, fF: { x: 90, y: 150 }, kB: { x: 112, y: 130 }, fB: { x: 112, y: 150 } };
  const at = (x, y, zone, dir) => { const p = struckAt({ x, y }, J, zone, dir); return [+p.x.toFixed(3), +p.y.toFixed(3)]; };
  const head = HIT_SHAPES[0][3];
  assert.deepEqual(at(80, 90, 'body', 1), [80, 90], 'short of the body');
  assert.deepEqual(at(125, 90, 'body', 1), [93, 90], 'through the body, from the left');
  assert.deepEqual(at(75, 90, 'body', -1), [107, 90], 'through the body, from the right');
  assert.deepEqual(at(130, 50, 'head', 1), [100 - head, 50], 'through the head');
  assert.deepEqual(at(130, 50 - head * 0.6, 'head', 1), [+(100 - head * 0.8).toFixed(3), +(50 - head * 0.6).toFixed(3)], 'high on the round of the head');
  assert.deepEqual(at(130, 90, 'head', 1), [100, 50 + head], 'under the head: at its nearest height');
  assert.deepEqual(at(130, 20, 'head', 1), [100, 50 - head], 'over the head: at its nearest height');
  assert.deepEqual(at(130, 115, 'body', 1), [95.101, 115], 'on the round of the hip');
  assert.deepEqual(at(130, 140, 'leg', 1), [85.5, 140], 'the leg nearer to the striker');
  assert.deepEqual(at(70, 140, 'leg', -1), [116.5, 140], 'and from the other side');
  J.sh.x = 120;
  assert.deepEqual(at(150, 90, 'body', 1), [103, 90], 'halfway up a leaning body');
});
