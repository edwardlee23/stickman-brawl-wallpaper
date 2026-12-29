// The bomb and the hammer (issue #1014). The bomb is lobbed at a target in range, lands, burns down
// its fuse and throws everyone near it outward, its thrower too; whoever sees it land may jump back.
// The hammer is swung twice in place of bare strikes and launches whoever it hits. Both go with a
// knockout, a new round and the setting, as the other items do. The reach of both is checked with
// every other move's in tests/reach-grid.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__in = { ITEM_KINDS, ITEMS, BOMB, BOMB_FUSE, HAMMER, REACH, lob, fall, poseJoint, blastOn, ledgeBetween, inReach, addProp, surfaceOf, FLOOR, WALL, propBase, STAFF_MOVE, MOVE_BY, withStaff, staffForms, updateItems, seekItem, heedBomb, explode, toolPoints, fk, blastThrow, breakPropsNear, pushRag, RAG_H, MOVE_FIELDS, ELEMENT, sparks, shaking: () => shake, setRoundOver: v => { roundOver = v; } };';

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

// The fighters stand gap apart, e held still and a with its back to the wall on the left, or to its ledge's end
function cornered({ gap, ledge, held = { kind: 'hammer', n: 2 }, styles = ['boxing'], seed }) {
  const { game, M, a, e } = load({ seed, random: undefined, properties: { platforms: !!ledge,
    ...Object.fromEntries(['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'].map(s => ['style' + s, styles.includes(s)])) } });
  const p = game.platforms[0], x = ledge ? p.x0 + 2 : M.WALL, alt = ledge ? game.groundY(50) - p.y : 0;
  put(e, { x: x + gap, alt, facing: -1, target: a }); put(a, { x, alt, target: e, held });
  return { game, M, a, e };
}
test('a hammer holder with its back to a wall or a ledge\'s end strikes one too near for the hammer with a bare strike, as soon as with bare hands (#1041)', () => {
  for (const styles of [['boxing'], ['boxing', 'muaythai', 'taekwondo']]) for (const ledge of [false, true]) for (const gap of [26, 34]) for (let seed = 1; seed <= 5; seed++) {
    const first = held => {
      const { game, a } = cornered({ gap, ledge, held, styles, seed });
      free(a);
      let steps = 0;
      run(game, 1, () => { steps++; return a.state === 'attack'; });
      return { steps, move: a.move?.id, left: a.held?.n };
    };
    const at = styles.length + ' styles, ' + gap + ' from ' + (ledge ? 'a ledge end' : 'the wall') + ', seed ' + seed;
    const bare = first(null), hammer = first({ kind: 'hammer', n: 2 });
    assert.ok(bare.move, at);
    assert.deepEqual(hammer, { ...bare, left: 2 }, at);
  }
});

test('a queued strike is the hammer\'s only while its target is not too near, however often it is asked (#1041)', () => {
  const { M, a, e } = load({ gap: 50 }), { MOVE_BY, HAMMER } = M;
  a.held = { kind: 'hammer', n: 2 };
  let m = M.withStaff(a, MOVE_BY.lowkick);
  assert.ok(m.hammer);
  assert.equal(M.withStaff(a, m), m, 'a new swing every step');
  for (const side of [-1, 1]) {
    e.x = a.x + side * (HAMMER.range[0] - 0.1);
    assert.equal(M.withStaff(a, m), MOVE_BY.lowkick);
    assert.equal(M.withStaff(a, MOVE_BY.lowkick), MOVE_BY.lowkick);
    e.x = a.x + side * HAMMER.range[0];
    assert.ok(M.withStaff(a, MOVE_BY.lowkick).hammer);
  }
  a.target = null;
  assert.ok(M.withStaff(a, MOVE_BY.lowkick).hammer, 'with nobody near');
  a.held = { kind: 'staff', n: 3 }; a.target = e; e.x = a.x + 0.5;
  assert.ok(M.withStaff(a, MOVE_BY.lowkick).staff, 'a staff is swung from any distance');
});

test('a teleport\'s follow-up right behind its target is a bare strike, which the hammer would pass over (#1041)', () => {
  const { game, a, e } = load({ gap: 300, random: 0 });
  a.held = { kind: 'hammer', n: 2 };
  a.startMove(game.MOVE_BY.teleport, true);
  assert.ok(run(game, 0.5, () => a.state === 'attack' && !a.move.type), 'never struck');
  assert.ok(Math.abs(a.x - e.x) < 40);
  assert.ok(!a.move.hammer);
  assert.equal(a.held.n, 2);
  assert.ok(run(game, 0.5, () => e.hp < 100), 'missed');
});

