// The knockout replay runs at half speed, so every second frame falls between two recorded steps.
// It draws all that moves on the way between the two, as it draws the fighters: the weather, shots,
// sparks, items, effects, and a drifting ledge with what is on it (issue #825). So are the shadow
// clones, a thrown body's shadow and a beam, and in the live fight the effects too (issue #851)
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

// ---------- #851 ----------
// The live fight, or a replay of it, at one drawn frame: what the clones, the throw's shadow, the
// beam, the chips and the rings are drawn from
function loadRest(seed = 1, more = {}) {
  const { game, window } = loadMain({
    seed, search: '?count=2&mode=ffa', properties: { knockoutreplay: v(true), platforms: v(false), ...more },
    expose: `window.__in = { replay, recordReplay, renderReplay, takeBefore, renderBetween, addFx, debris, fx, shots, sparks, spawnItem };
      const plain = o => JSON.parse(JSON.stringify(o));
      window.__look = () => plain({ fx, sparks, items: items.map(({ of, ...it }) => it), shots: shots.map(({ owner, m, ...s }) => s), fighters: fighters.map(f => ({ x: f.x, st: f.st, time: f.time, th: f.th && { hx: f.th.hx, hy: f.th.hy },
        md: f.md && { O: f.md.O, E: f.md.E, w: f.md.w, clones: f.md.clones } })) });
      drawScene = () => { window.__drawn = window.__look(); };`,
  });
  const I = window.__in, [a, b] = game.fighters;
  Object.assign(a, { x: 400, z: 60, alt: 0, facing: 1, cool: 99 });
  Object.assign(b, { x: 560, z: 60, alt: 0, facing: -1, state: 'hit', st: 0, dur: 99, cool: 99, hp: 1000 });
  // Each step is recorded, and kept as takeBefore() leaves it for the live frame
  const step = () => { I.takeBefore(); game.update(DT); for (const f of game.fighters) f.V1 = f.V; I.recordReplay(); return window.__look(); };
  // The frame u of the way through the last step: drawn live, and in the replay
  const live = u => { I.renderBetween(u); return window.__drawn; };
  const replayed = u => { I.replay.pos = I.replay.buf.length - 2 + u; I.renderReplay(); return window.__drawn; };
  return { game, I, a, b, step, draws: { live, replay: replayed }, look: window.__look };
}
// Steps until ready(), then once more; checks what get() reads of each frame drawn in that step
// against the way from its start to its end, and that drawing left the fight as it stood
function glides(w, ready, get, what) {
  let A, n = 0;
  do { A = w.step(); assert.ok(++n < 200, what + ' never came'); } while (!ready());
  const B = w.step(), from = get(A), to = get(B);
  assert.ok(from.some((x, i) => Math.abs(x - to[i]) > 0.01), what + ' stood still');
  for (const [how, draw] of Object.entries(w.draws)) for (const u of [0.25, 0.5]) {
    const got = get(draw(u));
    from.forEach((x, i) => near(got[i], mid(x, to[i], u), what + ' ' + i + ', ' + how));
  }
  assert.deepEqual(w.look(), B, 'drawing changed the fight');
}
const start = (w, list, id) => { w.a.target = w.b; w.a.startMove(list.find(m => m.id === id)); };

test('shadow clones are drawn on the way between steps, live and in the replay (#851)', () => {
  const w = loadRest();
  start(w, w.game.NINJA, 'clones');
  glides(w, () => w.a.md?.ph === 'rush' && w.a.md.clones[1].alt > 1, s => s.fighters[0].md.clones.flatMap(c => [c.x, c.alt]), 'a clone');
});

test('a clone turning round is drawn on the way between steps, live and in the replay (#851, #883)', () => {
  const w = loadRest();
  start(w, w.game.NINJA, 'clones');
  glides(w, () => w.a.md?.clones && w.a.md.clones[0].fac < 1, s => [s.fighters[0].md.clones[0].fac], 'a turning clone');
});

