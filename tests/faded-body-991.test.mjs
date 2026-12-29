// A body drawn at less than full opacity (knocked out, a shadow clone, in smoke) is one picture, as a
// living one is (issue #991): it is drawn whole, with its head gear, crown and horns, on a canvas of its
// own, and that is laid down once at the opacity. Drawn faded stroke by stroke, it was dark at every
// joint, and its neck showed in its head.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

const v = value => ({ value });
const INK = new Set(['stroke', 'fill']);
// Two fighters standing, drawn on a canvas that logs; draw(f) draws the first one alone and returns what
// went on the screen (ink: its strokes and fills, laid: the pictures laid down) and on the canvases of
// their own (own: the strokes and fills, own marks in log: the arcs too)
function load(properties = {}, glow = 0) {
  const canvas = logCanvas(), layers = [];
  const { game, window } = loadMain({
    canvas, stiff: true, properties: { headgear: v(true), ...properties },
    document: { createElement: () => { const c = logCanvas(); layers.push(c); return c; } },
    expose: (glow ? 'musicGlow = () => ' + glow + '; ' : '') + 'window.__draw = drawFighter; window.__blur = glowBlur; window.__worn = { crown: drawCrown, horns: drawHorns }; window.__gear = drawHeadgear; window.__skeleton = drawSkeleton;',
  });
  const [f, g] = game.fighters;
  Object.assign(f, { x: 300, z: 60 }); Object.assign(g, { x: 700, z: 60 });
  for (const o of game.fighters) o.W = o.joints();
  game.render();   // Sets the transform and the head's fill
  return { game, f, layers, blur: window.__blur, worn: window.__worn, gear: window.__gear, skeleton: window.__skeleton, draw() {
    canvas.log.length = 0; for (const c of layers) c.log.length = 0;
    window.__draw(f);
    return { ink: canvas.log.filter(e => INK.has(e.k)), laid: canvas.log.filter(e => e.k === 'drawImage'), own: layers.flatMap(c => c.log) };
  } };
}
// The strokes and fills without the shade that sets them apart from the living body's
const shapes = log => log.filter(e => INK.has(e.k)).map(e => [e.k, e.k === 'fill' ? e.fillStyle : e.strokeStyle, e.lineWidth, e.globalAlpha, e.path]);

for (const [id, gear] of ['headband', 'mask', 'cap', 'topknot'].entries()) {
  test('a knocked-out body is laid down once at half opacity, drawn as a living one, its ' + gear + ' too (#991)', () => {
    const w = load();
    w.f.id = id;
    const living = w.draw();
    assert.equal(living.laid.length, 0, 'a living body is drawn straight on the screen');
    w.f.state = 'ko';
    const ko = w.draw();
    assert.deepEqual(ko.ink, [], 'strokes laid over each other');
    assert.deepEqual(ko.laid.map(e => e.globalAlpha), [0.5]);
    assert.deepEqual(shapes(ko.own), shapes(living.ink));
  });
}

for (const [what, set] of [['crown', { king: true }], ['horns', { boss: true }]]) {
  test('a body fading in smoke is laid down once, its ' + what + ' too (#991)', () => {
    const w = load();
    const bare = shapes(w.draw().ink).length;
    Object.assign(w.f, set);
    const living = w.draw();
    assert.ok(living.ink.length > bare, 'no ' + what);
    w.f.alpha = 0.3;
    const faded = w.draw();
    assert.deepEqual(faded.ink, []);
    assert.deepEqual(faded.laid.map(e => e.globalAlpha), [0.3]);
    assert.deepEqual(shapes(faded.own), shapes(living.ink));
  });
}

// Each part of the crown and the horns: how many shapes, and the points each path starts from or goes through
for (const [what, shapes, points] of [['crown', 1, 7], ['horns', 2, 1]]) {
  test('drawing the ' + what + ' takes the opacity given, whatever was drawn before (#991)', () => {
    const w = load(), own = logCanvas(), g = own.getContext('2d');
    Object.assign(g, { globalAlpha: 0.9, lineWidth: 7, fillStyle: '#123456', strokeStyle: '#123456' });
    g.beginPath(); g.moveTo(1, 2); g.lineTo(3, 4);
    w.worn[what](w.f.W, 0.4, g);
    const ink = own.log.filter(e => INK.has(e.k));
    assert.deepEqual(ink.map(e => e.k), Array(shapes).fill(['fill', 'stroke']).flat());
    for (const e of ink) {
      assert.deepEqual([e.globalAlpha, e.lineWidth, e.path.length, e.path[0].length], [0.4, 1, 1, points]);
      assert.ok(e.fillStyle !== '#123456' && e.strokeStyle !== '#123456', 'drawn in the color left before');
    }
    assert.equal(g.globalAlpha, 1);
  });
}

