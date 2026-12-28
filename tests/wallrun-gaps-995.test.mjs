// What a wall run does that could be taken out with every test green (issue #995): its legs swing up the
// wall, it stops or lets go of the wall when no height gives a kick (#951), it looks again where its target
// is, and the leaps it tries ahead leave room for a target that moves a little. Then the end of a short
// ledge that a thrown or knocked-down body lands past (#633, #952). Runs the modules in a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, Z = 60, SIDES = [0, 1];

// A fight of two with Floating platforms, for one built scene after another
function world(width = 1280, height = 720, scale = 100) {
  const { game, window, context } = loadMain({ width, height, look: false, expose: 'window.__reachable = reachable;',
    properties: { figurescale: { value: scale }, platforms: { value: true } } });
  return { game, context, reachable: window.__reachable };
}
// Puts f at rest at the distance d from the wall on side, at the height alt
function stand({ game }, f, side, d, alt = 0) {
  Object.assign(f, { x: side ? game.worldW - d : d, z: Z, alt, va: 0, vx: 0, vz: 0, hp: 100, evade: 0, cool: 9, retarget: 9, nextMove: null, hover: false });
  f.setState('idle');
}
// The only ledge from now on: from p to q, h above the floor
function onlyLedge({ game }, p, q, h) {
  game.platforms.length = 0;
  game.platforms.push({ x0: p, x1: q, y: game.groundY(Z) - h });
}
// Runs a wall run that starts `from` off the wall on side, until it ends or kicks. place(b, run) puts its target
// b before each step; in run are the phase, how many steps ago the climb began (-1 before) and what came of it
function wallrun(w, { seed = 1, side = 0, from = 200 }, place) {
  const { game, context } = w, [a, b] = game.fighters, run = { phase: 'run', climbed: -1, hit: false, leapt: false };
  context.__seed = seed;
  for (const f of [a, b]) {
    f.clearMove();
    Object.assign(f, { seek: null, ease: null, drawn: null, walk: 0, rot: 0, facing: 1, pose: { ...game.GUARD } });
  }
  stand(w, a, side, from);
  a.target = b; b.target = a;
  place(b, run);
  for (const f of [a, b]) f.W = f.joints();
  const hp = b.hp;
  a.startMove(game.MOVE_BY.wallrun);
  for (let i = 0; i < 300; i++) {
    game.update(DT);
    run.hit = b.hp < hp;
    if (run.hit || !a.move || a.move.type !== 'wallrun') return run;
    run.phase = a.md.ph;
    if (run.phase !== 'run') run.climbed++;
    if (run.phase === 'leap') run.leapt = true;
    place(b, run);
  }
  assert.fail('the wall run did not end');
}
// Checks that the wall run each of cases describes kicks its target
function allKick(cases, go) {
  const missed = cases.filter(c => !go(...c).hit);
  assert.equal(missed.length, 0, missed.length + ' of ' + cases.length + ' missed: ' + JSON.stringify(missed));
}
const range = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const pairs = (as, bs) => as.flatMap(a => bs.map(b => [a, b]));

test('the legs of a wall runner swing past each other up the wall (#995)', () => {
  const w = world(), [a] = w.game.fighters, legs = { lF: [], lB: [] };
  w.game.platforms.length = 0;   // The climb is as long as its random height, not cut short for a ledge
  wallrun(w, {}, (b, run) => {
    stand(w, b, 0, 500);
    if (run.phase === 'climb') for (const k in legs) legs[k].push(a.pose[k]);
  });
  assert.ok(legs.lF.length > 12, 'a climb of ' + legs.lF.length + ' steps');
  for (const k in legs) {
    const swing = Math.max(...legs[k]) - Math.min(...legs[k]);
    assert.ok(swing > 0.8, k + ' swings by ' + swing.toFixed(2));
  }
});

// Hovering this high up, the target is over every leap
const HIGH = 320;

