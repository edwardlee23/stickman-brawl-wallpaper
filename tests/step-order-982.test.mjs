// Nothing in a step depends on a fighter's place in the list (issue #982). One after another, the later
// of two saw the earlier one's step in, or saw it get up, a step before it was seen itself, while a strike
// of the earlier one that landed in the same step cut the later one's short. In Sumo #2 won 56% of the rounds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// Two fighters gap apart, a the one at place first in the list. A fixed random number: nobody jumps,
// dashes, dodges or answers a warning
function pair(first, gap) {
  const { game } = loadMain({ random: 0.7, look: false });
  const a = game.fighters[first], b = game.fighters[1 - first];
  for (const f of [a, b]) Object.assign(f, { id: 0, z: 60, alt: 0, vx: 0, time: 0, cool: 99, retarget: 99 });   // One id: footwork sways by it
  Object.assign(a, { x: 400, facing: 1, target: b });
  Object.assign(b, { x: 400 + gap, facing: -1, target: a });
  game.update(DT);
  return { game, a, b };
}
const how = f => [f.state, f.move && f.move.id, f.st, f.hp];
// The same with the two swapped in the list, which must come out the same
function bothWays(run) {
  const one = run(0);
  assert.deepEqual(run(1), one);
  return one;
}

test('two who close in on each other strike in the same step (#982)', () => {
  // From every distance, so that each part of a step between their feet comes up
  for (let gap = 90; gap < 96; gap += 0.5) {
    const [at, a, b] = bothWays(first => {
      const { game, a, b } = pair(first, gap), m = game.MOVE_BY.tsuppari;
      for (const f of [a, b]) Object.assign(f, { nextMove: m, cool: 0 });
      for (let i = 1; i < 120; i++) {
        game.update(DT);
        if (a.state === 'attack' || b.state === 'attack') return [i, how(a), how(b)];
      }
      return [null];
    });
    assert.ok(at, 'nobody struck');
    assert.deepEqual(a, b, gap + ' apart, one struck first');
  }
});

test('one that gets up is seen up in the same step wherever it is in the list (#982)', () => {
  const [at] = bothWays(first => {
    const { game, a, b } = pair(first, 40);
    b.setState('getup');
    Object.assign(a, { nextMove: game.MOVE_BY.tsuppari, cool: 0 });
    for (let i = 1; i < 60; i++) {
      a.x = b.x - 40;
      game.update(DT);
      if (a.state === 'attack') return [i, how(a), how(b)];
    }
    return [null];
  });
  assert.ok(at, 'it was not struck at');
});

// a starts move ma and b, late steps after it, mb: what each step took from the two, up to the first that took any.
// armed: readies the two first
function trade(first, ma, mb, late, gap, armed) {
  const { game, a, b } = pair(first, gap);
  armed?.(a, b);
  a.startMove(game.MOVE_BY[ma], true);
  for (let i = 0; i < 60; i++) {
    if (i === late) b.startMove(game.MOVE_BY[mb], true);
    game.update(DT);
    if (a.hp < 100 || b.hp < 100 || game.stats.clashes || game.stats.subs) break;
  }
  return { a: how(a), b: how(b), hurt: [a.hp < 100, b.hp < 100], clashes: game.stats.clashes, throws: game.stats.throws };
}
// ma met by mb at every delay at which the one could be in the other's way
function trades(ma, mb, gap) {
  const all = [];
  for (let late = 0; late <= 20; late++) all.push(bothWays(first => trade(first, ma, mb, late, gap)));
  return all;
}

test('two strikes that land in one step both land (#982)', () => {
  assert.ok(trades('lowkick', 'jab', 28).some(r => r.hurt[0] && r.hurt[1]), 'no two landed in one step');
});

test('two who take hold of each other in one step break apart, and neither is thrown (#982)', () => {
  for (const id of ['uwatenage', 'suplex']) {
    const [r, ...later] = trades(id, id, 22);
    assert.deepEqual([r.hurt, r.clashes, r.throws], [[false, false], 1, 0], id);
    // One whose arms are not out yet has hold of nobody, and is thrown
    for (const l of later) assert.deepEqual([l.hurt, l.clashes, l.throws], [[false, true], 0, 1], id);
  }
});

test('a strike that lands as its target takes hold of the striker shakes the throw off (#982)', () => {
  const all = trades('uwatenage', 'lowkick', 28);
  // A step later the strike comes too late, and its thrower is thrown
  const last = all.findLastIndex(r => r.hurt[0]);
  assert.ok(last >= 0 && all[last + 1].throws === 1, 'the strike never came just in time');
  assert.deepEqual([all[last].hurt, all[last].throws], [[true, false], 0]);
});

test('a strike hurts by where it lands: a low kick to the leg does 0.8 of its damage', () => {
  const { game, a, b } = pair(0, 40), m = game.MOVE_BY.lowkick;
  a.startMove(m, true);
  for (let i = 0; i < 30 && b.hp === 100; i++) game.update(DT);
  assert.ok(Math.abs(100 - b.hp - m.dmg * 0.8 * 0.85 * (0.85 + 0.7 * 0.3)) < 1e-9, 'it took ' + (100 - b.hp));
});

