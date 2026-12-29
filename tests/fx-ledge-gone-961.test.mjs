// Turning Floating platforms off or on, or a resize, leaves no effect hanging where a ledge was
// (issue #961): a chip or a plank that was falling to the ledge falls on to the surface below, one
// that lay on it goes, and so do the substitution's log, a flame and dust on its top. What is bound
// for a ledge that is still under it, or for the floor, is left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak } from './soak.mjs';

const EXPOSE = 'window.__m = { fx, planks, debris, dust, addFx, DEBRIS_G };';
function load({ width = 1280, height = 720 } = {}) {
  const listeners = {};
  const { game, window } = loadMain({
    width, height, look: false, expose: EXPOSE, properties: { platforms: { value: true } },
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
  });
  window.__m.fx.length = 0;
  return {
    game, M: window.__m,
    resize(w, h) { window.innerWidth = w; window.innerHeight = h; listeners.resize(); },
    ledges(on) { window.wallpaperPropertyListener.applyUserProperties({ platforms: { value: on } }); },
  };
}
// Where chip b of effect o is drawn at the time t, as drawing works it out
function chipAt({ game, M }, o, b, t) {
  const s = Math.min(t, b.tl);
  return { x: Math.min(Math.max(o.x + b.vx * s, 0), game.worldW) + (b.dx || 0), y: o.y + b.vy * s + M.DEBRIS_G * s * s + (b.dy || 0) };
}
const onLedge = (game, { x, y }) => game.platforms.some(p => x >= p.x0 && x <= p.x1 && Math.abs(y - p.y) <= 1);
// Chips by hand: each [vx, vy] flung from x, y, and each lands where fall() works it out, on the ledge p
const FALL = 450;
const landing = (y, vy, h) => (-vy + Math.sqrt(vy * vy + 4 * FALL * (h - y))) / (2 * FALL);
function chips(l, type, x, y, h, fy, bits) {
  return l.M.addFx({ type, x, y, fy, dur: 1.6, bits: bits.map(([vx, vy]) => ({ vx, vy, tl: landing(y, vy, h), s: 2, len: 8, spin: 0 })) });
}
// A ledge at index i, and one chip that lies on it, one falling to it and one bound for the floor
function thrown(l, type, i = 0) {
  const p = l.game.platforms[i], mid = (p.x0 + p.x1) / 2, fy = l.game.groundY(40);
  const o = chips(l, type, mid, p.y - 10, p.y, fy, [[10, -60], [-10, -300]]);
  o.bits.push({ vx: 900, vy: -60, tl: landing(p.y - 10, -60, fy), s: 2, len: 8, spin: 0 });
  o.t = 0.4;
  assert.ok(o.bits[0].tl < o.t && o.bits[1].tl > o.t && o.bits[2].tl > 0.3, 'the chips are not as named');
  return { p, o, fy };
}

for (const type of ['debris', 'planks']) {
  test('Floating platforms off: ' + type + ' on a ledge go, and what was falling to it lands on the floor (#961)', () => {
    const l = load(), { o, fy } = thrown(l, type), [, falling, past] = o.bits;
    const before = chipAt(l, o, falling, o.t);
    l.ledges(false);
    assert.equal(o.bits.length, 2, 'the chip that lay on the ledge is still there');
    const [f] = o.bits;
    assert.equal(o.bits[1], past, 'the chip bound for the floor changed');
    assert.deepEqual(chipAt(l, o, f, o.t), before, 'the falling chip jumped');
    assert.ok(Math.abs(chipAt(l, o, f, 9).y - fy) < 1e-6, 'it comes to rest at ' + chipAt(l, o, f, 9).y + ', the floor is at ' + fy);
  });
}

test('a chip carried by a drifting ledge falls on from where it is, to its own floor (#961)', () => {
  const l = load(), { o, fy } = thrown(l, 'debris');
  o.bits = [{ ...o.bits[1], dx: 5, dy: 0.8 }];
  const before = chipAt(l, o, o.bits[0], o.t);
  l.ledges(false);
  assert.deepEqual(chipAt(l, o, o.bits[0], o.t), before);
  assert.ok(Math.abs(chipAt(l, o, o.bits[0], 9).y - fy) < 1e-6);
});

test('a resize: what was falling to a ledge that moved away lands on what is below it now (#961)', () => {
  const l = load({ width: 1920 }), { p, o } = thrown(l, 'planks', 1);   // The right ledge, over the wall of a world this narrow
  const x0 = p.x0;
  l.resize(900, 720);
  assert.ok(l.game.worldW < x0, 'the ledge did not move away');
  for (const b of o.bits) {
    const end = chipAt(l, o, b, 9);
    assert.ok(onLedge(l.game, end) || Math.abs(end.y - o.fy) < 1e-6, 'a plank comes to rest on no surface, at ' + end.x + ', ' + end.y);
  }
  assert.equal(o.bits.length, 2);
});

