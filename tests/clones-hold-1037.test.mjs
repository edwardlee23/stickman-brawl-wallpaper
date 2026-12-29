// Shadow clones hold what their caster holds, faded with their bodies and mirrored as they are (issue #1037):
// with empty hands beside a caster with a hammer, they gave away which one is real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

const CLONES = [{ x: 200, alt: 0, fac: 1, a: 1 }, { x: 420, alt: 12, fac: -1, a: 0.6 }];
const mark = e => ['stroke', 'fill', 'arc'].includes(e.k);
const round = n => Math.round(n * 1000) / 1000;
// A fighter in the shadow clones' move. draw() renders a frame and returns what went on the screen and on
// the canvas each clone is drawn on, with where that is laid down
function load() {
  const canvas = logCanvas(), layers = [];
  const { game, window } = loadMain({
    canvas, stiff: true, properties: { headgear: { value: true } },
    document: { createElement: () => { const c = logCanvas(); layers.push(c); return c; } },
    expose: 'window.__items = ITEMS; window.__drawHeld = drawHeld; window.__inks = { wood: ink(WOOD), boomerang: ink(BOOMERANG_COL), bomb: BOMB_COL, rim: ink("#ffffff"), hammer: ink(HAMMER_COL) };',
  });
  const [f, g] = game.fighters;
  Object.assign(f, { x: 300, z: 60, move: { type: 'clones' }, md: { clones: CLONES } });
  g.invis = true;
  for (const o of game.fighters) { o.W = o.joints(); o.V = null; }
  const clear = () => { canvas.log.length = 0; for (const c of layers) c.log.length = 0; };
  return { f, ITEMS: window.__items, inks: window.__inks, canvas, layers,
    held() { clear(); window.__drawHeld(f); return canvas.log.filter(mark); },
    draw() {
      clear(); game.render();
      return { screen: canvas.log.filter(mark), own: layers.flatMap(c => c.log).filter(mark), laid: canvas.log.filter(e => e.k === 'drawImage') };
    } };
}
// What was drawn, with every point where place(x, y) puts it
const shapes = (log, place) => log.map(e => ({
  k: e.k, ...(e.k === 'stroke' && { col: e.strokeStyle, width: e.lineWidth, cap: e.lineCap }), ...(e.k === 'fill' && { col: e.fillStyle }),
  at: (e.k === 'arc' ? [[e.a[0], e.a[1]]] : e.path.flat()).map(([x, y]) => place(e.m[0] * x + e.m[4], e.m[3] * y + e.m[5]).map(round)),
}));

for (const [kind, hand] of [['staff', 3], ['boomerang'], ['bomb'], ['hammer', 2]]) {
  test('each clone holds the ' + kind + ' its caster holds, mirrored and faded as it is (#1037)', () => {
    const w = load(), { f } = w, bare = w.draw();
    f.held = { kind, n: hand };
    const now = w.held(), d = w.draw();
    assert.ok(now.length > 0, 'the caster holds nothing');
    // The caster's own is drawn as before, on the screen, over its body
    const n = now.length, on = l => JSON.stringify(shapes(l, (x, y) => [x, y]));
    assert.equal(d.screen.length, bare.screen.length + n);
    assert.ok(d.screen.some((e, i) => on(d.screen.slice(i, i + n)) === on(now)), "the caster's own is drawn another way");
    // No fade but the one its clone is laid down at
    assert.deepEqual(d.laid.map(e => e.globalAlpha), [0.5, 0.3]);
    const each = d.own.length / 2;
    assert.equal(d.own.length, bare.own.length + 2 * n);
    CLONES.forEach((c, i) => {
      const own = d.own.slice(each * (i + 1) - n, each * (i + 1)), [, , , , , dx, dy] = d.laid[i].a, k = now[0].m[0];
      assert.ok(own.every(e => e.globalAlpha === 1));
      const x0 = now[0].m[4], want = shapes(now, (x, y) => [((x - x0) / k - f.x) * c.fac * k + c.x * k + x0, y - c.alt * k]);
      assert.deepEqual(shapes(own, (x, y) => [x + dx, y + dy]), want, 'clone ' + i);
      // All of it on the canvas it is drawn on
      const [, , , wide, high] = d.laid[i].a;
      for (const s of shapes(own, (x, y) => [x, y])) for (const [x, y] of s.at) {
        const pad = (s.k === 'arc' ? 7.1 : (s.width ?? 0) / 2) * k;
        assert.ok(x >= pad && y >= pad && x <= wide - pad && y <= high - pad, kind + ' at ' + x + ', ' + y + ' of ' + wide + ' x ' + high);
      }
    });
  });
}