// The points a drawing function goes through on a body, from the center of its head; an arc adds its center
// and radius, and a closed path ends in []
function pointsOf(draw, J) {
  const calls = [], { x, y } = J.head, put = (...a) => calls.push(a.map((n, i) => Math.round((n - (i === 2 && a.length === 3 ? 0 : i % 2 ? y : x)) * 1000) / 1000));
  const log = { moveTo: put, lineTo: put, quadraticCurveTo: put, arc: (cx, cy, r) => put(cx, cy, r), closePath: () => calls.push([]) };
  draw(new Proxy(log, { get: (_, k) => log[k] ?? (() => {}), set: () => true }));
  return calls;
}
const UPRIGHT = { head: { x: 100, y: 50 }, sh: { x: 100, y: 63 } };

test('the crown and the horns sit on the head, 1 past its circle (#991)', () => {
  const { worn } = load();
  assert.deepEqual(pointsOf(g => worn.crown(UPRIGHT, 1, g), UPRIGHT),
    [[-7, 0], [-7, -7], [-3.5, -3], [0, -8], [3.5, -3], [7, -7], [7, 0]].map(([a, b]) => [a, b - 9]).concat([[]]));
  assert.deepEqual(pointsOf(g => worn.horns(UPRIGHT, 1, g), UPRIGHT), [-1, 1].flatMap(s =>
    [[2.5 * s, -8.5], [8 * s, -10, 9 * s, -16], [13 * s, -8, 7 * s, -4.5], []]));
});

test('each head gear sits on the head, looking the way it does, its tails and knot waving (#991)', () => {
  const { f, gear } = load();
  f.time = Math.PI / 18;   // The top of the wave
  const want = [
    [[-8, -3.2], [8, -3.2], [-8, -3.2], [-15.2, -6], [-20.8, -3.6], [-8, -3.2], [-14.4, 2], [-19.2, 4.4]],
    [[0, -3.2], [8, -3.2], [0, 0.8], [8, 0.8], [-8, -1.6], [-13.6, -2.8]],
    [[-8, -2.4], [15.2, -2.4], [0, -8], [0, -10.4]],
    [[-1.6, -8], [-2.4, -10.4], [-2.8, -13.2, 2.8]],
  ];
  for (const [id, points] of want.entries()) {
    f.id = id;
    assert.deepEqual(pointsOf(g => gear(f, UPRIGHT, '#fff', 1, 1, g), UPRIGHT), points);
  }
  // In its own color and line, whatever was drawn before
  const own = logCanvas(), g = own.getContext('2d');
  Object.assign(g, { strokeStyle: '#123456', lineWidth: 7, lineCap: 'butt', lineJoin: 'miter' });
  gear(f, UPRIGHT, '#abcdef', 0.4, 1, g);
  for (const e of own.log.filter(e => e.k === 'stroke')) assert.deepEqual([e.strokeStyle, e.lineWidth, e.lineCap, e.lineJoin, e.globalAlpha], ['#abcdef', 2, 'round', 'round', 0.4]);
});

test('a body is drawn in round lines, each limb thinner past its elbow or knee (#991)', () => {
  const { f, skeleton } = load(), J = f.W, own = logCanvas(), g = own.getContext('2d');
  Object.assign(g, { lineCap: 'butt', lineJoin: 'miter' });
  skeleton(J, '#abcdef', 0.5, 10, true, g);
  const strokes = own.log.filter(e => e.k === 'stroke'), at = (...ks) => [ks.map(k => [J[k].x, J[k].y])];
  assert.deepEqual(strokes.map(e => [e.path, Math.round(e.lineWidth * 1e6) / 1e6, e.globalAlpha]), [
    [at('hip', 'sh', 'head'), 10, 0.5], [[], 10, 0.5],
    [at('hip', 'kF'), 9, 0.5], [at('kF', 'fF'), 7.2, 0.5], [at('sh', 'eF'), 9, 0.5], [at('eF', 'hF'), 7.2, 0.5],
  ]);
  for (const e of strokes) assert.deepEqual([e.strokeStyle, e.lineCap, e.lineJoin], ['#abcdef', 'round', 'round']);
  // The back limbs, fainter, are one fill under it all (see-through-joints-1033.test.mjs)
  const [back, fill] = own.log.flatMap((e, i) => (e.k === 'fill' ? [i] : []));
  assert.deepEqual([own.log[back].fillStyle, own.log[back].globalAlpha], ['#abcdef', 0.275]);
  assert.ok(back < own.log.indexOf(strokes[0]), 'the back limbs are not under the torso');
  assert.deepEqual(own.log.slice(back).filter(e => e.k === 'arc').map(e => e.a), [[J.head.x, J.head.y, 8, 0, Math.PI * 2]]);
  assert.ok(fill > own.log.indexOf(strokes[0]) && fill < own.log.indexOf(strokes[1]), 'the head is filled over the neck and under its circle');
});

