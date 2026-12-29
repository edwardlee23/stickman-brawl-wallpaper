// A see-through line has one tone where its parts meet (issue #1033): a back arm or leg at its elbow or
// knee, on a standing and on a faded body, and an afterimage at every joint, whose head is an empty
// circle: no neck and no arm in it, and what is behind it shows through. The canvas here keeps the
// shapes laid on it, so a test asks how much ink a point shows, however the shapes were drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const v = value => ({ value });
const TURN = Math.PI * 2, ARC = 48;   // An arc is this many straight lines to a full turn
// How far point p is from the line from a to b
function gap(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
// Whether p is inside the lines of a path by the nonzero rule, each closed as fill() closes it
const inside = (p, lines) => 0 !== lines.reduce((n, l) => l.reduce((n, a, i) => {
  const b = l[(i + 1) % l.length], side = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
  return n + (a[1] <= p[1] && b[1] > p[1] && side > 0 ? 1 : a[1] > p[1] && b[1] <= p[1] && side < 0 ? -1 : 0);
}, n), 0);

// A canvas whose at(x, y) is [ink, cover] of a point: how much of the color it shows, and how much of
// what was there before is hidden. Lines have round ends, as every line of a body has.
function inkCanvas(ink) {
  let laid = [], path = [], st = { globalAlpha: 1, globalCompositeOperation: 'source-over', shadowBlur: 0, m: [1, 1, 0, 0] };
  const stack = [], glows = [], sizes = [], dev = (x, y) => [x * st.m[0] + st.m[2], y * st.m[1] + st.m[3]];
  const lay = (hit, col) => { if (st.shadowBlur) glows.push(st.globalCompositeOperation); laid.push({ hit, tone: col === ink ? 1 : 0, alpha: st.globalAlpha, out: st.globalCompositeOperation === 'destination-out' }); };
  const api = {
    save() { stack.push({ ...st }); }, restore() { st = stack.pop(); },
    setTransform(a, b, c, d, e, f) { st.m = [a, d, e, f]; }, getTransform: () => ({ a: st.m[0], b: 0, c: 0, d: st.m[1], e: st.m[2], f: st.m[3] }),
    clearRect() { laid = []; },
    beginPath() { path = []; }, moveTo(x, y) { path.push([dev(x, y)]); },
    lineTo(x, y) { if (path.length) path.at(-1).push(dev(x, y)); else api.moveTo(x, y); },
    closePath() { const l = path.at(-1); l.push(l[0]); path.push([l[0]]); },
    arc(x, y, r, from, to) { const n = Math.ceil(Math.abs(to - from) / TURN * ARC); for (let i = 0; i <= n; i++) { const t = from + (to - from) * i / n; api.lineTo(x + r * Math.cos(t), y + r * Math.sin(t)); } },
    stroke() { const p = path, half = st.lineWidth * st.m[0] / 2; lay(q => p.some(l => l.some((b, i) => i && gap(q, l[i - 1], b) <= half)), st.strokeStyle); },
    fill() { const p = path; lay(q => inside(q, p), st.fillStyle); },
    drawImage(c, sx, sy, sw, sh, x, y) {
      const image = c.copy(), within = q => q[0] >= x && q[1] >= y && q[0] < x + sw && q[1] < y + sh;
      sizes.push([sw, sh]); laid.push({ image: q => (within(q) ? image([q[0] - x, q[1] - y]) : [0, 0]), alpha: st.globalAlpha });
    },
  };
  const at = laid => q => laid.reduce(([tone, cover], e) => {
    const [t, a] = e.image ? e.image(q) : e.hit(q) ? [e.tone, 1] : [0, 0], s = a * e.alpha;
    return e.out ? [tone * (1 - s), cover * (1 - s)] : [tone * (1 - s) + t * e.alpha, cover * (1 - s) + s];
  }, [0, 0]);
  const ctx = new Proxy(api, { get: (_, k) => api[k] ?? st[k] ?? (() => ({ addColorStop() {} })), set: (_, k, x) => { st[k] = x; return true; } });
  return { width: 0, height: 0, style: {}, glows, sizes, getContext: () => ctx, copy: () => at(laid), clear: api.clearRect, at: (x, y) => at(laid)(dev(x, y)) };
}

// Two bodies whose limbs cross nowhere but at the hip and the shoulders; the second is head down, with its
// back arm across its head
const APART = { head: { x: 300, y: 200 }, sh: { x: 300, y: 215 }, hip: { x: 300, y: 250 },
  eB: { x: 280, y: 225 }, hB: { x: 270, y: 205 }, eF: { x: 320, y: 225 }, hF: { x: 332, y: 208 },
  kB: { x: 280, y: 268 }, fB: { x: 262, y: 290 }, kF: { x: 320, y: 268 }, fF: { x: 325, y: 295 } };
const ACROSS = { ...APART, eB: { x: 285, y: 200 }, hB: { x: 315, y: 197 } };
// What drawFighter alone puts on the screen of the first fighter, with these fields and joints
function draw(fields, J, glow = 0) {
  const canvas = inkCanvas('#ffffff'), layers = [];
  const { game, window } = loadMain({
    canvas, stiff: true, properties: { colorful: v(false), linecolor: v('1 1 1'), headgear: v(false) },
    document: { createElement: () => { const c = inkCanvas('#ffffff'); layers.push(c); return c; } },
    expose: 'musicGlow = () => ' + glow + '; colorOf = () => "#ffffff"; window.__draw = drawFighter;',
  });
  const f = game.fighters[0];
  Object.assign(f, { W: J, V: null }, fields);
  game.render(); canvas.clear();
  for (const c of [canvas, ...layers]) c.glows.length = 0;
  window.__draw(f);
  return { at: canvas.at, sizes: canvas.sizes.slice(-(fields.trail?.length ?? 0)), scale: canvas.getContext().getTransform().a, glows: [canvas, ...layers].flatMap(c => c.glows) };
}
const near = (a, b) => Math.abs(a - b) < 1e-9;
// The points along a line from a to b, its ends too
const along = (a, b, n = 20) => Array.from({ length: n + 1 }, (_, i) => [a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n]);
// The points of a limb from where it leaves the torso, past half the torso's line
const limb = (J, a, b, c) => [...along(J[a], J[b]).filter(p => Math.abs(p[0] - J[a].x) > 2.5), ...along(J[b], J[c])];
const round = n => Math.round(n * 1e6) / 1e6;
const tones = (w, points) => [...new Set(points.map(p => round(w.at(...p)[0])))];

const BACK = [['arm', 'sh', 'eB', 'hB'], ['leg', 'hip', 'kB', 'fB']], FRONT = [['arm', 'sh', 'eF', 'hF'], ['leg', 'hip', 'kF', 'fF']];
for (const [body, fields, alpha] of [['standing', {}, 1], ['knocked-out', { state: 'ko' }, 0.5], ['vanishing', { alpha: 0.4 }, 0.4]]) {
  test('each back limb of a ' + body + ' body has one tone, its knee and elbow too (#1033)', () => {
    const w = draw(fields, APART);
    for (const [name, ...ks] of BACK) assert.deepEqual(tones(w, limb(APART, ...ks)), [round(0.55 * alpha)], name);
    for (const [name, ...ks] of FRONT) assert.deepEqual(tones(w, limb(APART, ...ks)), [alpha], name);
  });
}

test('a back limb is as wide as the front one: 0.9 of the torso to the knee, 0.72 past it, its ends round (#1033)', () => {
  const w = draw({}, APART);
  // Half the width of the ink across the middle of a part, and how far it goes past its end
  const reach = (p, dx, dy) => { let r = 0; while (w.at(p[0] + dx * (r + 0.01), p[1] + dy * (r + 0.01))[0] > 0) r += 0.01; return r; };
  for (const ks of [...BACK, ...FRONT].map(l => l.slice(1))) for (const [i, wide] of [[0, 0.9], [1, 0.72]]) {
    const a = APART[ks[i]], b = APART[ks[i + 1]], d = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
    const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2], half = 3.2 * wide / 2;
    for (const s of [-1, 1]) assert.ok(Math.abs(reach(mid, -uy * s, ux * s) - half) < 0.03, ks[i] + ' to ' + ks[i + 1] + ' is ' + reach(mid, -uy * s, ux * s) + ' to a side, not ' + half);
    if (i) assert.ok(Math.abs(reach([b.x, b.y], ux, uy) - half) < 0.03, ks[2] + ' does not end round');
  }
});