test('a chip that has fallen past the height of a new ledge does not go back up to it (#961)', () => {
  const l = load(), p = l.game.platforms[0], mid = (p.x0 + p.x1) / 2, fy = l.game.groundY(40);
  // Bound for a ledge 20 under p that is gone, and between the two now
  const o = chips(l, 'debris', mid, p.y - 10, p.y + 20, fy, [[0, -60]]);
  o.t = (landing(p.y - 10, -60, p.y) + o.bits[0].tl) / 2;
  l.ledges(true);
  assert.ok(Math.abs(chipAt(l, o, o.bits[0], 9).y - fy) < 1e-6, 'it rests at ' + chipAt(l, o, o.bits[0], 9).y);
});

test('chips off the right wall that a wider screen moves from over a ledge land on a surface (#961)', () => {
  const l = load(), p = l.game.platforms[1], W = l.game.worldW, fy = l.game.groundY(40);
  const y = p.y - 100, tl = landing(y, -60, p.y), o = chips(l, 'debris', W, y, p.y, fy, [[(p.x1 - 5 - W) / tl, -60]]);
  assert.ok(onLedge(l.game, chipAt(l, o, o.bits[0], 9)), 'the chip was not bound for the ledge');
  l.resize(1920, 720);
  assert.equal(o.x, l.game.worldW, 'the chips did not go with the wall');
  const end = chipAt(l, o, o.bits[0], 9);
  assert.ok(onLedge(l.game, end) || Math.abs(end.y - fy) < 1e-6, 'it comes to rest at ' + end.x + ', ' + end.y);
});

// What lies on the top at its own x, y
const lying = (l, x, y) => ['log', 'flame', 'dust'].map(type => l.M.addFx({ type, x, y, dir: 1, balls: [], dur: 1 }));
test("a log, a flame and dust go with the ledge they lay on, and those on the floor or in the air stay (#961)", () => {
  for (const change of [l => l.ledges(false), l => l.resize(700, 720)]) {
    const l = load(), p = l.game.platforms[1], x = p.x1 - 5;
    const on = lying(l, x, p.y), off = [...lying(l, x, l.game.groundY(40)), ...lying(l, x, p.y - 30), ...lying(l, p.x1 + 20, p.y)];
    change(l);
    assert.ok(!onLedge(l.game, { x, y: p.y }), 'the ledge is still there');
    for (const o of on) assert.ok(!l.M.fx.includes(o), 'a ' + o.type + ' hangs where the ledge was');
    for (const o of off) assert.ok(l.M.fx.includes(o), 'a ' + o.type + ' off the ledge went too');
  }
});

test('with a ledge still under them nothing changes (#961)', () => {
  // Sent again unchanged, and a resize that moves the ledge but leaves it under them
  for (const change of [l => l.ledges(true), l => l.resize(1300, 720)]) {
    const l = load(), { p, o } = thrown(l, 'debris'), bits = [...o.bits], on = lying(l, (p.x0 + p.x1) / 2, p.y);
    change(l);
    assert.deepEqual(o.bits, bits);
    o.bits.forEach((b, i) => assert.equal(b, bits[i]));
    for (const q of on) assert.ok(l.M.fx.includes(q), 'the ' + q.type + ' went');
  }
});

test("a lightning mark on a ledge turned off is drawn on the floor, where the bolt falls (#961)", () => {
  const l = load(), p = l.game.platforms[0], z = 40;
  const o = l.M.addFx({ type: 'mark', x: (p.x0 + p.x1) / 2, y: p.y, z, dur: 0.6, col: '#fff3a0' });
  l.ledges(false);
  assert.equal(o.y, l.game.groundY(z));
  l.ledges(true);
  assert.equal(o.y, p.y);
});

test('debris and planks as the fight flings them keep the floor under them (#961)', () => {
  const l = load(), p = l.game.platforms[0], mid = (p.x0 + p.x1) / 2, fy = l.game.groundY(70);
  l.M.debris(mid, p.y - 2, 12, 0, fy);
  l.M.planks(mid, p.y - 14, 12, 0, fy);
  assert.deepEqual(Array.from(l.M.fx, o => o.dur), [0.9, 1.6]);
  const landed = [];
  for (const o of l.M.fx) { assert.equal(o.bits.length, 12); landed.push(o.bits.filter(b => onLedge(l.game, chipAt(l, o, b, 9))).length); }
  assert.ok(landed.every(n => n > 2), 'few chips land on the ledge: ' + landed);
  l.ledges(false);
  for (const o of l.M.fx) {
    assert.equal(o.bits.length, 12);
    for (const b of o.bits) assert.ok(Math.abs(chipAt(l, o, b, 9).y - fy) < 1e-6, 'a ' + o.type + ' chip comes to rest in the air');
  }
});

