// The bomb and the hammer (issue #1014). The bomb is lobbed at a target in range, lands, burns down
// its fuse and throws everyone near it outward, its thrower too; whoever sees it land may jump back.
// The hammer is swung twice in place of bare strikes and launches whoever it hits. Both go with a
// knockout, a new round and the setting, as the other items do. The reach of both is checked with
// every other move's in tests/reach-grid.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__in = { ITEM_KINDS, ITEMS, BOMB, BOMB_FUSE, HAMMER, REACH, lob, blastOn, addProp, surfaceOf, FLOOR, WALL, propBase, setRoundOver: v => { roundOver = v; } };';

// Two fighters facing each other gap apart; both are held where they are (a hit that lasts), so only
// what the test does moves them. random 0.99: no jump, no dash, nobody heeds a bomb
function load({ random = 0.99, properties = {}, gap = 200, search, ...rest } = {}) {
  const { game, window } = loadMain({ random, search, expose: EXPOSE, look: false, ...rest,
    properties: { items: { value: true }, ...Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, { value: v }])) } });
  const [a, e] = game.fighters;
  put(a, { x: 400, target: e }); put(e, { x: 400 + gap, facing: -1, target: a });
  return { game, we: window.wallpaperPropertyListener, M: window.__in, a, e };
}
function put(f, o) {
  Object.assign(f, { z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, rot: 0, hp: 100, cool: 99, retarget: 99, held: null }, o);
  f.setState('hit'); f.dur = 99;
  f.ease = f.drawn = null; f.W = f.joints();
}
const free = (f, cool = 0) => { f.setState('idle'); f.cool = cool; };
// Lets a throw what it holds: with every style off no special of its own comes first
const throws = (game, a) => { for (const s in game.cfg.styles) game.cfg.styles[s] = false; free(a); };
const run = (game, secs, until = () => false) => {
  for (let t = 0; t < secs; t += DT) { game.update(DT); if (until()) return true; }
  return false;
};
const lit = game => game.items.find(it => it.fuse !== undefined);
// A bomb lying at x on the floor, thrown by f, its fuse at secs
const lay = (game, f, x, o) => { const it = { kind: 'bomb', x, z: 50, alt: 0, va: 0, vx: 0, t: 0, rest: true, fuse: DT / 2, by: f, ...o }; game.items.push(it); return it; };

test('a bomb and a hammer drop with the other items', () => {
  const { M } = load();
  assert.deepEqual([...M.ITEM_KINDS], ['staff', 'boomerang', 'heart', 'bomb', 'hammer']);
});

// ---------- The hammer ----------
test('a hammer picked up is swung for two strikes, launches whoever it hits, and is gone', () => {
  const { game, M, a, e } = load({ gap: 50 });
  game.spawnItem('hammer', a.W.hip.x, a.z, 0);
  game.update(DT);
  assert.equal(a.held?.kind, 'hammer');
  assert.equal(game.items.length, 0);
  for (let i = 0; i < 2; i++) {
    put(e, { x: 450, facing: -1, target: a }); put(a, { x: 400, target: e, held: a.held }); a.setState('idle');
    const m = game.withStaff(a, game.MOVE_BY.lowkick);
    assert.ok(m.hammer, 'swing ' + (i + 1) + ' is bare');
    assert.equal(m.style, 'muaythai', 'it keeps the style of the kick');
    a.startMove(m, true);
    assert.ok(run(game, m.wind + m.act, () => e.hp < 100), 'swing ' + (i + 1) + ' missed');
    assert.equal(e.state, 'launched');
    assert.ok(e.vx > 0, 'launched back at its attacker');
    run(game, 1, () => a.state !== 'attack');
  }
  game.update(DT);
  assert.equal(a.held, null);
  assert.equal(game.withStaff(a, M.HAMMER), Object.getPrototypeOf(M.HAMMER));
  assert.ok(!game.withStaff(a, game.MOVE_BY.jab).hammer);
});

test('a hammer swing is slow, and hits harder than any bare strike', () => {
  const { game, M } = load();
  const bare = game.MOVES.filter(m => !m.grab);
  assert.ok(bare.every(m => M.HAMMER.wind > m.wind && M.HAMMER.dmg > m.dmg));
});

test('a hammer holder neither meets a strike nor counters a parry with it: it is too slow for both', () => {
  const { game, a, e } = load({ gap: 40, random: 0 });
  a.held = { kind: 'hammer', n: 2 };
  free(a);
  a.parry(e, { x: 420, y: 300 });
  assert.equal(a.state, 'idle');
  a.held = null; e.x = 440;
  a.parry(e, { x: 420, y: 300 });
  assert.equal(a.state, 'attack', 'with bare hands it does counter from there');
  assert.ok(game.stats.counters === 1);
});