test('one who slips away in a substitution as its own strike would land strikes nobody (#982)', () => {
  let slipped = 0;
  for (let late = 0; late <= 20; late++) {
    const strike = armed => bothWays(first => trade(first, 'lowkick', 'jab', late, 28, armed));
    if (!strike().hurt.every(Boolean)) continue;
    const r = strike((a, b) => Object.assign(b, { subFrom: a, subT: 9 }));
    assert.equal(r.b[1], 'substitute');
    assert.deepEqual(r.hurt, [false, false]);
    slipped++;
  }
  assert.ok(slipped, 'no two landed in one step');
});

test('two strikes that land on one body in one step knock it out once (#982)', () => {
  const { game } = loadMain({ search: '?count=3&mode=ffa', random: 0.7, look: false });
  const [a, b, c] = game.fighters;   // a and c out of each other's depth
  for (const [f, x, z] of [[a, 360, 47], [b, 400, 60], [c, 360, 73]]) {
    Object.assign(f, { x, z, facing: 1, alt: 0, vx: 0, cool: 99, retarget: 99, target: b });
  }
  b.target = a; b.hp = 1; b.setState('hit'); b.dur = 9;
  game.update(DT);
  for (const f of [a, c]) f.startMove(game.MOVE_BY.jab, true);
  for (let i = 0; i < 30 && b.alive; i++) game.update(DT);
  assert.equal(b.state, 'ko');
  assert.equal(game.stats.ko, 1);
  assert.equal(game.stats.hits.jab, 1);
});

// Both start special id in the same step, gap apart around the middle of the world, so each has the other
// as it is had itself: what each has lost and how it stands at the end, and the steps that hurt a and b
function duel(first, id, gap, armed) {
  const { game, a, b } = pair(first, gap);
  a.x = game.worldW / 2 - gap / 2; b.x = game.worldW / 2 + gap / 2;
  game.update(DT);
  armed?.(a, b);
  for (const f of [a, b]) f.startMove(game.MOVE_BY[id], true);
  const at = [[], []];
  for (let i = 0; i < 150; i++) {
    const hp = [a.hp, b.hp];
    game.update(DT);
    [a, b].forEach((f, k) => { if (f.hp < hp[k]) at[k].push(i); });
  }
  return { a: how(a), b: how(b), at };
}
// How far apart two who start each special hit each other; a dive and a wall run cross the other's on the way
const DUELS = {
  beam: [150, 300], blast: [150, 300], barrage: [20, 30], rising: [15, 30], dive: [100, 200, 300], slam: [40, 80, 120],
  wallrun: [40, 100, 200], fireball: [150, 300], lightning: [150, 300], ice: [150, 300], shuriken: [150, 300], clones: [60, 120, 200],
  boomerang: [120, 200], chain: [90, 120, 200, 260], flash: [60, 120, 200],
};

test('two who start the same special in one step come out the same, whichever is first in the list (#993)', () => {
  for (const [id, gaps] of Object.entries(DUELS)) {
    let hurt = 0;
    for (const gap of gaps) {
      const { a, b, at } = bothWays(first => duel(first, id, gap));
      assert.deepEqual(a, b, id + ' from ' + gap + ' apart');
      assert.deepEqual(at[0], at[1], id + ' from ' + gap + ' apart');
      hurt += at[0].length;
    }
    assert.ok(hurt, id + ' never landed');
  }
});

test('a special and a strike or throw that land in one step trade blows, and the throw is shaken off (#993)', () => {
  assert.ok(trades('lowkick', 'barrage', 28).some(r => r.hurt[0] && r.hurt[1]), 'no two landed in one step');
  // The first throw that finds its target in the step the special hits comes a step too late
  const all = trades('uwatenage', 'rising', 22), last = all.findLastIndex(r => r.hurt[0]);
  assert.ok(last >= 0 && all[last + 1].throws === 1, 'the special never came just in time');
  assert.deepEqual([all[last].hurt, all[last].throws], [[true, false], 0]);
});

test('one who slips away in a substitution as its own special would land hits nobody (#993)', () => {
  let slipped = 0;
  for (let late = 0; late <= 20; late++) {
    const land = armed => bothWays(first => trade(first, 'lowkick', 'barrage', late, 28, armed));
    if (!land().hurt.every(Boolean)) continue;
    const r = land((a, b) => Object.assign(b, { subFrom: a, subT: 9 }));
    assert.equal(r.b[1], 'substitute');
    assert.deepEqual(r.hurt, [false, false]);
    slipped++;
  }
  assert.ok(slipped, 'no two landed in one step');
});

test('a shield a blast broke ends in the same step wherever its holder is in the list (#993)', () => {
  const [broke, ended] = bothWays(first => {
    const { game, a, b } = pair(first, 150), at = [];
    a.startMove(game.MOVE_BY.blast, true);
    b.startMove(game.MOVE_BY.shield, true); b.md.from = a;
    for (let i = 0; i < 150 && at.length < 2; i++) {
      game.update(DT);
      if (at.length ? b.move?.type !== 'shield' : b.md.ph === 'rec') at.push(i);
    }
    return at;
  });
  assert.ok(ended > broke + 20, 'broke at ' + broke + ', ended at ' + ended);
});

test('a step held back leaves the fighter where it is, to be moved after, unless it is tumbling (#982)', () => {
  const { a } = pair(0, 200);
  a.vx = 100;
  const { x } = a;
  assert.equal(a.update(DT, true), true);
  assert.equal(a.x, x);
  a.travel(DT);
  assert.ok(a.x > x);
  assert.equal(a.update(DT), false);
  a.launch(100, 300);
  assert.equal(a.update(DT, true), false);
});
