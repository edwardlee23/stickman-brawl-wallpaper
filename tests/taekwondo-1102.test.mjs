// Taekwondo's three kicks of #1102, which all leave the floor: the double kick, the tornado kick and the
// flying side kick.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
const v = value => ({ value });

// Two fighters: a ready to strike the way dir points, e standing dist in front of it, neither with a will of its own.
// roll is what every random draw gives, which a test may change on the way
function pair({ dir = 1, dist = 50, scale = 100, ledges = false } = {}) {
  const roll = { is: 0.5 };
  const { game, window } = loadMain({ random: () => roll.is, look: true, expose: 'window.__in = { inReach };', properties: { figurescale: v(scale), platforms: v(ledges) } });
  const [a, e] = game.fighters, x = game.worldW / 2 - dir * dist / 2;
  Object.assign(a, { x, z: 60, facing: dir, target: e });
  Object.assign(e, { x: x + dir * dist, z: 60, facing: -dir, target: a });
  for (const f of [a, e]) { f.state = 'idle'; f.vx = f.vz = f.va = 0; f.hp = 100; f.W = f.joints(); f.cool = 99; }
  const struck = [], land = e.takeHit;
  e.takeHit = function (att, m, zone, H, o) { struck.push({ t: a.time, hit: m.hit, zone, alt: a.alt }); return land.call(this, att, m, zone, H, o); };
  // Runs until done says so, or seconds are over; each sees every step
  const run = (seconds, done = () => false, each = () => {}) => {
    for (let t = 0; t < seconds; t += DT) {
      for (const f of [a, e]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
      game.update(DT); each();
      if (done()) return true;
    }
    return false;
  };
  return { game, a, e, roll, struck, run, inReach: window.__in.inReach, start: (id, surprise = true) => a.startMove(game.MOVE_BY[id], surprise) };
}
const SIDES = [100, 200].flatMap(scale => [1, -1].map(dir => ({ scale, dir })));
const over = a => () => a.state !== 'attack';

test('Taekwondo has six moves, which weigh as much together as its three did', () => {
  const { MOVES, MOVE_BY } = pair().game, own = MOVES.filter(m => m.style === 'taekwondo');
  assert.equal(own.map(m => m.id).sort().join(' '), 'axekick backkick dolgae flyingside narae sidekick');
  assert.ok(Math.abs(own.reduce((s, m) => s + m.w, 0) - 6) < 1e-9);
  assert.equal(['narae', 'dolgae', 'flyingside'].flatMap(id => MOVE_BY[id].range).join(' '), '40 62 48 68 110 140');
});

test('narae strikes twice in one move, one leg after the other, in the air, and lands on its feet', () => {
  for (const o of SIDES) {
    const { game, a, e, run, start, struck } = pair(o);
    start('narae');
    assert.ok(run(0.2, () => struck.length === 1));
    a.chain = null;   // Whether it runs on into a combo is tested below
    let high = 0;
    assert.ok(run(1, over(a), () => { a.chain = null; high = Math.max(high, a.alt); }));
    assert.equal(struck.map(s => s.hit).join(' '), 'fF fB');
    assert.ok(struck[1].t - struck[0].t < 0.3, 'the kicks ' + (struck[1].t - struck[0].t).toFixed(2) + ' s apart');
    assert.ok(struck.every(s => s.alt > 5), 'a kick from the floor');
    assert.ok(high < 35, 'it jumped ' + high.toFixed(0));   // One jump, not one for each kick
    assert.equal(game.stats.att.narae, 1);
    assert.equal(game.stats.hits.narae, 2);
    assert.ok(e.hp < 95 && e.hp > 80, 'health ' + e.hp);
    assert.equal(a.state, 'idle'); assert.equal(a.alt, 0);
  }
});

test('the second kick of narae is a strike of its own: it lands where the first fell short, and none follows a first that is parried', () => {
  let { a, e, run, start, struck, roll } = pair({ dist: 90 });
  start('narae');
  run(1, over(a), () => { a.chain = null; if (a.move?.hit === 'fB') e.x = a.x + 50; });   // Its target steps in between the two
  assert.equal(struck.map(s => s.hit).join(' '), 'fB');
  ({ a, e, run, start, struck, roll } = pair());
  e.setState('block'); e.dur = 9; roll.is = 0.1;   // Under PARRY_CHANCE
  start('narae'); run(1);
  assert.equal(struck.length, 1);
});

test('who blocks a double kick, or waits to slip out of it, does so until the second is through', () => {
  for (const [id, secs] of [['narae', 0.45], ['sidekick', 0.28]]) for (const [is, read] of [[0.1, e => e.state === 'block' && e.dur - 0.05 - 0.15 * 0.1], [0.56, e => e.subFrom && e.subT - 0.3]]) {
    const { game, e, a, run, start, roll } = pair({ dist: 45 });
    start(id, false); roll.is = is; run(DT);
    assert.ok(Math.abs(read(e) - secs) < 0.01, id + ' at ' + is + ': ' + read(e));
    assert.ok(a.move === game.MOVE_BY[id]);
  }
});

test('narae runs on into a combo once it is back on the floor, and sidekick into a narae', () => {
  const { game, a, run, start } = pair();
  start('narae');
  let from = null;
  const { chainOn } = a;
  a.chainOn = function () { from ??= { alt: this.alt, id: this.move.id, hit: this.move.hit }; return chainOn.call(this); };
  assert.ok(run(1, () => a.move && a.move.id !== 'narae'), 'no combo');
  assert.deepEqual(from, { alt: 0, id: 'narae', hit: 'fB' });
  assert.ok(game.COMBO_NEXT.narae.includes(a.move.id));
  assert.ok(game.COMBO_NEXT.sidekick.includes('narae'));
  // Its first kick has none to run on into, nor does it before it lands
  assert.equal(game.stats.combos, 1);
});

test('the legs of a double kick go from its first strike into its second without a jump', () => {
  const { a, run, start } = pair({ dist: 58 });
  let was;
  start('narae');
  assert.ok(run(1, () => a.move?.hit === 'fB', () => { if (a.move?.hit === 'fF') was = { ...a.pose }; }));
  for (const k in was) assert.ok(Math.abs(a.pose[k] - was[k]) < 0.3, k + ' turned by ' + (a.pose[k] - was[k]).toFixed(2) + ' in one step');
});

test('a double kick still in the air as its recovery begins runs on only once it is down', () => {
  const { a, run, start } = pair();
  start('narae');
  assert.ok(run(1, () => a.move?.hit === 'fB' && a.hitDone));
  a.alt += 40;
  let alt = null;
  const { chainOn } = a;
  a.chainOn = function () { alt ??= this.alt; return chainOn.call(this); };
  run(1, () => alt !== null);
  assert.equal(alt, 0);
});

test('dolgae turns its back and comes round in a jump, its foot at the head', () => {
  for (const o of SIDES) {
    const { game, a, e, run, start, struck } = pair({ ...o, dist: 58 }), x = a.x;
    let back = 0, face = 1;
    start('dolgae');
    assert.ok(run(1.2, () => struck.length > 0, () => {
      face = Math.min(face, a.face * o.dir);
      if (a.drawFacing() === -o.dir) back++;
    }), 'it did not land');
    assert.equal(face, -1, 'the drawn body turned to ' + face);
    assert.ok(back * DT > 0.155 && back * DT < 0.18, 'its back is turned for ' + (back * DT).toFixed(2) + ' s');
    assert.equal(a.drawFacing(), o.dir);
    assert.ok(a.face * o.dir > 0.99, 'the drawn body has not come round');
    assert.equal(struck[0].zone, 'head');
    assert.ok(a.alt > 25 && a.W.fF.y < a.W.hip.y - 5, 'the foot is not up');
    assert.ok(Math.abs(a.x - x) < 25, 'it left the spot by ' + Math.abs(a.x - x).toFixed(0));
    assert.ok(e.hp < 100);
    assert.ok(run(1, over(a)));
    assert.equal(a.state, 'idle'); assert.equal(a.alt, 0);
  }
});

test('flyingside runs up from afar and flies in behind one straight leg, the other folded', () => {
  for (const o of SIDES) {
    const { game, a, run, start, struck } = pair({ ...o, dist: 128 }), x = a.x;
    let shape = 0, ran = 0;
    start('flyingside');
    assert.ok(run(1.2, over(a), () => {
      if (a.alt === 0 && !struck.length) ran = (a.x - x) * o.dir;
      const { hip, fB, fF, kF, sh } = a.W, out = p => (p.x - hip.x) * o.dir;
      if (a.alt > 30 && out(fB) > 40 && Math.abs(fB.y - hip.y) < 10 && out(fF) < 15 && fF.y > hip.y + 5 && kF.y > hip.y + 10 && out(sh) < -20) shape++;
    }));
    assert.ok(ran > 35, 'it ran ' + ran.toFixed(0));
    assert.ok(shape * DT > 0.12, 'it held its kick for ' + (shape * DT).toFixed(2) + ' s');
    assert.equal(struck.length, 1); assert.equal(struck[0].zone, 'body');
    assert.equal(a.state, 'idle'); assert.equal(a.alt, 0);
    assert.equal(game.stats.hits.flyingside, 1);
  }
});

test('flyingside that hits nobody stumbles as it comes down', () => {
  const lean = dist => {
    const { a, run, start } = pair({ dist });
    let t = 0;
    start('flyingside');
    run(1.5, over(a), () => { if (a.alt === 0 && a.st > 0.5) t = Math.max(t, a.pose.t); });
    assert.equal(a.state, 'idle');
    return t;
  };
  assert.ok(lean(300) > 0.7); assert.ok(lean(128) < 0.45);
});

test('dolgae that hits nobody comes down into the crouch of one that hit', () => {
  const { game, a, run, start } = pair({ dist: 300 }), { V } = game.MOVE_BY.dolgae;
  let off = Infinity;
  start('dolgae');
  run(1.5, over(a), () => { off = Math.min(off, Math.max(...Object.keys(V).map(k => Math.abs(a.pose[k] - V[k])))); });
  assert.ok(off < 0.15, 'it came no nearer to it than ' + off.toFixed(2));
});

test('a leap toward the end of its ledge comes down on the ledge', () => {
  for (const id of ['narae', 'dolgae', 'flyingside']) for (const dir of [1, -1]) {
    const { game, a, e, run, start } = pair({ dir, ledges: true }), p = game.platforms[1];
    a.x = dir > 0 ? p.x1 - 30 : p.x0 + 30; a.alt = game.groundY(a.z) - p.y; a.W = a.joints();
    e.x = a.x < game.worldW / 2 ? game.worldW - 60 : 60;
    start(id);
    let up = false;
    assert.ok(run(1.5, over(a), () => { up ||= a.aloft(); assert.ok(a.x >= p.x0 && a.x <= p.x1, id + ' past the end'); }));
    assert.ok(up, id + ' never left the ledge');
    assert.ok(Math.abs(game.groundY(a.z) - a.alt - p.y) < 0.01, id + ' ended ' + a.alt);
  }
});

test('a strike counts on its lunge only as far as its ledge goes', () => {
  const { game, a, e, inReach } = pair({ ledges: true }), p = game.platforms[1], m = game.MOVE_BY.flyingside;
  // Whether e is in reach, dist away toward dir, of a standing room short of the ledge's end on that side
  const at = (dir, room, dist) => {
    a.x = dir > 0 ? p.x1 - room : p.x0 + room; e.x = a.x + dir * dist;
    a.alt = e.alt = game.groundY(a.z) - p.y;
    return inReach(a, m, e);
  };
  for (const dir of [1, -1]) {
    assert.equal(at(dir, 64, 119), true); assert.equal(at(dir, 64, 122), false);
    assert.equal(at(dir, 90, 139.5), true);
  }
});

// The acceptance of #1102
for (const [scale, seed] of [[50, 1], [100, 2], [200, 3]]) {
  test('with only Taekwondo on at ' + scale + '%, five minutes run to knockouts, and all six moves land, none more than half the time', () => {
    const { game, window } = loadMain({ search: '?count=4&mode=ffa', random: lcg(seed), look: false });
    const props = { figurescale: v(scale), platforms: v(true) };
    for (const s of Object.keys(game.cfg.styles)) props['style' + s] = v(s === 'taekwondo');
    window.wallpaperPropertyListener.applyUserProperties(props);
    let sunk = 0, out = 0;
    for (let i = 0; i < 5 * 60 * 60; i++) {
      game.update(DT);
      for (const f of game.fighters) if (f.alive && f.W) {
        if (f.state === 'attack') for (const k in f.W) sunk = Math.max(sunk, f.W[k].y - game.groundY(f.z));
        for (const k of ['head', 'sh', 'hip']) out = Math.max(out, -f.W[k].x, f.W[k].x - game.worldW);
      }
    }
    const ids = game.MOVES.filter(m => m.style === 'taekwondo').map(m => m.id), n = ids.map(id => game.stats.hits[id] || 0);
    const told = ids.map((id, i) => id + ' ' + n[i]).join(', '), all = n.reduce((s, x) => s + x, 0);
    assert.ok(game.stats.ko > 0, 'no knockout');
    assert.ok(n.every(x => x > 0), told); assert.ok(Math.max(...n) <= all / 2, told);
    assert.ok(sunk < 2, 'a joint ' + sunk.toFixed(1) + ' under the floor'); assert.ok(out <= 0, 'a body ' + out.toFixed(1) + ' past a wall');
  });
}
