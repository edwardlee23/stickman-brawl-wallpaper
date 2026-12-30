// Pins for rules of the fight that could change with every test green (issue #765): what lightning
// may hurt and where it falls, how a rush, a blocked launch and a floor bounce end, whom a
// substitution goes for, the numbers of every martial-arts move, the forecast of a tumbling body,
// small shots, the ragdoll's stiffness, a boomerang when Items goes off, and the rain's speeds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__t = { liesBy, makeRag, stepRag, drawWeather, setWeatherT, fits, FLOOR };';

function load(opts = {}) {
  const l = loadMain({ random: () => 0.99, look: false, expose: EXPOSE, ...opts });
  return { ...l, T: l.window.__t };
}
// Fighter f at x, held in a flinch that lasts, so it does nothing of its own
function hold(f, x, z = 50, more = {}) {
  Object.assign(f, { x, z, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, hp: 1000, cool: 99, retarget: 99 });
  f.setState('hit'); f.dur = 99;
  Object.assign(f, more);
  f.W = f.joints();
}

// ---------- Lightning ----------

// a casts lightning at e; the steps until the bolt falls, with each(mark) run after every step
function bolt(game, a, e, each = () => {}) {
  a.setState('idle'); a.target = e; a.W = a.joints();
  a.startMove(game.MOVE_BY.lightning);
  for (let i = 0; i < 60; i++) {
    game.update(DT);
    if (a.md && a.md.ph === 'rec') return a.md;
    each(a.md && a.md.mark);
  }
  assert.fail('the bolt did not fall');
}

test('lightning hurts and launches the enemies at its mark, never a teammate there', () => {
  const { game } = load({ search: '?count=6&mode=teams' });
  const a = game.fighters[0], mates = game.fighters.filter(f => f !== a && f.team === a.team), foes = game.fighters.filter(f => f.team !== a.team);
  assert.ok(mates.length && foes.length >= 2);
  hold(a, 200);
  mates.forEach((f, i) => hold(f, 604 + i * 4, 40));
  foes.forEach((f, i) => hold(f, i < 2 ? 600 - i * 18 : 900, 55));
  bolt(game, a, foes[0]);
  for (const f of mates) assert.deepEqual([f.hp, f.state], [1000, 'hit'], 'a teammate was struck');
  for (const f of foes.slice(0, 2)) assert.ok(f.hp < 1000 && f.state === 'launched', 'an enemy at the mark was not struck');
});

test('the bolt falls on its mark, which a drifting ledge carried (#673)', () => {
  const { game } = load({ properties: { platforms: { value: true } } });
  const [a, e] = game.fighters, p = game.platforms[1];
  // Side to side at 18 a second, the fastest a ledge drifts, passing the middle as the cast starts
  p.drift = { axis: 'x', lo: -36, hi: 36, period: 4 * Math.PI, t0: 0, phase: 0 };
  hold(a, 200);
  hold(e, (p.x0 + p.x1) / 2, 50, { alt: game.groundY(50) - p.y });
  let first = null, last = null;
  const md = bolt(game, a, e, m => { if (m) { first ??= m.x; last = m.x; } });
  assert.ok(last - first > 8, 'the mark was carried only ' + (last - first));
  assert.ok(Math.abs(md.x - last) < 0.5, 'the bolt fell ' + (md.x - last).toFixed(1) + ' off its mark');
  const drawn = game.fx.find(o => o.type === 'bolt').pts.at(-1);
  assert.equal(drawn[0], md.x);
  assert.equal(drawn[1], p.y, 'the bolt did not end on the ledge');
});

// ---------- Rush, block, bounce, substitution ----------

test('a rush stops where it was aimed, with the target far off in depth too (#494)', () => {
  // At 0.5 nobody starts a dash, a jump or a standoff
  const { game } = load({ random: 0.5 });
  const [a, e] = game.fighters, m = game.MOVE_BY.cross;
  hold(e, 500, 110);
  hold(a, 500 - m.range[1] - 50, 10, { target: e, nextMove: m });
  a.setState('idle');
  a.rush(m, e.x - a.x);
  const aim = a.x + a.vx * a.dash;
  assert.ok(a.dash > 0.05, 'no rush');
  let past = 0;
  for (let t = 0; t < 1; t += DT) { a.update(DT); past = Math.max(past, a.x - aim); }
  // Up to a step of the dash (520 / 60) and the footwork's shuffle
  assert.ok(past < 25, 'slid ' + past.toFixed(0) + ' past where it was aimed');
});