test('the hammer follows the style switches as the staff does', () => {
  const off = { styleboxing: false, stylemuaythai: false, styletaekwondo: false };
  const { game, a } = load({ properties: off });
  a.held = { kind: 'hammer', n: 2 };
  game.update(DT);
  assert.equal(a.held, null);
  game.spawnItem('hammer', a.W.hip.x, a.z, 0);
  game.update(DT);
  assert.equal(a.held, null);
  assert.equal(game.items.length, 1);
});

test('Items turned off in mid-swing leaves the bare strike, and drops the hammer', () => {
  const { game, we, a } = load();
  a.held = { kind: 'hammer', n: 2 };
  a.startMove(game.withStaff(a, game.MOVE_BY.jab), true);
  we.applyUserProperties({ items: { value: false } });
  assert.equal(a.held, null);
  assert.equal(a.move, game.MOVE_BY.jab);
});

// ---------- The bomb ----------
test('a bomb picked up is lobbed at a target in range, lands beside it, burns down and throws it outward', () => {
  const { game, M, a, e } = load();
  game.spawnItem('bomb', a.W.hip.x, a.z, 0);
  game.update(DT);
  assert.equal(a.held?.kind, 'bomb');
  throws(game, a);
  assert.ok(run(game, 1, () => lit(game)), 'never thrown');
  assert.equal(a.held, null);
  const it = lit(game);
  put(a, { x: 400, target: e });   // Or it walks on into the blast
  assert.ok(run(game, 2, () => it.rest), 'never landed');
  assert.ok(Math.abs(it.x - e.x) < 15, 'landed ' + (it.x - e.x) + ' from the target');
  assert.ok(it.fuse > 0.6 * M.BOMB_FUSE, 'no fuse left to see once it lies there: ' + it.fuse);
  assert.equal(e.hp, 100, 'hurt before it went off');
  assert.ok(run(game, 2, () => !game.items.includes(it)), 'never went off');
  assert.ok(e.hp < 100 && e.hp > 100 - 1.15 * Math.max(...game.MOVES.map(m => m.dmg || 0)), 'more than a heavy strike: ' + e.hp);
  assert.equal(e.state, 'launched');
  assert.equal(game.stats.hits.bomb, 1);
  assert.equal(a.hp, 100, 'the thrower was out of its reach');
});

test('a bomb throws everyone near it outward, its thrower and teammates too, and nobody farther', () => {
  const { game, M, a, e } = load({ search: '?count=4&mode=teams' });
  const [, , c, d] = game.fighters, R = M.REACH.bomb.radius;
  put(a, { x: 460 }); put(e, { x: 540 }); put(c, { x: 500 + R + 5 }); put(d, { x: 530, z: 50 + M.REACH.bomb.depth + 1 });
  lay(game, a, 500);
  game.update(DT);
  assert.ok(a.hp < 100 && a.vx < 0, 'the thrower');
  assert.ok(e.hp < 100 && e.vx > 0, 'the one on the other side');
  assert.equal(c.hp, 100); assert.equal(d.hp, 100);
  assert.equal(game.items.length, 0);
});

test('in a Boss round a bomb takes no health from the side of its thrower, but throws it (#936)', () => {
  for (const byBoss of [false, true]) {
    const { game } = load({ search: '?count=3&mode=ffa', properties: { roundrules: 'boss' } });
    const boss = game.fighters.find(f => f.boss), rest = game.fighters.filter(f => !f.boss);
    const by = byBoss ? boss : rest[0];
    game.fighters.forEach((f, i) => put(f, { x: 460 + i * 40, hp: f.maxHp }));
    lay(game, by, 500);
    game.update(DT);
    for (const f of game.fighters) {
      if (f.boss !== by.boss) { assert.ok(f.hp < f.maxHp, 'the other side'); continue; }
      assert.equal(f.hp, f.maxHp); assert.equal(f.state, 'launched');
    }
  }
});

test('a bomb whose ledge is gone when its fuse ends goes off where it lands', () => {
  const { game, a } = load();
  lay(game, a, 500);
  Object.assign(lit(game), { alt: 80, rest: false });
  game.update(DT);
  assert.ok(lit(game), 'went off in the air');
  assert.ok(run(game, 1, () => !lit(game)), 'never went off');
});

test('a bomb is lobbed onto a ledge, moving or not, and goes off there', () => {
  for (const movingplatforms of [false, true]) for (const figurescale of [50, 100, 200]) {
    const { game, M, a, e } = load({ properties: { platforms: true, movingplatforms, figurescale } });
    const p = game.platforms[0], at = 'size ' + figurescale + (movingplatforms ? ' moving' : '');
    put(e, { x: (p.x0 + p.x1) / 2, alt: game.groundY(50) - p.y, facing: -1 });
    put(a, { x: e.x + 200, facing: -1, target: e, held: { kind: 'bomb' } });
    throws(game, a);
    let low = Infinity;
    assert.ok(run(game, 1.5, () => { const it = lit(game); if (it) low = Math.min(low, game.groundY(it.z) - it.alt); return it?.rest; }), at + ': never landed');
    assert.ok(low >= 0, at + ': left the top of the screen: ' + low);
    assert.equal(M.surfaceOf(lit(game)), game.platforms[0], at + ': not on the ledge');
    assert.ok(run(game, 2, () => e.hp < 100), at + ': missed');
  }
});