test('a wall runner stops at the wall when no height gives a kick, and no wall run is picked at that target for a while (#951)', () => {
  const w = world(), [a, b] = w.game.fighters, m = w.game.MOVE_BY.wallrun;
  for (const side of SIDES) for (const d of [275, 300]) {
    const run = wallrun(w, { side, from: 150 }, t => { stand(w, t, side, d, HIGH); t.hover = true; }), at = 'side ' + side + ', target at ' + d;
    assert.equal(run.phase, 'run', at);
    assert.deepEqual([a.state, a.vx, a.alt], ['idle', 0, 0], at);
    const wall = side ? w.game.worldW - a.x : a.x;
    assert.ok(wall < 90, at + ': it stopped ' + wall.toFixed(0) + ' from the wall');
    assert.equal(w.reachable(a, m, b), false, at);
    a.time += 2.5;
    assert.equal(w.reachable(a, m, b), false, at + ', 2.5 s later');
    a.time += 1;
    assert.equal(w.reachable(a, m, b), true, at + ', 3.5 s later');
    a.time -= 3.5; b.x += side ? -100 : 100;
    assert.equal(w.reachable(a, m, b), true, at + ', once the target has gone elsewhere');
  }
});

test('a wall runner whose target goes out of reach in mid-climb lets go of the wall and falls (#951)', () => {
  const w = world(), [a, b] = w.game.fighters;
  for (const side of SIDES) for (const d of [250, 300, 350]) {
    const away = run => { stand(w, b, side, d, run.climbed >= 2 ? HIGH : 0); b.hover = true; };
    const run = wallrun(w, { side, from: 150 }, (_, run) => away(run)), at = 'side ' + side + ', target at ' + d;
    assert.deepEqual([run.phase, run.hit, a.state, a.hover], ['climb', false, 'air', false], at);
    a.cool = 9;   // No move of its own on the way down
    let was = a.alt;
    assert.ok(was > 50, at + ': it let go only ' + was.toFixed(0) + ' up');
    for (let i = 0; i < 60 && a.alt > 0; i++) {
      away(run); w.game.update(DT);
      assert.ok(a.alt < was, at + ': it hangs at ' + a.alt.toFixed(0));
      was = a.alt;
    }
    assert.equal(a.alt, 0, at);
  }
});

test('a wall run held back from the wall is over after 2.5 s (#691)', () => {
  const w = world(), [a] = w.game.fighters;
  let steps = 0;
  const run = wallrun(w, {}, b => { stand(w, b, 0, 500); a.x = 200; steps++; });
  assert.equal(run.phase, 'run');
  assert.ok(Math.abs(steps * DT - 2.5) < 0.05, 'over after ' + (steps * DT).toFixed(2) + ' s');
});

for (const size of [[2560, 1080, 125], [1280, 1024, 75]]) {
  test('a wall runner looks again near the wall where its target is by then, at ' + size.join(' x ') + '% (#951)', () => {
    // On the side ledge, the target goes on 50 toward its far end or past it, less than what starts a new look
    const w = world(...size), [a] = w.game.fighters, p = w.game.platforms[0], alt = w.game.groundY(Z) - p.y;
    allKick(pairs([1, 2, 3], [0.9, 0.95]), (seed, u) => wallrun(w, { seed }, b =>
      stand(w, b, 0, p.x0 + u * (p.x1 - p.x0) + (a.x < 88 ? 50 : 0), alt)));
  });
}

test('a wall runner looks again before its leap where its target is by then (#951)', () => {
  // On the floor, the target goes out from the wall as the climb begins
  const w = world(1024, 768, 125);
  allKick(pairs([1, 2, 3], [300, 350]), (seed, d) => wallrun(w, { seed }, (b, run) => stand(w, b, 0, d + (run.climbed > 1 ? 150 : 0))));
});