// The body itself stands far from the images
const FAR = Object.fromEntries(Object.entries(APART).map(([k, p]) => [k, { x: p.x + 400, y: p.y }]));
const image = (J, life = 1, fields = {}, glow = 0) => draw({ trail: [{ p: J, life }], ...fields }, FAR, glow);

for (const [life, alpha] of [[1, 1], [0.5, 1], [1, 0.5]]) test('an afterimage has one tone at every joint, at life ' + life + ' of a body at ' + alpha + ' (#1033)', () => {
  const w = image(APART, life, { alpha }), a = 0.3 * life * alpha;
  assert.deepEqual(tones(w, along(APART.hip, APART.sh)), [a], 'torso, hip and shoulder');
  for (const [name, ...ks] of FRONT) assert.deepEqual(tones(w, limb(APART, ...ks)), [a], 'front ' + name);
  for (const [name, ...ks] of BACK) assert.deepEqual(tones(w, limb(APART, ...ks)), [round(0.55 * a)], 'back ' + name);
  // The head's circle, over the neck too
  assert.deepEqual(tones(w, Array.from({ length: 24 }, (_, i) => [300 + 8 * Math.cos(i * TURN / 24), 200 + 8 * Math.sin(i * TURN / 24)])), [a], 'head');
});

test('the head of an afterimage is empty, and hides nothing behind it (#1033)', () => {
  for (const [what, J] of [['neck', APART], ['back arm', ACROSS]]) {
    const w = image(J);
    for (const r of [0, 3, 6]) for (let i = 0; i < 12; i++) {
      const p = [300 + r * Math.cos(i * TURN / 12), 200 + r * Math.sin(i * TURN / 12)];
      assert.deepEqual(w.at(...p), [0, 0], 'the ' + what + ' shows in the head at ' + p);
    }
  }
  // The fighter's own head stays filled: the backdrop does not show through it
  assert.ok(near(image(APART).at(700, 200)[1], 1));
});