test('a chip rests within 1 of a top, as a drifting ledge carries it, and no farther (#961)', () => {
  const l = load(), p = l.game.platforms[0], mid = (p.x0 + p.x1) / 2, fy = l.game.groundY(40);
  for (const [x, top] of [[mid, p.y], [p.x1 + 20, fy]]) {
    const [near, far] = [0.9, 1.5].map(up => Object.assign(chips(l, 'debris', x, top - 40, top - up, fy, [[0, -60]]), { t: 1.5 }));
    l.ledges(true);
    assert.equal(near.bits.length, 1, 'a chip 0.9 over ' + top + ' went');
    assert.equal(far.bits.length, 0, 'a chip 1.5 over ' + top + ' stayed');
  }
});

test('a chip that falls on lands by where it is drawn, its ledge\'s carry included (#961)', () => {
  const l = load(), p = l.game.platforms[0], fy = l.game.groundY(40);
  // Each straight down past the ledge's end, bound for a top 10 over it that is gone: x from the end, dx
  for (const [x, dx, lands] of [[-2, 5, false], [2, -5, true], [-0.5, undefined, true], [0.5, undefined, false]]) {
    const o = chips(l, 'planks', p.x1 + x, p.y - 30, p.y - 10, fy, [[0, -60]]);
    o.bits[0].dx = dx;
    l.ledges(true);
    assert.equal(onLedge(l.game, chipAt(l, o, o.bits[0], 9)), lands, 'at ' + x + ' from the end, carried ' + dx);
  }
});

test('only what was on the top goes: a crack within 0.5 of it, the rest within 1 (#961)', () => {
  const l = load(), p = l.game.platforms[0], x = (p.x0 + p.x1) / 2;
  const crack = up => l.M.addFx({ type: 'crack', kind: 'ground', x, y: p.y - up, lines: [], size: 9, dur: 5 });
  const log = up => l.M.addFx({ type: 'log', x, y: p.y - up, dir: 1, dur: 1.2 });
  const [a, b, c, d] = [crack(0.4), crack(0.6), log(0.9), log(1.5)];
  l.ledges(false);
  assert.deepEqual([a, b, c, d].map(o => l.M.fx.includes(o)), [false, true, false, true]);
});

test('a log goes too when the ledge comes back more than 1 away (#961)', () => {
  const l = load(), p = l.game.platforms[0];
  p.y += 1.5; p.by += 1.5;   // Laid out again 1.5 higher
  const o = l.M.addFx({ type: 'log', x: (p.x0 + p.x1) / 2, y: p.y, dir: 1, dur: 1.2 });
  l.ledges(true);
  assert.ok(Math.abs(l.game.platforms[0].y - (o.y - 1.5)) < 1e-9, 'the ledge did not move by 1.5');
  assert.ok(!l.M.fx.includes(o));
});

test("the soak's rule sees a chip or a log left hanging by a change of the ledges, and none is (#961)", () => {
  const c = matrix().find(d => d.name === '8f ledges items all 100% landscape normal teams4 settings');
  // The ledges go a third of the way in. A chip bound for one, and a log on it, are put there two
  // steps before, so what the rule sees hangs on no seed: the fight's own are rare (#1046)
  const seconds = 3, put = seconds * 60 / 3 - 1;
  const run = patch => {
    const trace = ({ game }, step) => {
      if (step !== put) return;
      const p = game.platforms[0], x = (p.x0 + p.x1) / 2, y = p.y - 10;
      game.fx.push({ type: 'debris', t: 0, dur: 0.9, x, y, fy: game.groundY(40), bits: [{ vx: 10, vy: -60, tl: landing(y, -60, p.y), s: 2, spin: 0 }] },
        { type: 'log', t: 0, dur: 1.2, x, y: p.y, dir: 1 });
    };
    return soak(c, { seconds, stressRate: 0, only: ['marks-on-air'], trace, patch }).map(f => f.what);
  };
  // Each of the two places that clear them taken out, and what the rule then says
  for (const [from, to, what] of [
    ['function settleFx() {', 'function settleFx() { return;', /^a chip comes to rest at .* on no surface$/],
    ['else if (LIES.has(o.type) &&', 'else if (false &&', /^a log hangs at .* where a ledge was$/],
  ]) {
    const fails = run(s => { assert.ok(s.includes(from)); return s.replace(from, to); });
    assert.ok(fails.some(f => what.test(f)), 'without ' + from + ' the rule saw ' + (fails.join('; ') || 'nothing'));
  }
  assert.deepEqual(run(), []);
});