test('a wall run at a target in mid-jump leaps at where it will have fallen to (#951)', () => {
  const w = world(1280, 720, 125);
  allKick(range(300, 900, 50).map(d => [d]), d => wallrun(w, { seed: 3, from: 284 }, (b, run) => {
    if (run.climbed <= 2) stand(w, b, 0, d);
    if (run.climbed === 2) { b.alt = 1; b.va = 500; b.setState('air'); }
  }));
});

// A target that takes a small step as the leap begins: the leap was tried with it where it was before
const steps = (w, seed, d, by) => wallrun(w, { seed }, (b, run) => stand(w, b, 0, d + (run.phase === 'leap' ? by : 0)));

test("a wall run's leap that would pass a ledge's end by a hair is not made, so a target's small step does not land it there (#951)", () => {
  const w = world();
  for (const [end, h, d] of [[98, 124, 184], [94, 119, 174]]) {
    onlyLedge(w, 40, end, h);
    allKick(pairs([1, 2, 3], range(d, d + 12)), (seed, d) => steps(w, seed, d, -4));
  }
});

test("a wall run's leap that would only graze its target is not made, so a target's small step does not make it miss (#951)", () => {
  const w = world();
  for (const [end, d] of [[167, 180], [187, 178]]) {
    onlyLedge(w, 45, end, 73);
    for (const by of [-4, 3]) allKick(pairs([1, 2, 3], range(d, d + 10)), (seed, d) => steps(w, seed, d, by));
  }
});

// A ledge too short to lie on, its middle at 418
const SHORT = [400, 436];
const lay = (f, x, facing, alt) => {
  f.clearMove();
  Object.assign(f, { x, z: Z, alt, va: 0, vx: 0, vz: 0, facing, rot: 0, hp: 100, cool: 99, retarget: 99, ease: null, drawn: null });
  f.setState('idle'); f.W = f.joints();
};

test('a throw onto a ledge too short to lie on lands past the nearer end (#633)', () => {
  const w = world(), [a, b] = w.game.fighters;
  onlyLedge(w, ...SHORT, 100);
  for (const facing of [1, -1]) for (const hip of [405, 418, 431]) {
    lay(a, hip + facing * 68, facing, 200); lay(b, hip + facing * 90, -facing, 200);
    a.move = w.game.MOVE_BY.seoinage; a.applyGrab(b); a.clearMove();
    // Its feet, a hip's length back from the hip toward the ledge, lie just past the end in front: the hip
    // comes down farther from the end behind
    const { hx1, lie, on } = b.th, feet = hx1 - facing * lie, end = facing > 0 ? SHORT[1] : SHORT[0];
    assert.equal(on, null);
    assert.ok(Math.abs(feet - end) < 5, 'thrown from ' + a.x + ' facing ' + facing + ', the feet land at ' + feet.toFixed(0) + ', not at ' + end);
  }
});

for (const [name, gap] of [['with room past both ends', 200], ['between two other ledges', 0.4]]) {
  test('a body knocked down on a short ledge ' + name + ' goes off the nearer end (#952)', () => {
    const w = world(), { game } = w, [a, b] = game.fighters, [x0, x1] = SHORT;
    onlyLedge(w, x0, x1, 100);
    const y = game.platforms[0].y;
    game.platforms.push({ x0: x0 - gap - 90, x1: x0 - gap, y }, { x0: x1 + gap, x1: x1 + gap + 90, y });
    for (const facing of [1, -1]) for (const dir of [1, -1]) for (const [x, side] of [[404, -1], [410, -1], [426, 1], [432, 1]]) {
      lay(b, 900, -1, 0); b.setState('hit'); b.dur = 99;
      lay(a, x, facing, 100);
      a.knockDown(dir, 0.25);
      game.update(DT);
      const at = 'at ' + x + ' facing ' + facing + ', knocked ' + dir + ': now at ' + a.x.toFixed(1);
      assert.ok(side > 0 ? a.x > x1 && a.x < x1 + 20 : a.x < x0 && a.x > x0 - 20, at);
    }
  });
}
