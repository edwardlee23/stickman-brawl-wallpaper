// Each main style stands and waits in a way of its own, and wears the head gear that goes with it (#1167).
// Drawn only: the game keeps GUARD, so a seed gives the fight it gave without the stances.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const v = (value) => ({ value });
const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
const swap = (src, from, to) => { assert.ok(src.includes(from), from); return src.replace(from, () => to); };
// Nobody in idle chooses anything: each keeps the target and the speed a test gives it
const STAND = (src) => swap(src, "case 'idle': this.updIdle(dt); break;", "case 'idle': break;");
const NO_STANCE = (src) => swap(src, 'addStance(p, k = 1) {', 'addStance(p, k = 1) { return p;');
const BONES = [['hip', 'sh', 34], ['sh', 'eF', 17], ['eF', 'hF', 17], ['sh', 'eB', 17], ['eB', 'hB', 17], ['hip', 'kF', 22], ['kF', 'fF', 22], ['hip', 'kB', 22], ['kB', 'fB', 22]];

// Ten fighters, one of each main style, facing right with a target, who choose nothing
function startTen({ signature = true, patch = STAND, properties = {}, ...more } = {}) {
  const listeners = {};
  const l = loadMain({
    search: '?count=10&mode=ffa&seed=7', patch, window: { addEventListener: (type, f) => (listeners[type] ||= []).push(f) },
    properties: { signaturestyles: v(signature), ...properties }, expose: 'window.__in = { get S() { return S; } };', ...more,
  });
  const ready = () => l.game.fighters.forEach((f, i, all) => Object.assign(f, { facing: 1, vx: 0, vz: 0, target: all[(i + 1) % 10] }));
  ready();
  const press = (at, type = 'pointerdown') => { for (const f of listeners[type]) f({ button: 0, buttons: 1, pointerId: 1, timeStamp: 0, clientX: at.x * l.window.__in.S, clientY: at.y * l.window.__in.S }); };
  return {
    ...l, ready, press, of: (style) => l.game.fighters.find((f) => f.main === style),
    step: (n = 1, each = () => {}) => { for (let i = 0; i < n; i++) { l.game.update(DT); each(i); } },
  };
}
// f's drawn joints from its hip, with the floor's height as y 0
const shape = (f, game) => Object.fromEntries(Object.entries(f.V).map(([k, p]) => [k, { x: p.x - f.V.hip.x, y: p.y - game.groundY(f.z) }]));
const farthest = (A, B) => Math.max(...Object.keys(A).map((k) => Math.hypot(A[k].x - B[k].x, A[k].y - B[k].y)));

for (const [name, search, properties] of [
  ['ten on ledges, with items', '?count=10&mode=ffa&seed=7', { platforms: v(true), movingplatforms: v(true), items: v(true) }],
  ['teams with a boss', '?count=8&mode=teams&seed=7', { roundrules: v('boss'), props: v(true) }],
]) {
  test('a seed gives the same fight, step for step, with and without the stances: ' + name, () => {
    const run = (patch) => {
      const { game, context } = loadMain({ search, seed: 7, entrance: true, patch, properties: { reducemotion: v(false), signaturestyles: v(true), ...properties } });
      const fight = [], seen = [];
      for (let i = 0; i < 1800; i++) {
        if (i % 450 === 449) game.newRound();
        game.update(DT);
        fight.push(JSON.stringify([context.__seed, game.roundOver, game.stats, game.score,
          game.fighters.map((f) => [f.state, f.st, f.move?.id, f.x, f.z, f.alt, f.vx, f.va, f.rot, f.hp, f.facing, f.cool, f.pose, f.W]),
          game.shots.map((s) => [s.x, s.y]), game.items.map((it) => [it.kind, it.x, it.alt]), game.fx.length]));
        seen.push(JSON.stringify(game.fighters.map((f) => f.V)));
      }
      return { fight, seen };
    };
    const on = run(), off = run(NO_STANCE);
    assert.equal(on.fight.findIndex((s, i) => s !== off.fight[i]), -1, 'the fights part');
    assert.ok(on.seen.filter((s, i) => s !== off.seen[i]).length > 900, 'they are drawn the same');
  });
}