test('a blocked hit that launches pushes the blocker at half the launch speed', () => {
  const { game } = load();
  const [a, e] = game.fighters;
  for (const [vx, dir] of [[420, 1], [-520, 1], [420, -1]]) {
    hold(a, 500 - dir * 40, 50, { facing: dir });
    hold(e, 500, 50, { facing: -dir });
    e.setState('block');
    e.takeHit(a, game.MOVE_BY.fireball, 'body', e.bodyPoint(), { dmg: 10, launch: { vx, va: 300 } });
    assert.equal(e.state, 'block');
    assert.equal(e.vx, dir * Math.abs(vx) / 2);
  }
});

test('a body bouncing off the floor keeps 0.6 of its sideways speed', () => {
  const { game } = load();
  const e = game.fighters[0];
  for (const vx of [300, -200]) {
    hold(e, 480);
    e.launch(vx, -600);
    e.update(DT);
    assert.equal(e.state, 'launched');
    assert.ok(e.va > 0, 'it did not bounce');
    assert.ok(Math.abs(e.vx - vx * 0.6) < 1e-9, 'it bounced on at ' + e.vx + ' of ' + vx);
  }
});

test('a substitution goes for the attacker and keeps it as target, with another enemy nearer', () => {
  const { game } = load({ search: '?count=3&mode=ffa', random: 0.5 });
  const [a, e, other] = game.fighters;
  hold(a, 500, 50);
  hold(e, 540, 50, { facing: -1, target: other, retarget: 0.01, subFrom: a, subT: 1 });
  hold(other, 300, 50);
  assert.equal(e.takeHit(a, game.MOVE_BY.jab, 'body', e.bodyPoint()), 'sub');
  assert.equal(e.target, a);
  assert.ok(e.retarget >= 1.2 && e.retarget <= 3, 'it picks a target again in ' + e.retarget + ' s');
  // Back in idle, with the other one now the nearer, it is still after the attacker
  e.setState('idle'); e.cool = 99; other.x = e.x + 20; a.x = e.x - 200;
  for (let t = 0; t < 1; t += DT) { e.update(DT); assert.equal(e.target, a, 'it turned to another after ' + t.toFixed(2) + ' s'); }
});

// ---------- The moves' numbers ----------

const _ = undefined;
const FIELDS = ['dmg', 'kd', 'push', 'wind', 'act', 'rec', 'reach', 'lunge'];
const NUMBERS = {
  jab: [4, _, 20, 0.08, 0.1, 0.14, _, 8],
  cross: [7, 0.05, 35, 0.1, 0.1, 0.18, _, 10],
  hook: [8, 0.12, 30, 0.12, 0.1, 0.2, _, 8],
  uppercut: [9, 0.2, 25, 0.14, 0.1, 0.22, _, 8],
  teep: [6, 0.12, 70, 0.14, 0.12, 0.2, _, 6],
  roundhouse: [11, 0.18, 45, 0.16, 0.12, 0.26, _, 10],
  elbow: [10, 0.2, 30, 0.1, 0.1, 0.18, _, 10],
  knee: [9, _, 35, 0.12, 0.12, 0.2, _, 12],
  lowkick: [6, 0.1, 20, 0.13, 0.1, 0.2, _, 6],
  sidekick: [10, 0.25, 80, 0.16, 0.12, 0.26, _, 14],
  backkick: [13, 0.35, 90, 0.2, 0.12, 0.28, _, 10],
  axekick: [11, 0.2, 30, 0.2, 0.1, 0.24, _, 8],
  seoinage: [14, _, _, 0.16, 0.25, 0.35, 26, 10],
  osotogari: [10, _, _, 0.14, 0.14, 0.25, 24, 12],
  doubleleg: [9, _, _, 0.12, 0.2, 0.45, 26, 34],
  suplex: [15, _, _, 0.16, 0.25, 0.4, 22, 8],
  tsuppari: [4, _, 45, 0.07, 0.08, 0.12, _, 10],
  harite: [6, 0.05, 40, 0.09, 0.09, 0.16, _, 10],
  oshidashi: [7, 0.35, 110, 0.14, 0.12, 0.26, _, 18],
  tachiai: [11, 0.3, 120, 0.2, 0.16, 0.3, _, 42],
  shiko: [9, 0.3, 30, 0.24, 0.1, 0.3, _, 6],
  uwatenage: [13, _, _, 0.16, 0.25, 0.35, 24, 10],
  cabecada: [7, 0.12, 60, 0.14, 0.1, 0.24, _, 22],
  rasteira: [7, 0.45, 25, 0.16, 0.12, 0.28, _, 10],
  armada: [11, 0.25, 60, 0.18, 0.12, 0.28, _, 10],
  meialua: [13, 0.4, 80, 0.2, 0.12, 0.32, _, 8],
  aubatido: [12, 0.3, 60, 0.2, 0.12, 0.36, _, 12],
  bananeira: [14, 0.5, 100, 0.24, 0.12, 0.4, _, 14],
  deashibarai: [4, 0.25, 15, 0.12, 0.12, 0.2, _, 8],
  haraigoshi: [12, _, _, 0.16, 0.3, 0.4, 26, 10],
  tomoenage: [13, _, _, 0.2, 0.3, 0.5, 28, 12],
  lariat: [10, 0.5, 10, 0.26, 0.14, 0.3, _, 46],
  dropkick: [11, 0.45, 90, 0.24, 0.16, 0.3, _, 42],
  bodyslam: [14, _, _, 0.16, 0.2, 0.35, 24, 10],
  narae: [5, _, 8, 0.13, 0.1, 0.26, _, 8],
  dolgae: [12, 0.3, 60, 0.36, 0.12, 0.34, _, 18],
  flyingside: [13, 0.35, 110, 0.34, 0.14, 0.4, _, 70],
  bodyhook: [7, _, 40, 0.15, 0.1, 0.22, _, 10],
  overhand: [11, 0.25, 30, 0.2, 0.12, 0.28, _, 20],
  clinch: [5, _, 0, 0.14, 0.16, 0.25, 38, 14],
  flyingknee: [12, 0.35, 60, 0.3, 0.14, 0.36, _, 56],
  spinelbow: [12, 0.3, 45, 0.2, 0.12, 0.26, _, 16],
};

