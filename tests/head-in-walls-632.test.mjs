// A body at a side wall, in any state, keeps its head and shoulders inside the walls (#632).
// Only the hip anchor was held inside them, so a lean, a kick, a throw or a tumble put the whole
// head past the wall. Each replay here is one the soak test (#629) found it in, with the off-screen rule
// checking the head and shoulders of every body; the states they no longer show are staged below them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe, INVARIANTS } from './soak.mjs';
import { loadMain } from './load-main.mjs';

const cases = matrix();
// Case, seed, and the step the issue found the head past the wall at
const FOUND = [
  ['8f ledges noitems all 100% landscape normal ffa steady', 1, 1697],   // attack osotogari
  ['8f ledges items all 200% portrait normal ffa steady', 1, 425],       // attack backkick
  ['8f flat items all 100% portrait normal ffa steady', 1, 649],         // frozen
  ['16f ledges noitems all 100% landscape normal ffa steady', 1, 1026],  // attack slam
  ['8f ledges items all 100% landscape survival ffa steady', 1, 174],    // idle
  ['8f flat items all 100% landscape normal teams steady', 1, 121],      // attack sidekick
  ['8f flat items all 200% portrait normal ffa steady', 1, 1077],        // attack seoinage
];

// A body staged with its hip inside the walls and its head, or its shoulders, 10 past one: the
// off-screen rule names that joint (#683), so cutting the rule back to the hip alone fails here
test('the soak test checks the head and shoulders of every body at a wall (#632, #683)', () => {
  const offScreen = INVARIANTS.find((inv) => inv.id === 'off-screen');
  const { game, window } = loadMain({ search: '?count=2' });
  for (let i = 0; i < 30; i++) game.update(1 / 60);
  const W = game.worldW, f = game.fighters[0];
  assert.ok(f.W && !f.rag && f.state !== 'wait', 'fighter #' + f.id + ' is ' + f.state);
  const S = { worldH: window.innerHeight };
  const run = () => {
    const prev = new Map(game.fighters.map((g) => [g, { state: g.state, rag: !!g.rag }]));
    return offScreen.check({ fighters: [f], game, S, prev }).filter((s) => s.startsWith('#' + f.id + ' '));
  };
  assert.deepEqual(run(), [], 'the staged body starts inside the walls');
  const saved = Object.fromEntries(['head', 'sh', 'hip'].map((k) => [k, { ...f.W[k] }]));
  for (const side of ['left', 'right']) {
    for (const k of ['head', 'sh']) {
      for (const j of Object.keys(saved)) Object.assign(f.W[j], saved[j]);
      f.W.hip.x = side === 'left' ? 30 : W - 30;
      // Wholly past the wall: a head's centre one head radius and 10 more past it
      const past = 10 + (k === 'head' ? game.L.head : 0);
      f.W[k].x = side === 'left' ? -past : W + past;
      const fails = run();
      assert.ok(fails.some((s) => s.includes(' ' + k + ' at x ')), k + ' 10 past the ' + side + ' wall passes the rule: ' + JSON.stringify(fails));
      assert.ok(!fails.some((s) => s.includes(' hip at x ')), 'the hip inside the walls is named: ' + JSON.stringify(fails));
    }
  }
});

for (const [name, seed, step] of FOUND) {
  test('no head or shoulders past a side wall: ' + name + ', seed ' + seed + ' (#632)', () => {
    const c = cases.find((d) => d.name === name);
    assert.ok(c, 'no case ' + name + ' in the matrix');
    const fails = soak(c, { seed, seconds: Math.max(step / 60 + 1, 10), only: ['off-screen'] });
    assert.deepEqual(fails.slice(0, 10).map((f) => describe(c, seed, f)), []);
  });
}

// A body tumbling, in the ice or in the air is held in as well, whichever way it is turned
for (const scale of [100, 200]) for (const [side, name] of [[-1, 'left'], [1, 'right']]) {
  test('no head or shoulders past the ' + name + ' wall at ' + scale + '% tumbling, frozen or in the air (#632)', () => {
    const { game } = loadMain({ random: 0.5, look: false, properties: { figurescale: { value: scale } } }), W = game.worldW, [f, e] = game.fighters;
    for (const what of ['launched', 'frozen', 'air']) for (const facing of [-1, 1]) for (let rot = 0; rot < (what === 'air' ? 0.1 : 6.3); rot += 0.45) {
      Object.assign(e, { x: W / 2, z: 0, cool: 99, retarget: 99, target: f });
      Object.assign(f, { x: side < 0 ? 14 : W - 14, z: 60, alt: 100, facing, hp: 100, cool: 99, retarget: 99, target: e, vz: 0, juggle: 0 });
      f.clearMove(); f.setState('idle');
      if (what === 'air') { f.setState('air'); f.vx = 0; f.va = 100; f.pose = { ...game.MOVE_BY.sidekick.A }; }
      else { f.launch(0, 200); f.rot = rot; }
      if (what === 'frozen') { f.W = f.joints(); f.takeHit({ facing: side, owner: e }, game.MOVE_BY.jab, 'body', { x: f.x, y: 200 }, { freeze: 0.5 }); }
      assert.equal(f.state, what);
      for (let i = 0; i < 12; i++) {
        game.update(1 / 60);
        for (const k of ['head', 'sh']) assert.ok(f.W[k].x >= -1e-6 && f.W[k].x <= W + 1e-6, [what, f.state, 'facing', facing, 'turned', rot.toFixed(2), k, 'at x', f.W[k].x.toFixed(1), 'of', W.toFixed(0)].join(' '));
      }
    }
  });
}

// A run leans forward, so at large figure sizes its head reaches the wall before its feet do. The
// head is held inside the wall, so the climb starts once the head or the feet reach it, or the
// runner would run in place at the wall and never climb
for (const scale of [50, 100, 200]) {
  for (const dir of [-1, 1]) {
    test('a wall runner at ' + scale + '% climbs the ' + (dir < 0 ? 'left' : 'right') + ' wall, its head inside it (#632)', () => {
      const { game } = loadMain({ search: '?count=2', properties: { figurescale: { value: scale } } });
      for (let i = 0; i < 30; i++) game.update(1 / 60);
      const f = game.fighters[0], W = game.worldW;
      Object.assign(f, { x: dir < 0 ? 60 : W - 60, alt: 0, va: 0, vx: 0 });
      f.startMove(game.MOVE_BY.wallrun, true);
      f.md.dir = dir;
      for (let i = 0; i < 60 && f.md && f.md.ph !== 'climb'; i++) {
        game.update(1 / 60);
        for (const k of ['head', 'sh']) assert.ok(f.W[k].x >= -1e-6 && f.W[k].x <= W + 1e-6, k + ' at x ' + f.W[k].x.toFixed(1) + ', walls at 0 and ' + W.toFixed(0));
      }
      assert.equal(f.md && f.md.ph, 'climb', 'the runner never climbed the wall');
      assert.ok(dir < 0 ? f.x < 30 : f.x > W - 30, 'climbing at x ' + f.x.toFixed(1) + ', the wall is at ' + (dir < 0 ? 0 : W.toFixed(0)));
    });
  }
}
