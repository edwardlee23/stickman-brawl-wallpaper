// A fighter starts no slow special (a beam, a bolt, a shot, a dive, a slam, a wall run) at an
// opponent tumbling through the air that will be lying on the floor before the special can hit it,
// and still does at one tumbling high enough to be hit (#668)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { SLOW } from './reach-grid.mjs';

// The shooter on the floor, its target 300 away launched from alt with upward speed va, as a hit
// leaves it; returns, over many seeds, the moves pickMove picks and what reachable says of each
function picks(alt, va) {
  const { game, window, context } = loadMain({ seed: 1, look: false, expose: 'window.__in = { pickMove, reachable };' });
  const inn = window.__in, [a, e] = game.fighters, picked = {};
  Object.assign(a, { x: 400, z: 40, alt: 0, va: 0, vx: 0, facing: 1, target: e });
  Object.assign(e, { x: 700, z: 40, alt: 0, va: 0, vx: 0, vz: 0, juggle: 0, target: a });
  e.launch(0, va); e.alt = alt; e.rotV = 0;
  for (const f of game.fighters) f.W = f.joints();
  for (let seed = 1; seed <= 300; seed++) {
    context.__seed = seed;
    const m = inn.pickMove(a, e, 300);
    picked[m.id] = (picked[m.id] || 0) + 1;
  }
  const reach = Object.fromEntries([...game.SUPER, ...game.MAGIC, ...game.NINJA].filter(m => SLOW.includes(m.id)).map(m => [m.id, inn.reachable(a, m, e)]));
  return { picked, reach };
}

test('no slow special is picked at a target tumbling down from 40, which lies before any can hit (#668)', () => {
  const { picked, reach } = picks(40, 0);
  assert.deepEqual(Object.keys(reach).filter(id => reach[id]), []);
  assert.deepEqual(SLOW.filter(id => picked[id]), []);
});

// It bounces once and lies a step after 0.75 s: the bolt falls in time, the beam fires a step late.
// From 120 it lies at 0.75 s, in the step the bolt falls, and takes that step before the caster does (#993)
test('no beam is picked at a target tumbling down from 130, which lies as the beam fires (#668)', () => {
  const { picked, reach } = picks(130, -20);
  assert.equal(reach.beam, false);
  assert.equal(picked.beam, undefined);
  assert.equal(reach.lightning, true);
  assert.equal(picks(120, 0).reach.lightning, false);
});

test('slow specials are still picked at a target thrown up high, which is still up when they hit (#668)', () => {
  const { picked, reach } = picks(150, 700);
  assert.ok(reach.beam && reach.lightning, JSON.stringify(reach));
  assert.ok(SLOW.some(id => picked[id]), JSON.stringify(picked));
});