test('every martial-arts move keeps its damage, knockdown, push, timing and reach (' + FIELDS.join(', ') + ')', () => {
  const { game } = load();
  const now = {};
  for (const m of game.MOVES) now[m.id] = FIELDS.map(k => m[k]);
  assert.deepEqual(now, NUMBERS);
});

// ---------- The forecast of a tumbling body (#668) ----------

// Whether e, tumbling from start, lies before a move that takes T s hits, by running it
function lies(e, start, T) {
  hold(e, start.x);
  e.launch(start.vx, start.va); e.alt = start.alt;
  const seen = { lies: false, splat: false, bounced: false };
  for (let k = 1; k <= Math.round(T / DT); k++) {
    const { vx, va } = e;
    e.update(DT);
    if (e.state === 'splat') { seen.splat = true; break; }
    if (e.state !== 'launched') { seen.lies = true; break; }
    if (va < -450 && e.va > 0 && Math.abs(e.vx) < Math.abs(vx)) seen.bounced = true;
  }
  return seen;
}

test('the forecast of whether a tumbling body lies by a time agrees with its flight, walls, bounces and ledges included (#668)', () => {
  const { game, T } = load({ properties: { platforms: { value: true } } });
  const e = game.fighters[0], W = game.worldW, wrong = [], seen = { lies: 0, splat: 0, bounced: 0, up: 0 };
  for (const x of [20, 60, 150, 260, 320, 420, W - 420, W - 250, W - 60, W - 20]) for (const vx of [-700, -500, -390, -370, -200, 0, 200, 370, 390, 500, 700]) {
    for (const alt of [40, 130, 220]) for (const va of [-300, 0, 400]) for (const secs of [0.4, 0.77, 1.1, 1.6]) {
      const start = { x, vx, alt, va }, real = lies(e, start, secs);
      hold(e, x); e.launch(vx, va); e.alt = alt;
      const said = T.liesBy(e, secs);
      if (said !== real.lies) wrong.push(JSON.stringify({ ...start, secs, said }));
      seen[real.lies ? 'lies' : 'up']++;
      if (real.splat) seen.splat++;
      if (real.bounced) seen.bounced++;
    }
  }
  assert.deepEqual(wrong.slice(0, 5), [], wrong.length + ' forecasts are wrong');
  for (const k in seen) assert.ok(seen[k] >= 100, 'only ' + seen[k] + ' cases: ' + k);
});

// ---------- Shots ----------