test('a bomb beside a wall stays inside it, and throws its target against it', () => {
  const { game, M, a, e } = load();
  put(e, { x: M.WALL + 6, target: a }); put(a, { x: 220, facing: -1, target: e, held: { kind: 'bomb' } });
  throws(game, a);
  assert.ok(run(game, 2, () => lit(game)?.rest));
  const it = lit(game);
  assert.ok(it.x >= M.WALL);
  it.x += 25;   // The target between it and the wall
  assert.ok(run(game, 2, () => e.state === 'splat'), 'not thrown at the wall: ' + e.state);
});

test('a bomb lands clear of a prop, and breaks every one near it', () => {
  const { game, M, a, e } = load({ properties: { props: true } });
  game.props.length = 0;
  M.addProp('crate', M.FLOOR, -1, 600, 50); M.addProp('barrel', M.FLOOR, -1, 600 + 2 * M.REACH.bomb.radius, 50);
  put(e, { x: 600, z: 70, facing: -1 }); put(a, { x: 400, z: 70, target: e, held: { kind: 'bomb' } });
  throws(game, a);
  e.z = 55;
  assert.ok(run(game, 2, () => lit(game)?.rest));
  assert.ok(Math.abs(lit(game).z - 50) >= 12, 'inside the crate, at depth ' + lit(game).z);
  assert.equal(game.props.length, 2);
  run(game, 2, () => !lit(game));
  assert.deepEqual([...game.props].map(p => p.kind), ['barrel']);
});

test('whoever stands by where a bomb lands may see it and jump back out of its reach', () => {
  for (const [random, heeds] of [[0.1, true], [0.99, false]]) {
    const { game, a, e } = load({ random });
    free(e, 99);
    e.update = function (dt, hold) { this.cool = 99; return Object.getPrototypeOf(this).update.call(this, dt, hold); };
    const it = lay(game, a, 570, { alt: 0.5, va: -10, rest: false, fuse: 0.8 });
    run(game, 0.1, () => it.rest);
    assert.equal(e.evade > 0, heeds);
    run(game, 1.5, () => !game.items.includes(it));
    assert.equal(e.hp < 100, !heeds, heeds ? 'jumped back too little' : 'not hit');
  }
});

test('a lit bomb is not picked up, walked to or counted as one of the two items', () => {
  const { game, a } = load();
  const it = lay(game, a, a.W.hip.x, { fuse: 1e9 });
  run(game, 0.5);
  assert.equal(a.held, null);
  assert.ok(game.items.includes(it));
  free(a, 99); a.x = 700; game.fighters[1].x = 40;
  a.target = null;
  const it2 = lay(game, a, 800, { fuse: 1e9 });
  for (const f of game.fighters) f.hp = 1e9;
  run(game, 33);
  assert.ok(game.items.includes(it2));
  assert.ok(game.items.length > 2, 'the bombs hold the places of the drops');
});

test('a bomb is gone with a new round and with the setting, and its fuse goes out once the round is decided', () => {
  for (const end of [({ game }) => game.newRound(), ({ we }) => we.applyUserProperties({ items: { value: false } }), ({ M, game }) => { M.setRoundOver('x'); game.update(DT); }]) {
    const w = load();
    lay(w.game, w.a, 600, { fuse: 5 });
    end(w);
    assert.equal(w.game.items.length, 0);
    assert.ok(w.game.fighters.every(f => f.hp === f.maxHp));
  }
  // Wound up to throw as the setting goes off: nothing is thrown
  const { game, we, a } = load();
  a.held = { kind: 'bomb' };
  throws(game, a);
  assert.ok(run(game, 0.5, () => a.state === 'attack'));
  we.applyUserProperties({ items: { value: false } });
  assert.equal(a.state, 'idle');
  assert.equal(a.held, null);
});

test('a bomb and a hammer go with a knockout', () => {
  for (const kind of ['bomb', 'hammer']) {
    const { game, a } = load({ search: '?count=3&mode=ffa' });
    a.held = { kind, n: 2 };
    a.ko(0, 0);
    game.update(DT);
    assert.equal(a.held, null);
  }
});

test('a blast pushes a knocked-out body near it as a click does', () => {
  const { game, a, e } = load({ search: '?count=3&mode=ffa' });
  e.ko(0, 0);
  run(game, 3);
  const x = e.rag.pts.hip.x;
  lay(game, a, x - 40);
  run(game, 0.5);
  assert.ok(e.rag.pts.hip.x > x + 20, 'moved by ' + (e.rag.pts.hip.x - x));
});
