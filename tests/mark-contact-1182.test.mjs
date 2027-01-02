// The ring and the sparks of a strike come up where its fist or foot is drawn while the hit stop holds the picture
// (#1182), on the near side of the body, not where it first touched. Drawn only, so a seed gives the fight it gave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const v = (value) => ({ value });
function start({ search = '?count=2&mode=ffa', properties = {}, ...more } = {}) {
  let next = null, t = 0;
  const loaded = loadMain({
    search, properties: { items: v(false), ...properties },
    globals: { performance: { now: () => t }, requestAnimationFrame: (cb) => { next = cb; } },
    expose: 'window.__in = { get freeze() { return freeze; }, setFreezeGap, snapJoints, clonePose, fk, struckAt, burstAt, HIT_SHAPES, sparks, hits: [] };' +
      'const landHit0 = HittingBody.prototype.landHit; HittingBody.prototype.landHit = function (h, traded) { window.__in.hits.push({ f: this, ...h, H: h.H && { ...h.H }, J: JSON.parse(JSON.stringify(h.e.W)) }); return landHit0.call(this, h, traded); };',
    ...more,
  });
  return { ...loaded, IN: loaded.window.__in, frame: (ms = 1000 / 60) => next(t += ms) };
}
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function offLine(p, A, B) {
  const vx = B.x - A.x, vy = B.y - A.y, t = Math.max(0, Math.min(1, ((p.x - A.x) * vx + (p.y - A.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - A.x - vx * t, p.y - A.y - vy * t);
}

// The joints of the limb a strike hits with at k, from where it hangs, and how far p is from it in the body J
const UP = { head: 'sh', hF: 'eF', hB: 'eB', eF: 'sh', eB: 'sh', fF: 'kF', fB: 'kB', kF: 'hip', kB: 'hip' };
const limbOf = (k) => (k ? [...limbOf(UP[k]), k] : []);
const offLimb = (p, k, J) => Math.min(...limbOf(k).slice(1).map((b) => offLine(p, J[UP[b]], J[b])));

for (const [name, search, properties] of [
  ['six fighters', '?count=6&mode=ffa', {}],
  ['ledges, items, props and main styles', '?count=10&mode=ffa', { signaturestyles: v(true), platforms: v(true), items: v(true), props: v(true) }],
]) {
  test('a seed gives the same fight, step for step, wherever the burst is: ' + name, () => {
    const run = (patch) => {
      const { game, context, frame } = start({ search: search + '&seed=7', properties, patch, seed: 7, entrance: true }), out = [], rings = [];
      for (let i = 0; i < 1500; i++) {
        if (i % 500 === 499) game.newRound();
        frame();
        rings.push(JSON.stringify(game.fx.filter((o) => o.type === 'ring').map((o) => [o.x, o.y])));
        out.push(JSON.stringify([context.__seed, game.roundOver, game.stats, game.fx.length,
          game.fighters.map((f) => [f.state, f.st, f.move?.id, f.x, f.z, f.alt, f.vx, f.va, f.rot, f.rotV, f.hp, f.facing, f.cool, f.pose, f.rag ? f.rag.pts : f.W]),
          game.shots.map((s) => [s.x, s.y]), game.items.map((it) => [it.kind, it.x, it.alt])]));
      }
      return { out, rings };
    };
    const from = 'burst: held ? this.contactPoint(m, e) : at';
    const on = run(), without = run((src) => { assert.ok(src.includes(from)); return src.replace(from, 'burst: at'); });
    assert.ok(on.rings.filter((s, i) => s !== without.rings[i]).length > 20, 'bursts come up elsewhere');
    assert.equal(on.out.findIndex((s, i) => s !== without.out[i]), -1, 'the fights part');
  });
}

const parts = (m) => (m ? [m, ...parts(m.again)] : []);
// Two fighters, the first at the end of the wind-up of strike m with the other dist ahead; steps until it has landed.
// Returns the two, the hit as it landed, and the ring and the sparks it made
function strike(loaded, m, dist, { x = 600, face = 1, place = () => {} } = {}) {
  const { game, IN } = loaded;
  game.newRound();
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { z: 20, cool: 99, retarget: 99, evade: 0 });
  a.x = x; b.x = x + dist * face; a.facing = face; b.facing = -face; a.target = b; b.target = a; b.hp = b.maxHp = 1e6;
  game.update(DT);
  IN.setFreezeGap(0);
  a.startMove(m, true); a.st = m.wind - DT / 2; a.pose = IN.clonePose(m.W);
  if (m.hop) { a.md.hopAlt = 0; a.alt = 12; }
  place(a, b);
  IN.snapJoints(a);
  game.fx.length = IN.sparks.length = IN.hits.length = 0;
  for (let i = 0; i < 12 && !a.hitDone; i++) { Object.assign(b, { cool: 99, evade: 0 }); game.update(DT); }
  return { a, b, landed: a.hitDone, hit: IN.hits.find((h) => h.f === a), ring: game.fx.find((o) => o.type === 'ring'), sparks: IN.sparks };
}
const before = ({ IN }, { hit, a }) => IN.struckAt(hit.H, hit.J, hit.zone, a.facing);

test('the burst of each strike of MOVES is at the drawn fist or foot, or on the near side of the body it has gone into', () => {
  const loaded = start(), { game, IN } = loaded, bad = [], seen = { end: 0, near: 0, elsewhere: 0 };
  // Whether p is in a part of the body J, each part grown by pad
  const inBody = (p, J, pad) => IN.HIT_SHAPES.some(([, k, l = k, r]) => offLine(p, J[k], J[l ?? k]) < r + pad);
  for (const m of game.MOVES.flatMap(parts).filter((o) => !o.grab && o.hit)) for (const face of [1, -1]) {
    let n = 0;
    for (const share of [0.3, 0.5, 0.7, 0.9, 1.1]) {
      const got = strike(loaded, m, 8 + Math.abs(IN.fk(m.A)[m.hit].x) * share, { face }), { a, b, ring } = got;
      if (!got.landed || a.move !== m) continue;
      n++;
      const at = m.id + ' at ' + share * face, V = a.V[m.hit], R = a.V[limbOf(m.hit)[0]];
      const body = b.V;
      if (far(ring, before(loaded, got)) > 10) seen.elsewhere++;
      if (far(ring, V) < 0.01) { seen.end++; if (inBody(V, body, -1)) bad.push(at + ': inside the body'); continue; }
      seen.near++;
      // Head and hands lag a little behind the pose
      const off = offLimb(ring, m.hit, a.V);
      if (off > 3) bad.push(at + ': ' + off.toFixed(1) + ' off the limb');
      if (far(ring, R) > 1.1 && (inBody(ring, body, -0.1) || !inBody(ring, body, 1.2)) && Math.abs(far(ring, V) - IN.HIT_SHAPES[0][3]) > 3) bad.push(at + ': not where the limb goes into the body');
    }
    assert.ok(n, m.id + ' lands');
  }
  assert.deepEqual(bad, []);
  assert.ok(seen.near > 60 && seen.elsewhere > 60, JSON.stringify(seen));
});

test('a roundhouse at close range and an axe kick have the burst at the foot, through the whole hit stop', () => {
  const loaded = start(), { game, IN, frame } = loaded;
  for (const [id, share] of [['roundhouse', 0.15], ['roundhouse', 0.4], ['axekick', 0.15], ['axekick', 0.6], ['backkick', 0.6], ['cross', 0.6]]) {
    const m = game.MOVE_BY[id], got = strike(loaded, m, m.range[0] + (m.range[1] - m.range[0]) * share), { a, ring, sparks } = got;
    assert.ok(got.landed && IN.freeze > 0, id);
    for (const p of sparks) assert.ok(far(p, ring) < 12, 'the sparks fly from the ring');
    while (IN.freeze > 1 / 60) { assert.ok(far(ring, a.V[m.hit]) < 15, id + ' at ' + share + ': ' + far(ring, a.V[m.hit]).toFixed(1)); frame(); }
  }
});

test('beside a wall the burst goes with the body that is moved in from it', () => {
  const loaded = start(), { game, IN } = loaded, m = game.MOVE_BY.roundhouse;
  const { a, b, ring, landed } = strike(loaded, m, (m.range[0] + m.range[1]) / 2, { x: 4 });
  assert.ok(landed && a.contact);
  assert.ok(far(ring, a.V.fB) < 0.01 || offLimb(ring, 'fB', a.V) < 0.5, 'off the leg by ' + offLimb(ring, 'fB', a.V));
  const into = IN.burstAt(limbOf('fB').map((k) => a.V[k]), b.V);
  assert.ok(far(ring, into) < 1.5, far(ring, into) + ' from where the leg goes in');
});

test('a strike with no contact pose keeps its burst: one on the glide of an entrance, one traded, a tool', () => {
  const loaded = start({ properties: { items: v(true) } }), { game, IN } = loaded, m = game.MOVE_BY.roundhouse;
  const same = (got, id) => { const at = before(loaded, got); assert.ok(far(got.ring, at) < 1e-9, id + ' is ' + far(got.ring, at).toFixed(1) + ' off'); };
  const glide = strike(loaded, m, 50, { place: (a) => { a.entrance = {}; } });
  assert.ok(glide.landed && !glide.a.contact);
  same(glide, 'on a glide');
  let trades = 0;
  for (let dist = 20; dist < 60; dist += 2) {
    const n = game.MOVE_BY.jab, got = strike(loaded, game.MOVE_BY.lowkick, dist, { place: (a, b) => { a.hp = 1e6; b.startMove(n, true); b.st = n.wind - DT / 2; b.pose = IN.clonePose(n.W); IN.snapJoints(b); } });
    const mine = IN.hits.filter((h) => h.order === 2);
    if (mine.length !== 2 || mine.some((h) => h.f.contact)) continue;
    trades++;
    const rings = game.fx.filter((o) => o.type === 'ring');
    for (const h of mine) { const at = IN.struckAt(h.H, h.J, h.zone, h.f === got.a ? 1 : -1); assert.ok(rings.some((r) => far(r, at) < 1e-9), 'traded at ' + dist); }
  }
  assert.ok(trades > 0, 'some trade blows');
  const arm = (a) => { a.held = { kind: 'staff', n: 3 }; };
  arm(game.fighters[0]);
  const t = game.withStaff(game.fighters[0], game.MOVE_BY.cross), tool = strike(loaded, t, t.range[0], { place: arm });
  assert.ok(tool.landed && t !== game.MOVE_BY.cross);
  same(tool, 'a staff');
});

test('a guard, a shield and a substitution show where they are met; a hit, a boss\'s and a knockout at the burst', () => {
  const loaded = start({ properties: { reducemotion: v(false) } }), { game, IN } = loaded, H = { x: 500, y: 200 }, burst = { x: 540, y: 150 };
  const hit = (set) => {
    game.newRound(); game.update(DT);
    const [a, b] = game.fighters;
    a.facing = 1; b.facing = -1; a.move = game.MOVE_BY.jab; b.hp = 1e6;
    set(b, a);
    game.fx.length = IN.sparks.length = 0;
    b.takeHit(a, a.move, 'body', { ...H }, { dir: 1, burst });
    const at = [...IN.sparks, ...game.fx.filter((o) => o.type === 'ring' || o.type === 'focus')];
    assert.ok(at.length);
    return { at, b };
  };
  const all = (at, p, id) => { for (const o of at) assert.ok(o.x === p.x && o.y === p.y, id + ' at ' + o.x + ', ' + o.y); };
  const parries = game.stats.parries, blocked = game.stats.blocked;
  for (let i = 0; i < 30; i++) all(hit((b) => b.setState('block')).at, H, 'a guard');
  assert.ok(game.stats.blocked > blocked && (parries === undefined || game.stats.parries > parries), 'blocked and parried');
  all(hit((b) => { b.startMove(game.MOVE_BY.shield, true); b.shieldUp = () => true; }).at, H, 'a shield');
  all(hit((b, a) => { b.subFrom = a; b.substitute = () => {}; }).at, H, 'a substitution');
  all(hit(() => {}).at, burst, 'a hit');
  let stood = 0;
  for (let i = 0; i < 20; i++) { const { at, b } = hit((e) => { e.boss = true; }); all(at, burst, 'a boss'); if (b.state === 'idle') stood++; }
  assert.ok(stood > 5);
  const ko = hit((b) => { b.hp = 0.01; });
  assert.ok(ko.at.some((o) => o.type === 'focus'));
  all(ko.at, burst, 'a knockout');
});

test('burstAt: from the end of the limb back to where it goes into the nearest part', () => {
  const { IN } = start(), J = { head: { x: 100, y: 50 }, sh: { x: 100, y: 70 }, hip: { x: 100, y: 110 }, kF: { x: 60, y: 130 }, fF: { x: 60, y: 150 }, kB: { x: 100, y: 130 }, fB: { x: 100, y: 150 } };
  const at = (R, P) => IN.burstAt([R, P].map(([x, y]) => ({ x, y })), J);
  const near = (p, x, y) => assert.ok(Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) < 1e-9, p.x + ', ' + p.y);
  near(at([20, 90], [80, 90]), 80, 90);     // Short of it
  near(at([20, 90], [100, 90]), 93, 90);    // In the torso
  near(at([20, 90], [140, 90]), 93, 90);    // Through it
  near(at([180, 90], [100, 90]), 107, 90);  // From the other side
  near(at([20, 145], [100, 145]), 95.5, 145);   // Past the front leg, in the rear one
  near(at([98, 90], [102, 90]), 98, 90);    // All of it inside
  near(at([20, 20], [140, 20]), 140, 20);   // Over the head
  const along = at([100, 75], [100, 105]);   // Down along the torso: no farther back than the head is thick
  assert.ok(Math.abs(along.y - (105 - IN.HIT_SHAPES[0][3])) <= 1, '' + along.y);
  near(IN.burstAt([{ x: 20, y: 60 }, { x: 60, y: 90 }, { x: 100, y: 90 }], J), 93, 90);   // Along a bent limb
});
