// The knockout replay runs at half speed, so every second frame falls between two recorded steps.
// It draws all that moves on the way between the two, as it draws the fighters: the weather, shots,
// sparks, items, effects, and a drifting ledge with what is on it (issue #825)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const v = value => ({ value });
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, what + ': ' + a + ', expected ' + b);
const mid = (a, b, u = 0.5) => a + (b - a) * u;

// A fight whose drawing is replaced by a copy of what drawScene() would draw
function load(seed = 1) {
  const { game, window } = loadMain({
    seed, search: '?count=2&mode=ffa',
    properties: { knockoutreplay: v(true), weather: v('rain'), platforms: v(true), movingplatforms: v(true), items: v(true) },
    expose: `window.__in = { replay, recordReplay, renderReplay, spawnItem, addProp, crack, debris, spawnSparks, addFx, shots, sparks, fx, items, props,
      get wt() { return weatherT; }, ledges };
      const copy = list => list.map(o => ({ ...o }));
      window.__look = () => ({ wt: weatherT, shots: copy(shots), sparks: copy(sparks), fx: copy(fx), items: copy(items), props: copy(props),
        ledges: copy(ledges()), fighters: fighters.map(f => ({ id: f.id, x: f.x, z: f.z, alt: f.alt, hip: { ...(f.V || f.W).hip } })) });
      drawScene = () => { window.__drawn = window.__look(); };`,
  });
  const I = window.__in;
  // Out of the way and out of the fight
  for (const f of game.fighters) Object.assign(f, { hp: 1e6, cool: 999, retarget: 999, state: 'hit', st: 0, dur: 999 });
  // Steps the fight and records it; what each step left is what the replay should draw on it
  const seen = [];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { game.update(DT); I.recordReplay(); seen.push(window.__look()); } };
  const drawn = pos => { I.replay.pos = pos; I.renderReplay(); return window.__drawn; };
  return { game, I, seen, step, drawn, look: window.__look };
}
const shot = (tag, f, x, more) => ({ tag, x, y: 60, vx: 300, vy: 12, z: 5, owner: f, m: {}, life: 3, col: '#fff', kind: 'ice', ...more });
const tagged = (list, tag) => list.find(o => o.tag === tag);

test('between two records the weather, shots, sparks, items and effects are drawn on the way (#825)', () => {
  const { game, I, seen, step, drawn, look } = load();
  const [a] = game.fighters;
  I.shots.push(shot('one', a, 100), shot('two', a, 300, { vx: -240 }));
  I.sparks.push({ tag: 'spark', x: 200, y: 50, vx: 90, vy: -40, life: 1, col: '#fff' });
  Object.assign(I.spawnItem('heart', 250, 10), { tag: 'item' });
  Object.assign(I.addFx({ type: 'ring', x: 90, y: 90, r0: 3, r1: 30, dur: 1, w: 2 }), { tag: 'ring' });
  step(3);
  const live = look();
  for (const u of [0.25, 0.5]) {
    const [A, B] = [seen[1], seen[2]], d = drawn(1 + u);
    near(d.wt, mid(A.wt, B.wt, u), 'the weather');
    for (const [list, tag, keys] of [['shots', 'one', ['x', 'y', 'life']], ['shots', 'two', ['x', 'y']], ['sparks', 'spark', ['x', 'y', 'vy', 'life']],
      ['items', 'item', ['x', 'alt', 't']], ['fx', 'ring', ['t']]]) {
      for (const k of keys) near(tagged(d[list], tag)[k], mid(tagged(A[list], tag)[k], tagged(B[list], tag)[k], u), list + ' ' + tag + "'s " + k);
    }
    assert.notEqual(tagged(A.shots, 'one').x, tagged(B.shots, 'one').x);
    assert.notEqual(tagged(A.items, 'item').alt, tagged(B.items, 'item').alt);
  }
  // On a record it draws the record, and drawing leaves the fight as it stood
  assert.equal(drawn(1).wt, seen[1].wt);
  assert.equal(tagged(drawn(2).sparks, 'spark').x, tagged(seen[2].sparks, 'spark').x);
  assert.equal(JSON.stringify([look().wt, look().sparks, look().ledges]), JSON.stringify([live.wt, live.sparks, live.ledges]));
});

