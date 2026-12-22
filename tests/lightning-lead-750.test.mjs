// Lightning marks where its target will be when the bolt falls, 0.6 s later: a dash runs for what
// is left of it and then slows, as a leap, a lunge, a dodge or a knockback does (#750). A resize
// between the mark and the bolt brings both inside the new walls, with the target (#753).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__in = { inReach, REACH, aheadX };';

// a casts lightning at e, dist to its right; start(e, a) sets e moving at step at of the cast. With
// Math.random at 0.99 nobody jumps, dashes or reacts, so e does nothing new after that.
function cast(dist, start, { at = 8, x = 300 } = {}) {
  const { game, window } = loadMain({ random: () => 0.99, look: false, expose: EXPOSE });
  const [a, e] = game.fighters, inn = window.__in, m = game.MOVE_BY.lightning;
  Object.assign(a, { x, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: x + dist, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, hp: 1000, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) { f.setState('idle'); f.W = f.joints(); }
  if (at === 0) start(e, game);
  const reach = inn.inReach(a, m, e);
  a.startMove(m);
  let was = e.x, moved = null;
  for (let i = 1; i < 60; i++) {
    if (i === at) { start(e, game); was = e.x; }
    const from = e.x;
    game.update(DT);
    if (a.md && a.md.ph === 'rec') { moved = { bolt: a.md.x, target: from, by: from - was }; break; }
  }
  assert.ok(moved, 'the bolt fell');
  return { ...moved, reach, hit: e.hp < 1000, radius: inn.REACH.lightning.radius, off: Math.abs(moved.bolt - moved.target) };
}
const lands = r => {
  assert.ok(r.off <= r.radius, `the bolt fell at ${r.bolt.toFixed(1)}, ${r.off.toFixed(1)} from the target at ${r.target.toFixed(1)}`);
  assert.ok(r.hit, 'the bolt did not hurt the target');
};
const dash = e => Object.assign(e, { vx: e.facing * 520, dash: 0.22, trailOn: true, rushing: false });

for (const dist of [250, 400, 600]) {
  test(`lightning lands on a target ${dist} away that starts a dash as it is cast (#750)`, () => {
    const r = cast(dist, dash);
    assert.ok(Math.abs(r.by) > 150, `the target moved only ${r.by}`);
    lands(r);
  });
}

test('lightning started at a target already dashing lands on it, or inReach says no (#750)', () => {
  for (const dist of [400, 600]) {
    const r = cast(dist, dash, { at: 0 });
    if (r.reach) lands(r);
  }
});

test('lightning lands on a target that leaps, and on one dashing through the air (#750)', () => {
  lands(cast(500, e => { Object.assign(e, { va: 560, alt: 1, vx: e.facing * 250 }); e.setState('air'); }));
  lands(cast(500, e => { Object.assign(e, { va: 60, alt: 60, vx: e.facing * 560, dash: 0.25, dashed: true, dj: true }); e.setState('air'); }));
});

test('lightning lands on a target sliding in a flinch, a dodge or behind a block (#750)', () => {
  lands(cast(300, e => { e.setState('hit'); e.dur = 0.9; e.vx = 300; }));
  lands(cast(300, e => { e.setState('block'); e.dur = 0.9; e.vx = 300; }));
  lands(cast(300, e => { e.evade = 0.3; e.vx = 230; }));
});

test('a rush that ends beside its target is not led past where it stops (#750)', () => {
  lands(cast(300, e => Object.assign(e, { vx: e.facing * 520, dash: 0.15, rushing: true })));
});

test('a tumbling target is led by its speed for the whole time, as before (#750)', () => {
  const { game, window } = loadMain({ expose: EXPOSE }), e = game.fighters[1], { aheadX } = window.__in;
  Object.assign(e, { x: 300, z: 50 }); e.launch(300, 500);
  assert.equal(aheadX(e, 0.6), 300 + 300 * 0.6);
  assert.equal(aheadX(Object.assign(e, { x: 900 }), 0.6), game.worldW - 14, 'stopped at the side wall');
});

for (const rules of ['normal', 'ladder']) {
  test('a narrower window while the mark is down brings the mark and the bolt inside the walls, on the target, ' + rules + ' rules (#753)', () => {
    const listeners = {};
    const { game, window } = loadMain({
      search: '?count=' + (rules === 'ladder' ? 4 : 2) + '&mode=ffa', random: () => 0.99, look: false,
      window: { addEventListener: (k, f) => { listeners[k] = f; } }, properties: { roundrules: { value: rules } },
    });
    const [a, e] = game.fighters.filter(f => f.state !== 'wait');
    Object.assign(a, { x: 500, z: 50, alt: 0, vx: 0, vz: 0, facing: 1, hp: 1000, cool: 99, retarget: 99, target: e });
    Object.assign(e, { x: 920, z: 50, alt: 0, vx: 0, vz: 0, facing: -1, hp: 1000, target: a });
    a.setState('idle'); e.setState('hit'); e.dur = 99;
    for (const f of [a, e]) f.W = f.joints();
    a.startMove(game.MOVE_BY.lightning);
    for (let i = 0; i < 20; i++) game.update(DT);
    const mark = game.fx.find(o => o.type === 'mark');
    assert.ok(mark && mark.x > 900, 'no mark at the target');
    window.innerWidth = 960; window.innerHeight = 600; listeners.resize();
    assert.ok(mark.x <= game.worldW - 14, `the mark is at ${mark.x} in a world ${game.worldW} wide`);
    assert.ok(Math.abs(mark.y - game.groundY(50)) < 1e-6, 'the mark is off the floor');
    let bolt;
    for (let i = 0; i < 40 && !bolt; i++) { game.update(DT); bolt = game.fx.find(o => o.type === 'bolt'); }
    const x = bolt.pts[bolt.pts.length - 1][0];
    assert.ok(x <= game.worldW - 14, `the bolt fell at ${x} in a world ${game.worldW} wide`);
    assert.ok(e.hp < 1000, `the bolt at ${x} missed the target at ${e.x}`);
  });
}