test('each shadow clone is laid down once, faded as it is, with its head gear (#991)', () => {
  const w = load(), one = w.draw().ink.length;
  Object.assign(w.f, { move: { type: 'clones' }, md: { clones: [{ x: 200, alt: 0, fac: 1, a: 1 }, { x: 420, alt: 0, fac: -1, a: 0.6 }] } });
  const d = w.draw();
  assert.deepEqual(d.laid.map(e => e.globalAlpha), [0.5, 0.3]);
  assert.equal(d.ink.length, one, 'only the caster is drawn on the screen');
  assert.equal(d.own.filter(e => INK.has(e.k)).length, 2 * one);
  // The torso, the widest line of a body, is a little thinner than the caster's 3.2
  assert.equal(Math.max(...d.own.filter(e => e.k === 'stroke').map(e => e.lineWidth)), 3);
  assert.ok(d.own.filter(e => INK.has(e.k)).every(e => e.globalAlpha === 1 || e.globalAlpha === 0.55));
});

test('the canvas of a faded body has the size laid down from it, one body after another (#1022)', () => {
  const w = load(), { f } = w, body = f.W, sizes = [];
  f.alpha = 0.5;
  const low = Math.max(...Object.values(body).map(p => p.y)), right = Math.max(...Object.values(body).map(p => p.x));
  // The second body is wider alone and the third taller alone: each side has to follow by itself. The
  // last is the first again, smaller than the one before it
  const wider = { ...body, hF: { x: right + 40, y: body.hF.y } }, taller = { ...wider, fF: { x: body.fF.x, y: low + 40 } };
  for (const J of [body, wider, taller, body]) {
    f.W = J;
    const { own, laid } = w.draw();
    assert.equal(laid.length, 1);
    const [canvas, sx, sy, sw, sh, , , dw, dh] = laid[0].a;
    assert.deepEqual([sx, sy, sw, sh], [0, 0, canvas.width, canvas.height], 'not the whole canvas is laid down');
    assert.deepEqual([dw, dh], [sw, sh], 'it is laid down stretched');
    const { m } = own.find(e => e.k === 'stroke');
    for (const [k, p] of Object.entries(J)) {
      const x = p.x * m[0] + m[4], y = p.y * m[3] + m[5];
      assert.ok(x >= 0 && x <= canvas.width && y >= 0 && y <= canvas.height, k + ' at ' + x + ', ' + y + ' of ' + canvas.width + ' x ' + canvas.height);
    }
    sizes.push([canvas.width, canvas.height]);
  }
  const [first, second, third, last] = sizes;
  assert.ok(second[0] > first[0] && second[1] === first[1], 'the second body is not wider alone');
  assert.ok(third[0] === second[0] && third[1] > second[1], 'the third body is not taller alone');
  assert.deepEqual(last, first);
});

for (const glow of [0, 1]) test('nothing of a faded body is cut off, whatever it wears and however it stands, ' + (glow ? 'with' : 'without') + ' the glow of the music (#991)', () => {
  const w = load({}, glow), { f } = w;
  // Canvas blur of b device pixels reaches under 0.9 b + 2
  const spread = glow && w.blur(10) * 0.9 + 2;
  for (const boss of [false, true]) for (let id = 0; id < 4; id++) for (let i = 0; i < 24; i++) {
    Object.assign(f, { id, boss, king: !boss, alpha: 0.5, rot: i * Math.PI / 12, time: i, facing: i % 2 ? 1 : -1, gear: undefined, face: null });
    f.W = f.joints();
    const { own, laid: [e] } = w.draw(), [, , , wide, high] = e.a;
    assert.ok(own.length, 'nothing drawn');
    // Nor is its canvas larger than it needs: 25 past the joints, 15 more with the glow, to the whole pixel
    const xs = Object.values(f.W).map(p => p.x), k = own.at(-1).m[0];
    assert.ok(wide <= (Math.max(...xs) - Math.min(...xs) + 2 * (25 + 15 * glow)) * k + 2, wide + ' wide');
    for (const o of own) {
      const pts = o.k === 'arc' ? [[o.a[0] - o.a[2], o.a[1] - o.a[2]], [o.a[0] + o.a[2], o.a[1] + o.a[2]]] : INK.has(o.k) ? o.path.flat() : [];
      const pad = o.lineWidth / 2 * o.m[0] + spread;
      for (const [x, y] of pts) {
        const px = x * o.m[0] + o.m[4], py = y * o.m[3] + o.m[5];
        assert.ok(px - pad >= 0 && px + pad <= wide && py - pad >= 0 && py + pad <= high, 'gear ' + id + ', turn ' + i + ': ' + px + ', ' + py + ' of ' + wide + ' x ' + high);
      }
    }
  }
});