test('the ball of a charging fireball or beam grows and pulses on the way between steps, live and in the replay (#900)', () => {
  for (const [list, id] of [['MAGIC', 'fireball'], ['SUPER', 'beam']]) {
    const w = loadRest();
    start(w, w.game[list], id);
    glides(w, () => w.a.md?.ph === 'charge' && w.a.st > 0.1, s => [s.fighters[0].st, s.fighters[0].time], id);
  }
});

test("a thrown body's shadow is drawn on the way between steps, live and in the replay (#851)", () => {
  const w = loadRest();
  w.b.x = 425;
  w.step();
  w.a.move = w.game.MOVES.find(m => m.id === 'seoinage');
  w.a.applyGrab(w.b);
  glides(w, () => w.b.state === 'thrown' && w.b.st > 0.2, s => [s.fighters[1].th.hx, s.fighters[1].th.hy], 'the throw');
});

test('a beam is drawn on the way between steps, live and in the replay (#851)', () => {
  const w = loadRest();
  start(w, w.game.SUPER, 'beam');
  glides(w, () => w.a.md?.ph === 'fire' && w.a.md.w > 0, s => { const { O, E, w: wide } = s.fighters[0].md; return [O.x, O.y, E.x, E.y, wide]; }, 'the beam');
});

test('chips and rings are drawn on the way between steps, live and in the replay (#851)', () => {
  const w = loadRest();
  w.I.debris(300, 60, 4, 0, 400);
  w.I.addFx({ type: 'ring', x: 90, y: 90, r0: 3, r1: 30, dur: 1, w: 2 });
  glides(w, () => true, s => s.fx.map(o => o.t), 'an effect');
});

test('the spin of a star and of a boomerang is drawn on the way between steps, live and in the replay (#866)', () => {
  const w = loadRest(), out = { y: 60, z: 5, owner: w.a, m: {}, col: '#fff', vy: 0 };
  w.I.shots.push({ ...out, kind: 'star', x: 90, vx: 300, life: 3 }, { ...out, kind: 'boomerang', x: 200, vx: 300, v0x: 300, v0y: 0, life: 2.6, age: 0 });
  // A star turns by its life, a boomerang by its age (drawShot)
  glides(w, () => true, s => [s.shots[0].life, s.shots[1].age, s.shots[0].x, s.shots[1].x], 'the spin');
});

test('sparks and falling items are drawn on the way between steps, live and in the replay (#889)', () => {
  const w = loadRest(1, { items: v(true) });
  w.I.sparks.push({ x: 200, y: 50, vx: 90, vy: -40, life: 1, col: '#fff' });
  w.I.spawnItem('heart', 250, 10);
  glides(w, () => true, s => [s.sparks[0].x, s.sparks[0].y, s.sparks[0].life], 'a spark');
  glides(w, () => true, s => [s.items[0].alt, s.items[0].t], 'a falling heart');
});

test('live, an effect made in the step or one that jumped is drawn as it is, and a carried crack and chip go on the way (#851)', () => {
  const w = loadRest(), { I } = w, [ring, crack, chips, far] = ['ring', 'crack', 'debris', 'ring'].map(type => I.addFx({ type, x: 100, y: 50, dur: 1 }));
  crack.lines = [[[100, 50], [110, 60]]]; chips.bits = [{ vx: 5, dx: 1, dy: 0 }];
  I.takeBefore();
  const lines = crack.lines = [[[104, 50], [114, 60]]], bits = chips.bits = [{ vx: 5, dx: 5, dy: 0 }];
  ring.x = 104; far.x = 300;
  I.addFx({ type: 'ring', x: 7, y: 8, dur: 1 }).t = DT;
  const [r, c, d, f, born] = w.draws.live(0.5).fx;
  assert.deepEqual([r.x, c.lines[0][0][0], c.lines[0][1][1], d.bits[0].dx], [102, 102, 60, 3]);
  assert.equal(f.x, 300, 'the one that jumped');
  assert.deepEqual([born.x, born.t], [7, DT], 'the new one');
  assert.equal(crack.lines, lines, "the crack's lines were not put back");
  assert.equal(chips.bits, bits, 'the chips were not put back');
});