test('every kind of item is held in the hand but the heart (#1037)', () => {
  const { ITEMS } = load();
  assert.deepEqual(Object.keys(ITEMS).filter(k => !ITEMS[k].hold), ['heart']);
  assert.deepEqual(Object.keys(ITEMS).sort(), ['bomb', 'boomerang', 'hammer', 'heart', 'staff']);
});

test('each held item keeps its colors, lines and caps, whatever was drawn before it, and leaves none behind (#1037)', () => {
  const w = load(), { f, inks, canvas } = w, ctx = canvas.getContext('2d');
  const line = (col, width, cap = 'round') => ['stroke', col, width, cap, 1], looks = {
    staff: [line(inks.wood, 2.5)], boomerang: [line(inks.boomerang, 2.5)],
    bomb: [line(inks.wood, 1.6), ['fill', inks.bomb, 0], ['stroke', inks.rim, 1.2, 'round', 0]],
    hammer: [line(inks.wood, 2.5), line(inks.hammer, 9, 'butt')],
  };
  f.alpha = 0.4;
  for (const [kind, look] of Object.entries(looks)) {
    f.held = { kind, n: 2 };
    Object.assign(ctx, { globalAlpha: 0.9, lineWidth: 7, lineCap: 'square', fillStyle: '#123456', strokeStyle: '#123456' });
    ctx.beginPath(); ctx.moveTo(1, 2);
    const log = w.held().filter(e => e.k !== 'arc');
    // The last of each: how many lines its path has; an arc adds none
    assert.deepEqual(log.map(e => (e.k === 'fill' ? [e.k, e.fillStyle, e.path.length] : [e.k, e.strokeStyle, e.lineWidth, e.lineCap, e.path.length])), look, kind);
    assert.ok(log.every(e => e.globalAlpha === 0.4), kind);
    assert.deepEqual([ctx.globalAlpha, ctx.lineCap], [1, 'butt'], kind);
  }
});

test('a staff lies on the ground 36 long, a little askew (#1037)', () => {
  const { ITEMS, canvas } = load();
  canvas.log.length = 0;
  ITEMS.staff.draw(100, 50);
  assert.deepEqual(canvas.log.map(e => e.path), [[[[82, 53], [118, 47]]]]);
  // A hammer lying there leaves the round caps for the item drawn after it
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round'; ITEMS.hammer.draw(100, 50);
  assert.equal(ctx.lineCap, 'round');
});

test('what a clone holds leaves its canvas as it was (#1037)', () => {
  const w = load();
  w.f.held = { kind: 'staff', n: 3 };
  w.draw();
  assert.deepEqual(w.layers.map(c => [c.depth(), c.extra()]), [[0, 0]]);
});

test('what a clone holds is on its canvas in every pose of the arm (#1037)', () => {
  const w = load(), { f } = w, body = f.W;
  for (const [kind, n] of [['staff', 3], ['hammer', 2]]) for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, hF = { x: body.hip.x + 90 * Math.cos(a), y: body.hip.y - 20 + 90 * Math.sin(a) };
    f.W = { ...body, hF, eF: { x: hF.x - 17 * Math.cos(a), y: hF.y - 17 * Math.sin(a) } };
    f.held = { kind, n };
    const d = w.draw(), each = d.own.length / 2;
    // Nor is the canvas larger than it takes: 33 past the joints, to the whole pixel
    const xs = Object.values(f.W).map(p => p.x), scale = d.own[0].m[0];
    assert.ok(d.laid[0].a[3] <= (Math.max(...xs) - Math.min(...xs) + 66) * scale + 2, d.laid[0].a[3] + ' wide');
    d.own.forEach((e, j) => {
      const [, , , wide, high] = d.laid[Math.floor(j / each)].a, k = Math.abs(e.m[0]), pad = e.lineWidth / 2 * k;
      for (const [x, y] of e.path?.flat() ?? []) {
        const px = e.m[0] * x + e.m[4], py = e.m[3] * y + e.m[5];
        assert.ok(px >= pad && py >= pad && px <= wide - pad && py <= high - pad, kind + ', turn ' + i + ': ' + px + ', ' + py + ' of ' + wide + ' x ' + high);
      }
    });
  }
});