test('ten main styles stand in ten ways that can be told apart, on both feet and on whole bones', () => {
  const { game, step } = startTen();
  step(90);
  const shapes = new Map();
  // Over the time of a few sways
  step(150, () => {
    for (const f of game.fighters) {
      const J = shape(f, game);
      for (const [a, b, len] of BONES) assert.ok(Math.abs(Math.hypot(J[a].x - J[b].x, J[a].y - J[b].y) - len) < 0.01, f.main + ' ' + a + '-' + b);
      assert.ok(Math.abs(J.fB.y) < 1.5, f.main + ': its back foot is at ' + J.fB.y.toFixed(1));
      assert.ok(Math.abs(J.fF.y) < (f.main === 'muaythai' ? 12 : 0.9), f.main + ': its front foot is at ' + J.fF.y.toFixed(1));
      shapes.set(f.main, [...(shapes.get(f.main) ?? []), J]);
    }
  });
  assert.deepEqual([...shapes.keys()].sort(), [...STYLES].sort());
  for (const a of STYLES) for (const b of STYLES) {
    if (a < b) assert.ok(shapes.get(a).every((J, i) => farthest(J, shapes.get(b)[i]) > 14), a + ' and ' + b + ' look alike');
  }
  // What each is known by
  const all = (style) => shapes.get(style), at = (style) => all(style).at(-1), wide = (J) => J.fF.x - J.fB.x;
  const lowest = ['sumo', 'ninjutsu', 'wrestling', 'capoeira'];
  for (const s of STYLES) assert.equal(at(s).hip.y > -34, lowest.includes(s), s + "'s hip is at " + at(s).hip.y.toFixed(1));
  assert.ok(at('sumo').kB.x < -18 && at('sumo').kF.x > 18, 'its knees are not turned out');
  assert.ok(wide(at('sumo')) > 45 && at('sumo').hF.x > 25 && at('sumo').hB.x < -20);
  for (const k of ['hF', 'hB']) {
    assert.ok(Math.hypot(at('boxing')[k].x - at('boxing').head.x, at('boxing')[k].y - at('boxing').head.y) < 15, 'a fist off the chin');
    assert.ok(at('muaythai')[k].y < at('muaythai').sh.y - 12);
    for (const s of ['judo', 'wrestling']) assert.ok(at(s)[k].x - at(s).sh.x > 13, s + ' does not reach forward');
  }
  assert.ok(at('wrestling').hF.y > at('judo').hF.y + 30, 'they reach at one height');
  assert.ok(at('ninjutsu').hB.x < at('ninjutsu').sh.x - 20);
  assert.ok(at('taekwondo').sh.x < -5 && wide(at('taekwondo')) > 32);
  // And how each moves in it
  const range = (style, of) => Math.max(...all(style).map(of)) - Math.min(...all(style).map(of));
  assert.ok(Math.min(...all('muaythai').map((J) => J.fF.y)) < -7, 'its front foot does not tap');
  for (const [style, least, of] of [['taekwondo', 2.5, (J) => J.hip.y], ['boxing', 3, (J) => J.head.x], ['capoeira', 8, (J) => J.hF.x]]) {
    assert.ok(range(style, of) > least, style + ' moves by ' + range(style, of).toFixed(1));
  }
});

test('without Signature styles they all stand in the guard', () => {
  const { game, step } = startTen({ signature: false });
  step(90);
  for (const f of game.fighters) assert.equal(f.stance.w, 0);
});

test('a stance is taken up and left with no jump, and a strike is drawn where it hits', () => {
  const { game, step, ready } = startTen();
  const was = new Map();
  const smooth = (most, what) => () => {
    for (const f of game.fighters) {
      const d = was.has(f) ? farthest(was.get(f), f.V) : 0;
      assert.ok(d < most, f.main + ' ' + what + ': a joint moves ' + d.toFixed(1));
      was.set(f, f.V);
    }
  };
  step(3);
  for (const f of game.fighters) assert.ok(Math.abs(f.stance.w - 0.36) < 0.01, f.main + ' has ' + f.stance.w.toFixed(2) + ' of its stance after 0.05 s');
  step(57, smooth(12, 'taking it up'));
  for (const f of game.fighters) assert.ok(f.stance.w > 0.95, f.main);
  // Into a block, whose pose alone moves a hand by up to 8
  for (const f of game.fighters) { f.setState('block'); f.dur = 1; }
  step(3, smooth(24, 'leaving it'));
  for (const f of game.fighters) assert.ok(Math.abs(f.stance.w - 0.5) < 0.02, f.main + ' has ' + f.stance.w.toFixed(2) + ' left after 0.05 s');
  step(7, smooth(24, 'leaving it'));
  for (const f of game.fighters) assert.equal(f.stance.w, 0, f.main);
  // A special has no moment to be drawn at the hit by: it leaves the stance at the same pace
  game.newRound(); ready();
  step(60);
  for (const f of game.fighters) f.startMove(game.SUPER.find((o) => o.id === 'beam'));
  step(3);
  for (const f of game.fighters) assert.ok(Math.abs(f.stance.w - 0.5) < 0.02, f.main + ' casts at once');
  for (const id of ['jab', 'roundhouse', 'uppercut']) {
    const m = game.MOVES.find((o) => o.id === id);
    game.newRound(); ready();
    step(60);
    for (const f of game.fighters) f.startMove(m);
    step(Math.floor(m.wind / DT + 1e-9), () => { for (const f of game.fighters) if (f.st < m.wind / 3) assert.ok(f.stance.w > 0, 'at once'); });
    for (const f of game.fighters) assert.equal(f.stance.w, 0, f.main + ' strikes in its stance');
  }
});