test('what starts, ends or jumps between two records is drawn as it is, and the rest keep their own way (#825)', () => {
  const { game, I, seen, step, drawn } = load();
  const [a] = game.fighters;
  I.shots.push(shot('ends', a, 100), shot('stays', a, 300), shot('jumps', a, 500));
  step(2);
  tagged(I.shots, 'ends').life = 0;
  tagged(I.shots, 'jumps').x += 200;
  step();
  I.shots.push(shot('starts', a, 20));
  step();
  const d = drawn(1.5);
  assert.equal(tagged(d.shots, 'ends').x, tagged(seen[1].shots, 'ends').x);
  assert.equal(tagged(d.shots, 'jumps').x, tagged(seen[1].shots, 'jumps').x);
  // The one before it in the list went, so its place in the list changed
  near(tagged(d.shots, 'stays').x, mid(tagged(seen[1].shots, 'stays').x, tagged(seen[2].shots, 'stays').x), 'the shot that stays');
  assert.equal(tagged(drawn(2.5).shots, 'starts'), undefined);
});

test('a drifting ledge is drawn on the way with what is on it (#825)', () => {
  const axes = new Set();
  for (let seed = 1; seed <= 12 && axes.size < 2; seed++) {
    const { game, I, seen, step, drawn } = load(seed);
    step();
    for (const p of I.ledges().filter(p => p.drift)) {
      const k = I.ledges().indexOf(p), [f] = game.fighters, x = (p.x0 + p.x1) / 2, z = 10;
      if (axes.has(p.drift.axis)) continue;
      axes.add(p.drift.axis);
      const alt = game.groundY(z) - p.y;
      Object.assign(f, { x, z, alt, va: 0, vx: 0, vz: 0 });
      Object.assign(I.spawnItem('heart', x + 20, z, alt), { tag: 'item', rest: true });
      I.addProp('crate', p, k, x - 25, 25);
      I.crack(x, p.y, 'ground', 20);
      I.addFx({ type: 'debris', x, y: p.y, bits: [{ vx: 0, vy: 0, tl: 0, s: 2, spin: 0 }], dur: 5 });
      step(30);
      const n = seen.length - 2, A = seen[n], B = seen[n + 1], d = drawn(n + 0.5), L = d.ledges[k];
      for (const key of ['x0', 'x1', 'y']) near(L[key], mid(A.ledges[k][key], B.ledges[k][key]), 'the ledge\'s ' + key);
      assert.ok(Math.hypot(B.ledges[k].x0 - A.ledges[k].x0, B.ledges[k].y - A.ledges[k].y) > 0.01, 'the ledge stood still');
      // Each keeps its place on the ledge: as far from its end and its top as on the records around it
      const on = s => {
        const q = s.ledges[k], b = s.fighters[0], it = tagged(s.items, 'item'), pr = s.props.at(-1);
        const cr = s.fx.findLast(o => o.type === 'crack'), de = s.fx.findLast(o => o.type === 'debris'), bit = de.bits[0];
        return { body: [b.x - q.x0, game.groundY(b.z) - b.alt - q.y], item: [it.x - q.x0, game.groundY(it.z) - it.alt - q.y], prop: [pr.x - q.x0, pr.y - q.y],
          crack: [cr.x - q.x0, cr.y - q.y], line: [cr.lines[0][1][0] - q.x0, cr.lines[0][1][1] - q.y], chip: [de.x + (bit.dx || 0) - q.x0, de.y + (bit.dy || 0) - q.y] };
      };
      const was = on(A), now = on(d);
      for (const what in was) for (const i of [0, 1]) near(now[what][i], was[what][i], seed + ' ' + p.drift.axis + ': the ' + what + ' on the ledge');
      break;
    }
  }
  assert.equal(axes.size, 2, 'no ledge drifted on ' + ['x', 'y'].filter(a => !axes.has(a)));
});