test('a combo of a hammer holder goes on with bare strikes near its target, and with the hammer farther off, one strike each (#1041)', () => {
  for (const [gap, hammer] of [[34, false], [66, true]]) {
    const { game, a, e } = load({ gap, random: 0 });
    a.held = { kind: 'hammer', n: 2 };
    a.startMove(game.MOVE_BY.lowkick, true);
    a.chain = e;
    const chained = a.chainOn();
    assert.equal(chained, true, 'at ' + gap);
    assert.equal(!!a.move.hammer, hammer, 'at ' + gap);
    assert.equal(a.held.n, hammer ? 1 : 2);
  }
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

test('a bomb and a boomerang wait for the cooldown, and for a target on about the same line of depth (#1048)', () => {
  // Whether a, holding kind, throws it at a target dz deeper, with cool to go
  const thrown = (kind, cool, dz) => {
    const { game, M, a, e } = load();
    throws(game, a);
    Object.assign(a, { held: { kind, n: 1 }, cool }); e.z = a.z + dz;
    M.updateItems(DT);
    return a.state === 'attack' && a.move === M.MOVE_BY[kind];
  };
  for (const kind of ['bomb', 'boomerang']) {
    assert.ok(thrown(kind, 0, 0), kind + ' not thrown');
    assert.ok(!thrown(kind, 0.1, 0), kind + ' thrown before its time');
    for (const side of [1, -1]) {
      assert.ok(thrown(kind, 0, 8.9 * side), kind + ' not thrown at a target ' + 8.9 * side + ' deeper');
      assert.ok(!thrown(kind, 0, 9 * side), kind + ' thrown at a target ' + 9 * side + ' deeper');
    }
  }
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

test('a bomb of its own side leaves a body as a click on the same spot does (#1032)', () => {
  const doing = {
    'with an aura': f => { f.setState('air'); f.alt = 30; f.aura = 1; },
    frozen: f => { f.setState('frozen'); f.dur = 1; },
    tumbling: f => { f.setState('launched'); f.alt = 30; f.rot = 1; },
    'in mid-move': (f, M) => { f.startMove(M.MOVE_BY.dive, true); f.alt = 30; f.rot = 0.6; f.trailOn = true; },
  };
  for (const [what, set] of Object.entries(doing)) {
    const [bomb, click] = [true, false].map(byBomb => {
      const on = {};
      const { game, M } = load({ search: '?count=3&mode=ffa', properties: { roundrules: 'boss', clickblast: true },
        window: { addEventListener: (type, fn) => { (on[type] ??= []).push(fn); } } });
      const [f, by] = game.fighters.filter(o => !o.boss);
      game.fighters.forEach((o, i) => put(o, { x: 900 + i * 60 }));
      put(f, { x: 530 });
      set(f, M); f.W = f.joints();
      const y = game.groundY(50), S = 720 / 540;
      M.sparks.length = 0;
      if (byBomb) M.explode(lay(game, by, 500));
      else for (const fn of on.pointerdown) fn({ clientX: 500 * S, clientY: y * S, button: 0, timeStamp: 1e6 });
      assert.equal(f.state, 'launched', what);
      assert.equal(f.hp, 100, what);
      const { x, alt, rot, rotV, juggle, W } = f;
      return { x, alt, rot, rotV, juggle, W, ice: M.sparks.filter(s => s.col === M.ELEMENT.ice).length,
        ...Object.fromEntries(Object.keys(M.MOVE_FIELDS).map(k => [k, f[k]])) };
    });
    assert.equal(JSON.stringify(bomb), JSON.stringify(click), what);
    assert.equal(bomb.ice > 0, what === 'frozen', what + ': the ice');
    assert.equal(bomb.rot, what === 'tumbling' ? 1 : what === 'in mid-move' ? 0.6 : 0, what + ': its turn');
    assert.equal(bomb.move, null, what);
  }
});

test('in teams, where Boss plays as Normal, a bomb takes the health it takes there (#1034)', () => {
  for (const mode of ['teams', 'teams3', 'teams4']) {
    const [normal, boss] = ['normal', 'boss'].map(roundrules => {
      const { game } = load({ search: '?count=8&mode=' + mode, properties: { roundrules } });
      const by = game.fighters[0], e = game.fighters.find(f => f.team !== by.team);
      game.fighters.forEach((f, i) => put(f, { x: 700 + i * 20 }));
      put(by, { x: 490 }); put(e, { x: 510 });
      lay(game, by, 500);
      game.update(DT);
      return [by.hp, e.hp];
    });
    assert.ok(normal.every(hp => hp < 100), mode + ': ' + normal);
    assert.deepEqual(boss, normal, mode);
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

// The left ledge of a world with Floating platforms on: its ends, and the altitude of its top at depth z
const ledgeAt = (game, z) => { const { x0, x1, y } = game.platforms[0]; return { x0, x1, top: game.groundY(z) - y }; };
test('a ledge between a bomb and a body stops the blast, and one on the bomb\'s side of it is thrown (#1042)', () => {
  // At 200%, at the back of the floor: a ledge is low enough there for a bomb on the floor to reach a body on it.
  // The height of the bomb and of the body's feet over the ledge's top, the body's x from the bomb's, and the
  // bomb's x from the ledge's right end
  for (const [name, bomb, feet, dx, from, thrown] of [
    ['on it, one beside it', 0, 0, 30, -60, true], ['on it, one in the air over it', 0, 30, 30, -60, true],
    ['on it, one under it', 0, 'floor', 0, -60, false], ['on it, one in the air under it', 0, -20, 30, -60, false],
    ['on it, one under and past its end', 0, 'floor', 70, -10, false],
    ['under it, one on it', 'floor', 0, 20, -60, false], ['under it, one in the air under it', 'floor', -20, 30, -60, true],
    ['under it, one jumping over it', 'floor', 3, 10, -60, false], ['under it, one on the floor', 'floor', 'floor', 30, -60, true],
    ['on the floor past its end, one on it', 'floor', 0, -20, 15, false],
    ['on the floor past its end, one in the air past it too', 'floor', 3, -10, 30, true],
  ]) {
    const { game, M, a, e } = load({ properties: { platforms: true, figurescale: 200 } }), { x1, top } = ledgeAt(game, 0);
    const alt = h => (h === 'floor' ? 0 : top + h), x = x1 + from;
    put(a, { x: 500 }); put(e, { x: x + dx, z: 0, alt: alt(feet) });
    const it = lay(game, a, x, { z: 0, alt: alt(bomb) }), c = e.bodyPoint();
    assert.ok(Math.hypot(c.x - x, c.y - (game.groundY(0) - it.alt)) < M.REACH.bomb.radius, name + ': out of reach anyway');
    game.update(DT);
    assert.equal(e.hp < 100, thrown, name);
  }
});

test('a ledge is between two feet only from its top down, and to its very ends (#1042)', () => {
  const { game, M } = load({ properties: { platforms: true } }), { x0, x1, y } = game.platforms[0];
  const both = (A, B) => { assert.equal(M.ledgeBetween(A, B), M.ledgeBetween(B, A)); return M.ledgeBetween(A, B); };
  for (const [end, out] of [[x0, -1], [x1, 1]]) {
    assert.ok(both({ x: end, y }, { x: end + 50 * out, y: y + 50 }), 'standing at the end');
    assert.ok(!both({ x: end + 0.1 * out, y }, { x: end + 50 * out, y: y + 50 }));
    // The line from 40 over it to 40 under it goes through it halfway
    assert.ok(both({ x: end + 29 * out, y: y - 40 }, { x: end - 31 * out, y: y + 40 }));
    assert.ok(!both({ x: end + 31 * out, y: y - 40 }, { x: end - 29 * out, y: y + 40 }));
  }
  const x = (x0 + x1) / 2;
  // Within half a unit of its top is on it, as everywhere else
  assert.ok(!both({ x, y }, { x: x + 9, y: y + 0.5 }));
  assert.ok(both({ x, y: y + 0.5 }, { x: x + 9, y: y + 0.6 }));
  assert.ok(!both({ x, y: y + 0.6 }, { x: x + 9, y: y + 60 }));
});

test('a blast goes through no ledge to a prop or a knocked-out body, and reaches those on its side (#1042)', () => {
  for (const onLedge of [true, false]) {
    const { game, M, a, e } = load({ search: '?count=3&mode=ffa', properties: { platforms: true, props: true } }), { x0, x1, top } = ledgeAt(game, 50), x = (x0 + x1) / 2;
    game.fighters.forEach(f => put(f, { x: 1000 }));
    game.props.length = 0;
    M.addProp('crate', game.platforms[0], 1, x + 40, 50); M.addProp('barrel', M.FLOOR, 1, x + 40, 50);
    // One body lies on the ledge, one under it on the floor
    const c = game.fighters[2];
    put(e, { x: x - 40, alt: top }); put(c, { x: x - 40 });
    for (const f of [e, c]) { f.ko(0, 0); for (const o of Object.values(f.rag.pts)) { o.x = o.px = x - 40; o.y = o.py = game.groundY(50) - f.alt - 5; } f.rag.age = 20; }
    lay(game, a, x, { alt: onLedge ? top : 0 });
    M.explode(game.items[0]);
    assert.deepEqual([...game.props].map(p => p.kind), [onLedge ? 'barrel' : 'crate']);
    const pushed = f => Object.values(f.rag.pts).some(o => o.px !== o.x || o.py !== o.y);
    assert.deepEqual([pushed(e), pushed(c)], [onLedge, !onLedge]);
  }
});

test('no bomb is thrown that would come down on another surface than its target\'s (#1042)', () => {
  let same = 0, other = 0;
  for (const figurescale of [100, 200]) for (const from of [-280, -200, -130, 130, 200, 280]) for (let k = 0; k <= 10; k++) for (const over of [0, 60]) {
    const { game, M, a, e } = load({ properties: { platforms: true, figurescale } }), p = game.platforms[0];
    put(e, { x: p.x0 - 30 + (p.x1 - p.x0 + 60) * k / 10, alt: over && game.groundY(50) - p.y + over }); put(a, { x: e.x + from, facing: -Math.sign(from), target: e });
    if (a.x < 20 || a.x > game.worldW - 20) continue;
    const it = M.lob(a, e, M.poseJoint(a, ...M.REACH.bomb.aims[0].slice(0, 2)));
    while (!it.rest) M.fall(it, DT);
    // One in the air is over the ledge when its feet are
    const under = over && e.x >= p.x0 && e.x <= p.x1 ? p : M.FLOOR, lands = M.surfaceOf(it) === under;
    if (lands) same++; else other++;
    if (!lands) assert.ok(!M.inReach(a, M.BOMB, e), 'thrown from ' + a.x + ' at ' + e.x + ', size ' + figurescale + ', ' + over + ' up');
    else if (!over) assert.ok(M.inReach(a, M.BOMB, e), 'not thrown from ' + a.x + ' at ' + e.x + ', size ' + figurescale);
  }
  assert.ok(same > 20 && other > 10, same + ' come down there, ' + other + ' elsewhere');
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
  const fizzles = ({ M, game }) => { M.setRoundOver('x'); M.updateItems(DT); };
  for (const end of [({ game }) => game.newRound(), ({ we }) => we.applyUserProperties({ items: { value: false } }), fizzles]) {
    const w = load();
    lay(w.game, w.a, 600, { fuse: 5 });
    w.game.fx.length = 0;
    end(w);
    assert.equal(w.game.items.length, 0);
    if (end === fizzles) assert.ok(w.game.fx.some(o => o.type === 'puff'), 'no smoke as its fuse goes out');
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
  const { game, M, a, e } = load({ search: '?count=3&mode=ffa' });
  e.ko(0, 0);
  run(game, 3);
  const x = e.rag.pts.hip.x;
  lay(game, a, x - 40, { z: e.z + M.REACH.bomb.depth + 1 });
  run(game, 0.5);
  assert.ok(Math.abs(e.rag.pts.hip.x - x) < 1, 'too deep to reach');
  lay(game, a, x - 40, { z: e.z });
  run(game, 0.5);
  assert.ok(e.rag.pts.hip.x > x + 20, 'moved by ' + (e.rag.pts.hip.x - x));
});

test('the numbers the fight was tuned with: a bomb and a hammer hit about as hard as a heavy strike', () => {
  const { M } = load(), { BOMB, HAMMER, REACH } = M;
  assert.deepEqual([...BOMB.range, BOMB.dmg, M.BOMB_FUSE, REACH.bomb.radius, REACH.bomb.depth], [120, 290, 14, 0.8, 110, 40]);
  assert.deepEqual([HAMMER.wind, HAMMER.act, HAMMER.rec, HAMMER.dmg, HAMMER.push, HAMMER.lunge], [0.42, 0.14, 0.45, 18, 110, 14]);
  assert.deepEqual([REACH.hammer.depth, REACH.hammer.alt, REACH.hammer.pad], [16, 35, 5]);
  // From where its arc no longer passes over a body to where its head comes down
  assert.equal(HAMMER.range[0], 40);
  const head = M.toolPoints(M.fk(HAMMER.A), HAMMER)[0].x;
  assert.ok(Math.abs(HAMMER.range[1] - head - 17.8) < 1e-9, HAMMER.range + ' for a head ' + head + ' out');
  // It hits with its head, its middle and its grip
  const H = M.fk(HAMMER.A), [tip, middle, grip] = M.toolPoints(H, HAMMER);
  assert.ok(Math.abs(Math.hypot(tip.x - H.hF.x, tip.y - H.hF.y) - 25) < 1e-9);
  assert.deepEqual([grip.x, grip.y], [H.hF.x, H.hF.y]);
  assert.ok(Math.abs(middle.x - (tip.x + grip.x) / 2) < 1e-9);
  assert.deepEqual(Object.values(M.ITEMS).map(k => k.half), [18, 9, 9, 9, 17]);   // What props keep clear of
  assert.ok(M.toolPoints(M.fk(HAMMER.W), HAMMER)[0].y < M.fk(HAMMER.W).head.y, 'swung from overhead');
});

test('any other strike becomes a staff swing that reaches as far as the target is', () => {
  for (const random of [0, 0.35, 0.7, 0.99]) {
    const { M, a } = load({ random }), { STAFF_MOVE } = M;
    a.held = { kind: 'staff', n: 3 };
    for (let dist = 0; dist < 140; dist += 2) {
      const swing = M.withStaff(a, M.MOVE_BY.lowkick, dist);
      const reaches = Object.values(STAFF_MOVE).filter(m => dist >= m.range[0] && dist <= m.range[1]);
      const any = reaches.length ? reaches : Object.values(STAFF_MOVE);
      assert.equal(Object.getPrototypeOf(swing), any[Math.floor(random * any.length)], 'at ' + dist);
    }
  }
});

test('a tool turns only a bare strike into its swings: no special, throw or swing it made already', () => {
  const { M, a } = load(), { MOVE_BY } = M;
  a.held = { kind: 'staff', n: 3 };
  assert.equal(M.staffForms(a, MOVE_BY.lowkick).length, 4);
  for (const m of [null, MOVE_BY.fireball, MOVE_BY.seoinage, M.STAFF_MOVE.jab]) assert.deepEqual([...M.staffForms(a, m)], [m]);
});

test('the thrower waits for its own bomb instead of walking into it, and nobody else does', () => {
  for (const [name, vx, x, by, want] of [['toward it', 100, 400, 'a', 70], ['away from it', -100, 400, 'a', -100], ['from out of its reach', 100, 345, 'a', 100], ['slowly', 10, 400, 'a', 0], ['toward another\'s', 100, 400, 'e', 100]]) {
    const { game, M, a, e } = load();
    put(a, { x, vx }); put(e, { x: 900 }); a.setState('idle'); a.vx = vx;
    lay(game, { a, e }[by], 500, { fuse: 0.5 });
    M.seekItem(a, DT);
    assert.ok(Math.abs(a.vx - want) < 1e-9, name + ': ' + a.vx);
  }
});

test('half of those near a bomb heed it, once each, and stop their dash', () => {
  for (const [random, heeds] of [[0.45, true], [0.55, false]]) {
    const { game, M, a, e } = load({ random });
    put(e, { x: 560 }); e.setState('idle'); e.dash = 0.5; e.trailOn = true;
    lay(game, a, 500);
    M.heedBomb(lit(game));
    assert.equal(e.evade > 0, heeds);
    if (!heeds) { assert.equal(e.vx, 0); continue; }
    // Fast enough to come to rest 10 past its reach as it slows, at 500 px/s a second
    assert.ok(Math.abs(e.vx - Math.sqrt(2 * 500 * 60)) < 1e-6 && Math.abs(e.evade - e.vx / 500) < 1e-9);
    assert.equal(e.dash, 0); assert.equal(e.trailOn, false);
    const v = e.vx = 5; M.heedBomb(lit(game));
    assert.equal(e.vx, v, 'one jumping back already jumps again');
    e.evade = 0; e.x = 500 - 20; M.heedBomb(lit(game));
    assert.equal(e.vx, -Math.sqrt(2 * 500 * 100), 'to the side it stands on');
    e.evade = 0; e.x = 500 + 5; M.heedBomb(lit(game));
    assert.equal(e.vx, 320, 'no faster than this');
  }
});

test('a bomb lands still, and going off it shakes the ground, with a ring as wide as its reach and smoke', () => {
  const { game, M, a, e } = load();
  const it = M.lob(a, e, a.W.hF);
  assert.ok(it.vx > 0 && it.t === 0);
  const top = it.alt + it.va ** 2 / 1400;   // Over the hand it leaves, the higher end of the flight
  assert.ok(Math.abs(top - it.alt - 50) < 1e-9, 'its arc is ' + (top - it.alt) + ' high');
  game.items.push(it);
  assert.ok(run(game, 2, () => it.rest));
  assert.equal(it.vx, 0); assert.equal(it.va, 0);
  assert.ok(Math.abs(it.x - e.x) < 4 && Math.abs(it.fuse - M.BOMB_FUSE) < 0.04, 'at ' + it.x + ', its fuse at ' + it.fuse);
  game.fx.length = 0; a.x = e.x = -900;   // Out of its reach, so every effect is its own
  a.W = a.joints(); e.W = e.joints();
  M.explode(it);
  const [quake, ring] = game.fx.filter(o => o.type === 'ring').map(o => [o.x, o.r0, o.r1, o.dur, o.w]);
  assert.deepEqual([quake, ring], [[it.x, 6, 90, 0.4, 3], [it.x, 8, M.REACH.bomb.radius, 0.35, 5]]);
  assert.ok(game.fx.some(o => o.type === 'puff'), 'no smoke');
  assert.ok(M.shaking() > 0);
});

test('a blast throws a body away from it, harder the closer it is, and higher the more it is over it', () => {
  const { M } = load(), near = (o, vx, va) => assert.ok(Math.abs(o.vx - vx) < 1e-9 && Math.abs(o.va - va) < 1e-9, JSON.stringify(o));
  near(M.blastThrow(50, 0, 50, 100), 530, 230);
  near(M.blastThrow(-50, 0, 50, 100), -530, 230);
  near(M.blastThrow(30, -40, 50, 100), 530, 598);      // Up and over
  near(M.blastThrow(3, -50, 50, 100), 530, 690);
  assert.equal(M.blastThrow(0, 0, 0, 100).va, 350);    // Right in it
  near(M.blastThrow(30, 40, 50, 100), 530, 138);       // Below it: still off its feet
});

test('a bomb is lobbed beside a prop in front of its target, and stays under the top of a low screen', () => {
  const { game, M, a, e } = load({ properties: { props: true, figurescale: 200 }, width: 640, height: 300 });
  game.props.length = 0;
  M.addProp('crate', M.FLOOR, 1, e.x, 50);
  const it = M.lob(a, e, { x: a.x, y: 40 });
  assert.ok(Math.abs(it.z - 50) >= 12, 'in the crate, at depth ' + it.z);
  // The drawn bomb's middle comes no nearer to the top than its own width
  assert.ok(Math.abs(game.groundY(it.z) - it.alt - it.va ** 2 / 1400 - 13) < 1e-9);
  // Thrown from the very top, it still rises a little: a flight, not a root of less than nothing
  const high = M.lob(a, e, { x: a.x, y: 5 });
  assert.ok(Math.abs(high.va ** 2 / 1400 - 1) < 1e-9);
});

test('a bomb flies straight over a prop on its way', () => {
  const { game, M, a, e } = load({ properties: { props: true } });
  game.props.length = 0;
  M.addProp('crate', M.FLOOR, 1, 500, 50);
  const it = M.lob(a, e, a.W.hF), { x, z, fuse } = it, vx = it.vx;
  game.items.push(it);
  assert.ok(run(game, 2, () => { if (!it.rest) { assert.equal(it.z, z); assert.ok(Math.abs(it.x - x - vx * (fuse - it.fuse)) < 1e-6); } return it.rest; }));
});

test('a bomb that goes off takes no other item with it', () => {
  const { game, a, e } = load();
  a.x = e.x = -900; a.W = a.joints(); e.W = e.joints();
  lay(game, a, 500); game.items.push({ kind: 'staff', x: 700, z: 50, alt: 0, va: 0, t: 0, rest: true });
  game.update(DT);
  assert.deepEqual([...game.items].map(it => it.kind), ['staff']);
});

test('a blast breaks a prop when its middle is in reach', () => {
  const { game, M } = load({ properties: { props: true } });
  const breaks = off => {
    game.props.length = 0;
    M.addProp('crate', M.FLOOR, 1, 400, 50);
    const p = game.props[0], R = { depth: 40, radius: 100 };
    M.breakPropsNear(p.x - Math.sqrt(100 ** 2 - (p.h / 2) ** 2) - off, M.propBase(p), p.z, R);
    return !game.props.length;
  };
  assert.ok(breaks(-0.1)); assert.ok(!breaks(0.1));
});

test('a blast reaches a prop from the height of its middle, within its reach in depth, and flings the planks away (#1048)', () => {
  const { game, M } = load({ properties: { props: true } });
  // Breaks a crate at x 400 from dx beside its middle, at the height of it, dz deeper: which way the first
  // planks fly after those that go back, or 0 for a crate that stands
  const blast = (dx, dz) => {
    game.props.length = 0; game.fx.length = 0;
    M.addProp('crate', M.FLOOR, 1, 400, 50);
    const p = game.props[0];
    M.breakPropsNear(p.x + dx, M.propBase(p) - p.h / 2, p.z + dz, { depth: 20, radius: 100 });
    return game.props.length ? 0 : Math.sign(game.fx.find(o => o.type === 'planks').bits[1].vx);
  };
  assert.deepEqual([[-99.9, 0], [99.9, 0], [-100, 0], [-50, 20], [50, -20], [-50, 20.1], [50, -20.1]].map(([dx, dz]) => blast(dx, dz)), [1, -1, 0, 1, -1, 0, 0]);
});

test('a blast pushes a body\'s points away and up, and wakes one at rest', () => {
  const { M } = load();
  const pts = { near: { x: 150, y: 100, px: 150, py: 100 }, far: { x: 201, y: 100, px: 201, py: 100 } }, r = { pts, age: 9 };
  M.pushRag(r, 100, 100, 100);
  const h = M.RAG_H;
  assert.ok(Math.abs(pts.near.px - (150 - 600 * h)) < 1e-9 && Math.abs(pts.near.py - (100 + 250 * h)) < 1e-9, JSON.stringify(pts));
  assert.equal(pts.far.px, 201);
  assert.equal(r.age, 3.5);
  r.age = 1; M.pushRag(r, 100, 100, 100); assert.equal(r.age, 1);
});

// ---------- How they look ----------
// What draw(M) puts on the canvas: each line and circle as [name, its numbers, stroke color, width, fill color]
function strokes(draw) {
  const calls = [], at = {};
  const ctx = new Proxy({}, {
    get: (_, k) => (...n) => { if (['moveTo', 'lineTo', 'arc', 'bezierCurveTo'].includes(k)) calls.push([k, n, at.strokeStyle, at.lineWidth, at.fillStyle]); return { addColorStop() {} }; },
    set: (_, k, v) => { at[k] = v; return true; },
  });
  const { game, window } = loadMain({ ctx, expose: 'window.__draw = { ITEMS, drawItems, drawBomb, drawHammer, ink, WOOD, ELEMENT, BOMB_COL };' });
  calls.length = 0;
  draw(window.__draw, game);
  return { calls, M: window.__draw };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ', not ' + b);
const lines = calls => calls.flatMap((c, i) => (c[0] === 'moveTo' ? [{ from: c[1], to: calls[i + 1][1], col: calls[i + 1][2], w: calls[i + 1][3] }] : []));

test('a lit bomb has a spark at the end of a fuse that shortens, and turns red just before it goes off', () => {
  const look = it => { const { calls, M } = strokes(M => M.drawBomb(100, 50, it)); return { M, body: calls.find(c => c[0] === 'arc'), all: lines(calls) }; };
  const cold = look(undefined);
  assert.equal(cold.all.length, 1, 'only its fuse');
  assert.equal(cold.body[4], cold.M.BOMB_COL);
  assert.deepEqual(cold.body[1], [100, 50, 6.5, 0, Math.PI * 2]);
  assert.deepEqual([cold.body[2], cold.body[3], cold.all[0].col], [cold.M.ink('#ffffff'), 1.2, cold.M.ink(cold.M.WOOD)]);
  const early = look({ fuse: 2, t: 0 }), half = look({ fuse: 0.4, t: 0 }), last = look({ fuse: 0.3, t: 0 });
  assert.deepEqual(early.all[0].to, cold.all[0].to, 'whole until it lies there');
  assert.ok(half.all[0].to[1] > early.all[0].to[1] && last.all[0].to[1] > half.all[0].to[1], 'the fuse burns down');
  assert.equal(half.body[4], half.M.BOMB_COL);
  assert.notEqual(last.body[4], last.M.BOMB_COL);
  // Four strokes across the fuse's end, evenly round it, each 8 long as it lights
  const spark = half.all.slice(1), tip = half.all[0].to;
  assert.equal(spark.length, 4);
  spark.forEach((s, k) => {
    near((s.from[0] + s.to[0]) / 2, tip[0]); near((s.from[1] + s.to[1]) / 2, tip[1]);
    near(s.to[0] - tip[0], 4 * Math.cos(k * Math.PI / 4)); near(s.to[1] - tip[1], 4 * Math.sin(k * Math.PI / 4));
    assert.equal(s.col, half.M.ink(half.M.ELEMENT.fire)); assert.equal(s.w, 1.5);
  });
});

test('a bomb is carried in the front hand, and a hammer has its head across the end of its handle', () => {
  const held = strokes(M => M.ITEMS.bomb.hold({ hF: { x: 100, y: 50 } })).calls.find(c => c[0] === 'arc');
  assert.deepEqual(held[1].slice(0, 2), [100, 46]);
  const [handle, head] = lines(strokes(M => M.drawHammer({ x: 10, y: 20 }, { x: 40, y: 20 })).calls);
  assert.deepEqual([handle.from, handle.to], [[10, 20], [40, 20]]);
  assert.deepEqual([head.from, head.to], [[40, 11], [40, 29]]);
  assert.ok(head.w > 3 * handle.w && head.col !== handle.col);
  const wood = strokes(() => {}).M;
  assert.equal(handle.col, wood.ink(wood.WOOD));
});

test('an item at rest bobs, but a lit bomb lies still', () => {
  const middle = o => strokes((D, game) => {
    game.items.push({ kind: 'bomb', x: 300, z: 50, alt: 0, va: 0, rest: true, ...o });
    D.drawItems();
    return game;
  }).calls.find(c => c[0] === 'arc')[1][1];
  const low = middle({ t: 0 });
  assert.ok(Math.abs(middle({ t: Math.PI / 6 }) - low + 3) < 1e-9);
  for (const t of [0, 0.3, 0.7]) assert.equal(middle({ t, fuse: 0.5 }), low);
});

// The poses (head, front hand and elbow, back hand, front knee and foot, back knee and foot) and the
// lines (from, to, width) as they were looked at in Chrome, to a tenth of a pixel
const LOOK = {
  W: '-7,-88.2 -8.6,-108.1 -2.7,-92.1 2.1,-104.3 9.6,-21.9 11.8,0 -8.6,-21.4 -22.7,-4.6',
  A: '24.6,-79.8 46.3,-50.4 31.6,-58.8 47.9,-60.3 12.4,-21.6 16.8,0 -12.4,-21.6 -26.6,-4.7',
  F: '30.3,-75.2 45.7,-41 33.5,-52.8 48.3,-48.4 13.3,-21.8 16.6,0 -13.3,-21.8 -28.3,-5.7',
  bomb: ['2 -5.5 9 -12.5 1.6'],
  lying: ['-15 4 10 -2 2.5', '7.9 -10.8 12.1 6.8 9'],
  held: ['-5.3 -5.3 17.7 17.7 2.5', '24 11.3 11.3 24 9'],
  heart: ['0 6', '-9 -1 -5 -8 0 -3', '5 -8 9 -1 0 6'], rim: 1.2,
  boomerang: ['-5.9 -3.8', '0 0', '5.9 -3.8'],
  spark: ['13.7 -14.7 4.3 -10.3 1.5', '13.9 -10.7 4.1 -14.3 1.5', '11.2 -7.8 6.8 -17.2 1.5', '7.2 -7.6 10.8 -17.4 1.5'],
};
test('the items look as they were drawn', () => {
  const r = v => Math.round(v * 10) / 10, { M } = load(), at = ls => ls.map(l => [...l.from, ...l.to, l.w].map(r).join(' '));
  const swing = k => { const J = M.fk(M.HAMMER[k]); return ['head', 'hF', 'eF', 'hB', 'kF', 'fF', 'kB', 'fB'].map(j => r(J[j].x) + ',' + r(J[j].y)).join(' '); };
  const J = { hF: { x: 0, y: 0 }, eF: { x: -10, y: -10 } };
  const curve = strokes(D => D.ITEMS.heart.draw(0, 0)).calls;
  const got = {
    W: swing('W'), A: swing('A'), F: swing('F'),
    bomb: at(lines(strokes(D => D.drawBomb(0, 0)).calls)), lying: at(lines(strokes(D => D.ITEMS.hammer.draw(0, 0)).calls)),
    held: at(lines(strokes(D => D.ITEMS.hammer.hold(J)).calls)),
    heart: curve.map(c => c[1].join(' ')), rim: curve.at(-1)[3],
    boomerang: strokes(D => D.ITEMS.boomerang.hold(J)).calls.map(c => c[1].map(r).join(' ')),
    spark: at(lines(strokes(D => D.drawBomb(0, 0, { fuse: 9, t: 0.3 })).calls).slice(1)),
  };
  assert.deepEqual(got, LOOK);
});