test('a small shot that knocks a body in the air on throws it at 280, up at 200', () => {
  for (const dir of [1, -1]) {
    const { game } = load();
    const [a, e] = game.fighters;
    hold(a, 480 - dir * 200);
    hold(e, 480, 50, { alt: 80 });
    const c = e.bodyPoint();
    game.shots.push({ x: c.x - dir * 5, y: c.y, vx: dir * 620, vy: 0, z: 50, life: 3, kind: 'star', col: '#fff', dmg: 3, owner: a, m: game.MOVE_BY.shuriken });
    game.updateShots(DT);
    assert.equal(game.shots.length, 0, 'the star missed');
    assert.deepEqual([e.state, e.vx, e.va], ['launched', dir * 280, 200]);
  }
});

test('a shot that comes down on the floor or a ledge cracks it, at size 25', () => {
  const { game } = load({ properties: { platforms: { value: true } } });
  const p = game.platforms[0], a = game.fighters[0];
  for (const f of game.fighters) hold(f, 900, 0);
  for (const [x, y] of [[480, game.groundY(50)], [(p.x0 + p.x1) / 2, p.y]]) {
    game.fx.length = 0;
    game.shots.push({ x, y: y - 3, vx: 0, vy: 600, z: 50, life: 3, col: '#fff', dmg: 4, owner: a, m: game.MOVE_BY.blast });
    game.updateShots(DT);
    const cracks = game.fx.filter(o => o.type === 'crack');
    assert.deepEqual(Array.from(cracks, o => [o.kind, o.size, o.y]), [['ground', 25, y]]);
  }
});

// ---------- Ragdoll ----------

// 1.6 with the solver's 6 passes a step, 2.3 with 4 and 4.1 with 3
const STRETCH = 2;
// The most any bone of a body knocked out at vx, vy is off its length after a step, in units
function stretch(vx, vy) {
  const { game, T } = load();
  const f = game.fighters[0], gy = game.groundY(50);
  hold(f, 480);
  const r = T.makeRag(f.W, vx, vy);
  let worst = 0;
  for (let i = 0; i < 240; i++) {
    T.stepRag(r, gy);
    for (const [a, b, len] of r.bones) worst = Math.max(worst, Math.abs(Math.hypot(r.pts[a].x - r.pts[b].x, r.pts[a].y - r.pts[b].y) - len));
  }
  return worst;
}

test('a ragdoll holds together: no bone of a body thrown at the floor stretches far', () => {
  const s = [[700, 900], [-700, 900], [0, 1200], [900, -300]].map(([vx, vy]) => stretch(vx, vy));
  assert.ok(Math.max(...s) < STRETCH, 'bones stretched by ' + s.map(v => v.toFixed(2)));
});

// ---------- Items and weather ----------

test('Items turned off bursts a boomerang in flight where it is, with a ring and sparks (#349)', () => {
  const { game, window } = load({ properties: { items: { value: true } } });
  const a = game.fighters[0];
  for (const f of game.fighters) hold(f, 900, 0);
  game.shots.push({ x: 400, y: 200, vx: 300, vy: 0, z: 50, life: 2, age: 0.3, v0x: 300, v0y: 0, kind: 'boomerang', col: '#d9a066', owner: a, m: game.MOVE_BY.boomerang });
  game.fx.length = 0;
  window.wallpaperPropertyListener.applyUserProperties({ items: { value: false } });
  assert.equal(game.shots.length, 0, 'it flies on');
  assert.deepEqual(Array.from(game.fx, o => [o.type, o.x, o.y, o.col]), [['ring', 400, 200, '#d9a066']]);
});

test('raindrops fall at speeds of their own, from 560 to 800 a second', () => {
  const tips = [];
  const ctx = new Proxy({}, { get: (t, k) => (k === 'lineTo' ? (x, y) => tips.push(y) : stubContext()[k]), set: () => true });
  const { T } = load({ ctx, properties: { weather: { value: 'rain' } } });
  const at = t => { tips.length = 0; T.setWeatherT(t); T.drawWeather(); return [...tips]; };
  const h = 0.01, a = at(3), b = at(3 + h);
  assert.ok(a.length > 50 && a.length === b.length);
  // Drops that wrapped round to the top between the two moments go up, and are left out
  const v = a.map((y, i) => (b[i] - y) / h).filter(d => d > 0);
  assert.ok(v.length > a.length * 0.9);
  assert.ok(Math.min(...v) >= 560 - 1e-6 && Math.max(...v) <= 800 + 1e-6, 'from ' + Math.min(...v) + ' to ' + Math.max(...v));
  assert.ok(Math.max(...v) - Math.min(...v) > 200, 'they all fall at about ' + v[0].toFixed(0));
});