test('a flinch out of the stance, and a fall turned the other way, ease from where the body was drawn', () => {
  const { game, step, ready } = startTen();
  for (const [what, most, change] of [
    ['hit', 18, (f) => { f.setState('hit'); f.dur = 0.4; }],
    ['knocked flat', 35, (f) => { f.setState('down'); f.facing = -1; f.rot = Math.PI / 2; f.fallSign = 1; }],
  ]) {
    game.newRound(); ready();
    step(60);
    const was = game.fighters.map((f) => f.V);
    game.fighters.forEach(change);
    step();
    game.fighters.forEach((f, i) => {
      assert.ok(f.ease, f.main + ' does not ease');
      const d = farthest(was[i], f.V);
      assert.ok(d < most, f.main + ', ' + what + ', moves ' + d.toFixed(1));
    });
  }
});

test('a walk keeps the stance, a dash, a taunt and the pose of a winner do not, and ice holds it', () => {
  const { game, step, ready } = startTen();
  const weights = () => game.fighters.map((f) => f.stance.w);
  const all = (test, what) => assert.ok(weights().every(test), what + ': ' + weights().map((w) => w.toFixed(2)));
  const again = () => { game.newRound(); ready(); step(60); };
  step(60);
  for (const f of game.fighters) f.vx = 110;
  step(20, () => game.fighters.forEach((f, i) => { f.vx = 110; f.x = 100 + i * 100; }));
  all((w) => w > 0.95, 'walking');
  step(60, () => game.fighters.forEach((f, i) => { f.vx = 185; f.x = 100 + i * 100; }));
  all((w) => Math.abs(w - 0.5) < 0.01, 'halfway from a walk to a run');
  step(10, () => game.fighters.forEach((f, i) => { f.vx = 520; f.x = 100 + i * 100; }));
  all((w) => w === 0, 'dashing');
  again();
  for (const f of game.fighters) f.target = null;
  step(8);
  all((w) => w === 0, 'with nobody left');
  again();
  for (const f of game.fighters) f.target = { ...f.target, state: 'down' };
  step(8);
  all((w) => w > 0.3 && w < 0.6, 'a taunt coming');
  step(10);
  all((w) => w === 0, 'a taunt');
  again();
  for (const f of game.fighters) { f.setState('frozen'); f.dur = 9; }
  step();
  const held = game.fighters.map((f) => shape(f, game));
  step(30);
  game.fighters.forEach((f, i) => assert.ok(farthest(shape(f, game), held[i]) < 0.01 && f.stance.w > 0.95, f.main + ' moves in the ice'));
});

test('a fighter dealt another main style leaves the old stance before it takes up the new one', () => {
  const { of, step } = startTen(), f = of('sumo');
  step(60);
  f.main = 'magic';
  step(3);
  assert.ok(f.stance.of === 'sumo' && f.stance.w > 0.3 && f.stance.w < 0.6);
  step(30);
  assert.ok(f.stance.of === 'magic' && f.stance.w > 0.9);
});

test('the pointer that takes one out of its entrance leaves it where it is drawn, and its stance out of the game', () => {
  const run = (patch) => {
    const l = startTen({ entrance: true, patch, properties: { reducemotion: v(false), dragthrow: v(true) } });
    return STYLES.map((style) => {
      l.game.newRound(); l.ready();
      l.step(33);
      const f = l.of(style), was = { ...f.V }, entrance = f.entrance;
      l.press({ x: f.x + f.V.hip.x - f.x, y: f.V.hip.y });
      assert.equal(f.state, 'grabbed', style);
      const pose = JSON.stringify(f.pose);
      const d = farthest(was, f.viewJoints());
      if (entrance) assert.ok(d < 16, style + ' moves ' + d.toFixed(1));
      l.press(f.V.hip, 'pointerup');
      assert.notEqual(f.state, 'grabbed', style);
      return pose;
    });
  };
  assert.deepEqual(run(STAND), run((src) => NO_STANCE(STAND(src))));
});

test('head gear goes with the main style, and with the number without one', () => {
  const on = startTen({ properties: { headgear: v(true) } }).game, off = startTen({ signature: false }).game;
  const gear = Object.fromEntries(on.fighters.map((f) => [f.main, on.gearOf(f)]));
  assert.deepEqual(gear, {
    ...Object.fromEntries(STYLES.map((s) => [s, 'headband'])), sumo: 'topknot', judo: 'topknot', ninjutsu: 'mask', wrestling: 'mask', capoeira: 'cap', magic: 'cap',
  });
  const KINDS = ['headband', 'mask', 'cap', 'topknot'];
  assert.deepEqual(Array.from(off.fighters, (f) => off.gearOf(f)), Array.from({ length: 10 }, (_, i) => KINDS[i % 4]));
});