test("nothing of a boss's afterimage is cut off, and its canvas is no larger than it needs (#1033)", () => {
  // The circle of the head reaches past every joint: up, and with the body lying down to a side
  const LYING = Object.fromEntries(Object.entries(APART).map(([k, p]) => [k, { x: 100 + p.y, y: 500 - p.x }]));
  for (const J of [APART, LYING]) for (const glow of [0, 1]) {
    const w = image(J, 1, { boss: true }, glow), r = 8 + 1.8 - 0.05, { head } = J;
    assert.deepEqual(tones(w, Array.from({ length: 24 }, (_, i) => [head.x + r * Math.cos(i * TURN / 24), head.y + r * Math.sin(i * TURN / 24)])), [0.3]);
    assert.deepEqual(w.at(head.x, head.y - r - 0.1)[0], 0, 'its lines are over 2 wide, 1.8 times that on a boss');
    // 12 past the joints, 15 more with the glow, to the whole pixel
    const xs = Object.values(J).map(p => p.x), ys = Object.values(J).map(p => p.y), [[wide, high]] = w.sizes;
    for (const [size, at] of [[wide, xs], [high, ys]]) assert.ok(size <= (Math.max(...at) - Math.min(...at) + 2 * (12 + 15 * glow)) * w.scale + 2, size + ' of canvas');
  }
});

test('two afterimages over each other are each see-through (#1033)', () => {
  const w = draw({ trail: [{ p: APART, life: 1 }, { p: APART, life: 1 }] }, FAR);
  assert.ok(near(w.at(300, 235)[0], 0.3 + 0.7 * 0.3));
});

test('an afterimage glows with the music, and its glow rubs out none of it (#1033)', () => {
  const { glows } = image(APART, 1, {}, 1);
  // Two bodies: back limbs, torso, head and four front parts each, and the fill of the one filled head
  assert.deepEqual(glows, Array(15).fill('source-over'));
  assert.deepEqual(image(APART).glows, []);
});
